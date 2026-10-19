"""Account identity is independent of the room's Participant and GameMode engine."""

import base64
import hashlib
import hmac
import logging
import os
import secrets
import time
from dataclasses import dataclass
from urllib.parse import urlencode, urlsplit

import httpx
import jwt
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import Field
from sqlalchemy import func, select, update

from . import billing, service
from .ai.schemas import StrictModel
from .models import (
    AuthRateLimit,
    AuthSession,
    EmailIdentity,
    Game,
    GuestIdentity,
    HiddenHistoryRecord,
    OAuthAttempt,
    Participant,
    Question,
    Result,
    Room,
    User,
    as_utc,
    now,
)
from .results import result_snapshot

SESSION_COOKIE = "sg_session"
GUEST_COOKIE = "sg_guest"
OAUTH_COOKIE = "sg_oauth"
SESSION_SECONDS = 30 * 86400
GUEST_SECONDS = 365 * 86400
HISTORY_PAGE_SIZE = 12


class OAuthLogFilter(logging.Filter):
    def filter(self, record):
        if isinstance(record.args, tuple) and len(record.args) == 5:
            args = list(record.args)
            if str(args[2]).startswith("/api/auth/google/callback?"):
                args[2] = "/api/auth/google/callback"
                record.args = tuple(args)
        return True


access_logger = logging.getLogger("uvicorn.access")
if not any(isinstance(f, OAuthLogFilter) for f in access_logger.filters):
    access_logger.addFilter(OAuthLogFilter())


@dataclass(frozen=True)
class AuthSettings:
    client_id: str = ""
    client_secret: str = ""
    redirect_uri: str = "http://localhost:8000/api/auth/google/callback"
    cookie_secure: bool = True

    @classmethod
    def from_env(cls):
        return cls(
            os.getenv("GOOGLE_CLIENT_ID", ""),
            os.getenv("GOOGLE_CLIENT_SECRET", ""),
            os.getenv("GOOGLE_REDIRECT_URI", cls.redirect_uri),
            os.getenv("AUTH_COOKIE_SECURE", "true").lower() == "true",
        )

    @property
    def configured(self):
        url = urlsplit(self.redirect_uri)
        return bool(
            self.client_id
            and self.client_secret
            and url.hostname
            and (
                url.scheme == "https"
                or (url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"})
            )
            and (self.cookie_secure or url.hostname in {"localhost", "127.0.0.1"})
        )


def safe_return_path(value):
    if (
        not value
        or len(value) > 512
        or "\\" in value
        or any(ord(c) < 32 for c in value)
    ):
        return "/me"
    parsed = urlsplit(value)
    if (
        parsed.scheme
        or parsed.netloc
        or not value.startswith("/")
        or value.startswith("//")
    ):
        return "/me"
    # Return only to the small set of actual product routes.
    if parsed.path in {
        "/",
        "/app",
        "/price",
        "/faq",
        "/terms",
        "/privacy",
        "/refund",
        "/blog",
        "/me",
        "/me/trash",
        "/admin",
        "/admin/blog",
        "/admin/analytics",
        "/admin/grants",
        "/create",
        "/create/preview",
    } or any(
        parsed.path.startswith(prefix)
        for prefix in ("/result/", "/room/", "/play/", "/share/", "/blog/")
    ):
        return value
    return "/me"


class GoogleOAuth:
    """Authorization code + PKCE, locally verified OIDC ID tokens, no Google tokens persisted."""

    def __init__(self, settings, transport=None):
        self.settings, self.transport = settings, transport
        self.keys, self.keys_expires = [], 0

    async def profile(self, code, verifier, nonce):
        try:
            async with httpx.AsyncClient(
                timeout=15, transport=self.transport
            ) as client:
                response = await client.post(
                    "https://oauth2.googleapis.com/token",
                    data={
                        "client_id": self.settings.client_id,
                        "client_secret": self.settings.client_secret,
                        "redirect_uri": self.settings.redirect_uri,
                        "grant_type": "authorization_code",
                        "code": code,
                        "code_verifier": verifier,
                    },
                )
                response.raise_for_status()
                token = response.json()["id_token"]
                header = jwt.get_unverified_header(token)
                if header.get("alg") != "RS256":
                    raise ValueError("invalid algorithm")
                key = next(
                    (k for k in self.keys if k.get("kid") == header.get("kid")), None
                )
                if self.keys_expires <= time.monotonic() or key is None:
                    certs = await client.get(
                        "https://www.googleapis.com/oauth2/v3/certs"
                    )
                    certs.raise_for_status()
                    self.keys = certs.json()["keys"]
                    self.keys_expires = time.monotonic() + 3600
                    key = next(
                        (k for k in self.keys if k.get("kid") == header.get("kid")),
                        None,
                    )
                if not key:
                    raise ValueError("missing key")
                claims = jwt.decode(
                    token,
                    jwt.PyJWK.from_dict(key).key,
                    algorithms=["RS256"],
                    audience=self.settings.client_id,
                    issuer=["accounts.google.com", "https://accounts.google.com"],
                    options={"require": ["exp", "iat", "iss", "aud", "sub", "nonce"]},
                    leeway=30,
                )
                if not hmac.compare_digest(str(claims["nonce"]), nonce):
                    raise ValueError("invalid nonce")
                if (
                    claims.get("azp", self.settings.client_id)
                    != self.settings.client_id
                ):
                    raise ValueError("invalid authorized party")
                if (
                    not isinstance(claims["sub"], str)
                    or not 1 <= len(claims["sub"]) <= 255
                ):
                    raise ValueError("invalid subject")
                return claims
        except (httpx.HTTPError, jwt.PyJWTError, ValueError, KeyError, TypeError):
            # Never expose token responses, authorization codes or credentials.
            raise HTTPException(502, "Google 登录暂时未完成，请重试") from None


class LegacyCredential(StrictModel):
    room_id: str = Field(min_length=1, max_length=36)
    token: str = Field(min_length=32, max_length=128)


class LegacyImport(StrictModel):
    credentials: list[LegacyCredential] = Field(max_length=100)


class ReplayInput(StrictModel):
    nickname: str | None = Field(default=None, min_length=1, max_length=20)
    request_token: str = Field(
        min_length=32, max_length=128, pattern=r"^[A-Za-z0-9_-]+$"
    )


def user_view(user):
    return {
        "id": user.id,
        "email": user.email,
        "nickname": user.nickname,
        "avatar_url": user.avatar_url,
    }


class Identity:
    def __init__(self, factory, settings=None, google=None):
        self.factory = factory
        self.settings = settings or AuthSettings.from_env()
        self.google = google or GoogleOAuth(self.settings)
        self.admin_user_ids = frozenset(
            value.strip()
            for value in os.getenv("ADMIN_USER_IDS", "").split(",")
            if value.strip()
        )
        from .email_auth import EmailAuth

        self.email = EmailAuth(self)

    def is_admin(self, user):
        return bool(user and user.status == "ACTIVE" and user.id in self.admin_user_ids)

    def sign_in(self, db, request, response, guest, user):
        if user.status != "ACTIVE":
            raise HTTPException(403, "账号不可用")
        existing = self.current_user(db, request)
        if existing and existing.id != user.id:
            raise HTTPException(409, "请先退出当前账号")
        self.claim_guest_identity(db, guest, user)
        old = request.cookies.get(SESSION_COOKIE)
        if old:
            db.execute(
                update(AuthSession)
                .where(AuthSession.token_hash == service.token_hash(old))
                .values(revoked_at=now())
            )
        token = secrets.token_urlsafe(32)
        db.add(
            AuthSession(
                user_id=user.id,
                token_hash=service.token_hash(token),
                expires_at=int(time.time()) + SESSION_SECONDS,
            )
        )
        user.updated_at = user.last_login_at = now()
        self.cookie(response, SESSION_COOKIE, token, SESSION_SECONDS)

    def cookie(self, response, name, token, age, path="/"):
        response.set_cookie(
            name,
            token,
            max_age=age,
            path=path,
            httponly=True,
            secure=self.settings.cookie_secure,
            samesite="lax",
        )

    def current_user(self, db, request, required=False):
        token = request.cookies.get(SESSION_COOKIE, "")
        if (
            self.settings.cookie_secure
            and urlsplit(self.settings.redirect_uri).scheme == "https"
            and request.url.scheme != "https"
        ):
            token = ""
        user = (
            db.scalar(
                select(User)
                .join(AuthSession, AuthSession.user_id == User.id)
                .where(
                    AuthSession.token_hash == service.token_hash(token),
                    AuthSession.revoked_at.is_(None),
                    AuthSession.expires_at > int(time.time()),
                    User.status == "ACTIVE",
                )
            )
            if token
            else None
        )
        if required and not user:
            raise HTTPException(401, "请先登录查看自己的记录")
        return user

    def guest(self, db, request, lock=False):
        token = request.cookies.get(GUEST_COOKIE, "")
        query = select(GuestIdentity).where(
            GuestIdentity.token_hash == service.token_hash(token)
        )
        return db.scalar(query.with_for_update() if lock else query) if token else None

    def ensure(self, db, request, response):
        user, guest = self.current_user(db, request), self.guest(db, request, lock=True)
        if guest is None or (
            guest.claimed_user_id and (not user or guest.claimed_user_id != user.id)
        ):
            previous = guest
            token = secrets.token_urlsafe(32)
            guest = GuestIdentity(token_hash=service.token_hash(token))
            db.add(guest)
            db.flush()
            if not user:
                billing.carry_trial_usage(db, guest, previous=previous)
            self.cookie(response, GUEST_COOKIE, token, GUEST_SECONDS)
        if user:
            self.claim_guest_identity(db, guest, user)
        return user, guest

    @staticmethod
    def owner(record, user, guest):
        if record.creator_user_id or record.creator_guest_id:
            return
        record.creator_user_id = user.id if user else None
        record.creator_guest_id = guest.id

    def attach(self, db, participant, user, guest):
        if participant.user_id and (not user or participant.user_id != user.id):
            raise HTTPException(403, "此游戏身份属于另一个账号")
        if (
            participant.guest_identity_id
            and participant.guest_identity_id != guest.id
            and not (user and participant.user_id == user.id)
        ):
            raise HTTPException(403, "此游戏身份属于另一个访客")
        participant.guest_identity_id = participant.guest_identity_id or guest.id
        participant.user_id = user.id if user else None
        if user and participant.avatar_url is None:
            participant.avatar_url = user.avatar_url
        room = db.get(Room, participant.room_id)
        first = db.scalar(
            select(Participant.id)
            .where(Participant.room_id == room.id)
            .order_by(Participant.joined_at, Participant.id)
            .limit(1)
        )
        if participant.id == first:
            self.owner(room, user, guest)
            self.owner(db.get(Game, room.game_id), user, guest)

    def room_cookie(self, response, room_id, token):
        self.cookie(
            response,
            "sg_room_" + room_id,
            token,
            GUEST_SECONDS,
            path="/api/rooms/" + room_id,
        )

    def participant(self, db, room_id, request, authorization=None, required=True):
        user = self.current_user(db, request)
        guest = self.guest(db, request)
        token = (
            authorization[7:]
            if authorization and authorization.startswith("Bearer ")
            else request.cookies.get("sg_room_" + room_id)
        )
        p = None
        if token:
            try:
                p = service.authenticate(db, room_id, token)
            except HTTPException:
                if authorization:
                    raise
            if (
                p
                and p.user_id
                and (not user or p.user_id != user.id)
                or (
                    not authorization
                    and p
                    and p.guest_identity_id
                    and not p.user_id
                    and (
                        not guest
                        or guest.id != p.guest_identity_id
                        or guest.claimed_user_id
                    )
                )
            ):
                p = None
        if not p and not authorization and user:
            p = db.scalar(
                select(Participant)
                .where(
                    Participant.room_id == room_id,
                    Participant.user_id == user.id,
                    Participant.status != "LEFT",
                )
                .order_by(
                    Participant.is_host.desc(), Participant.joined_at, Participant.id
                )
                .limit(1)
            )
        if not p and not authorization and guest and not guest.claimed_user_id:
            p = db.scalar(
                select(Participant)
                .where(
                    Participant.room_id == room_id,
                    Participant.guest_identity_id == guest.id,
                    Participant.user_id.is_(None),
                    Participant.status != "LEFT",
                )
                .order_by(Participant.joined_at, Participant.id)
                .limit(1)
            )
        if not p and required:
            raise HTTPException(401, "请先使用昵称加入房间")
        return p

    @staticmethod
    def claim_guest_identity(db, guest, user):
        # Caller obtains this record from the HttpOnly cookie, under a row lock.
        if guest.claimed_user_id:
            if guest.claimed_user_id != user.id:
                raise HTTPException(409, "此访客记录已归属其他账号")
            return
        billing.claim_guest_usage(db, guest, user)
        for model, guest_column, user_column in (
            (Participant, Participant.guest_identity_id, Participant.user_id),
            (Game, Game.creator_guest_id, Game.creator_user_id),
            (Room, Room.creator_guest_id, Room.creator_user_id),
        ):
            db.execute(
                update(model)
                .where(guest_column == guest.id, user_column.is_(None))
                .values({user_column: user.id})
            )
        guest.claimed_user_id, guest.claimed_at = user.id, now()

    @staticmethod
    def rate_limit(db, value, limit=15, seconds=600):
        key, current = service.token_hash(value), int(time.time())
        if db.bind.dialect.name == "postgresql":
            lock = int.from_bytes(bytes.fromhex(key)[:8], "big", signed=True)
            db.execute(
                service.text("SELECT pg_advisory_xact_lock(:key)"), {"key": lock}
            )
        bucket = db.get(AuthRateLimit, key)
        if not bucket:
            bucket = AuthRateLimit(key=key, window_start=current, count=0)
            db.add(bucket)
        if current - bucket.window_start >= seconds:
            bucket.window_start, bucket.count = current, 0
        if bucket.count >= limit:
            raise HTTPException(
                429, "登录请求较多，请稍后重试", headers={"Retry-After": str(seconds)}
            )
        bucket.count += 1

    def router(self):
        router = APIRouter()

        @router.get("/api/auth/me")
        def me(request: Request, response: Response):
            with service.transaction(self.factory) as db:
                user, guest = self.ensure(db, request, response)
                response.headers["Cache-Control"] = "no-store"
                return {
                    "billing": billing.balance(db, user, guest),
                    "user": user_view(user) if user else None,
                    "is_admin": self.is_admin(user),
                    "google_enabled": self.settings.configured,
                    "email_login_visible": os.getenv("AUTH_EMAIL_LOGIN_VISIBLE", "false")
                    .strip()
                    .lower()
                    == "true",
                    "email_enabled": self.email.enabled(request),
                    "email_registration_enabled": self.email.settings.registration_enabled
                    and self.email.enabled(request),
                    "password_enabled": self.email.password_enabled(request),
                    "email_delivery": self.email.settings.mode
                    if self.email.enabled(request)
                    else "disabled",
                }

        @router.post("/api/auth/import-guest")
        def import_legacy(body: LegacyImport, request: Request, response: Response):
            imported = []
            with service.transaction(self.factory) as db:
                user, guest = self.ensure(db, request, response)
                for credential in body.credentials:
                    p = db.scalar(
                        select(Participant)
                        .where(
                            Participant.room_id == credential.room_id,
                            Participant.token_hash
                            == service.token_hash(credential.token),
                        )
                        .with_for_update()
                    )
                    if (
                        not p
                        or (p.user_id and (not user or p.user_id != user.id))
                        or (
                            p.guest_identity_id
                            and p.guest_identity_id != guest.id
                            and not (user and p.user_id == user.id)
                        )
                    ):
                        continue
                    self.attach(db, p, user, guest)
                    room = db.get(Room, p.room_id)
                    owns_creation = (
                        room.creator_user_id == user.id
                        if user
                        else room.creator_user_id is None
                        and room.creator_guest_id == guest.id
                    )
                    if owns_creation:
                        billing.charge_room(db, room, user, guest, legacy=True)
                    self.room_cookie(response, p.room_id, credential.token)
                    imported.append(p.room_id)
                if user:
                    locked_guest = db.scalar(
                        select(GuestIdentity)
                        .where(GuestIdentity.id == guest.id)
                        .with_for_update()
                    )
                    self.claim_guest_identity(db, locked_guest, user)
            return {"imported": imported}

        @router.get("/api/auth/google")
        def google_start(request: Request, return_to: str = "/me"):
            if not self.settings.configured:
                return RedirectResponse(
                    "/login?error=not_configured&return_to="
                    + urlencode({"x": safe_return_path(return_to)})[2:],
                    status_code=303,
                )
            state, browser = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
            verifier, nonce = secrets.token_urlsafe(64), secrets.token_urlsafe(32)
            challenge = (
                base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
                .rstrip(b"=")
                .decode()
            )
            response = RedirectResponse(
                "https://accounts.google.com/o/oauth2/v2/auth?"
                + urlencode(
                    {
                        "client_id": self.settings.client_id,
                        "redirect_uri": self.settings.redirect_uri,
                        "response_type": "code",
                        "scope": "openid email profile",
                        "state": state,
                        "nonce": nonce,
                        "code_challenge": challenge,
                        "code_challenge_method": "S256",
                        "prompt": "select_account",
                    }
                ),
                status_code=303,
            )
            with service.transaction(self.factory) as db:
                self.rate_limit(
                    db,
                    "google-start:"
                    + (request.client.host if request.client else "unknown"),
                )
                _, guest = self.ensure(db, request, response)
                db.add(
                    OAuthAttempt(
                        state_hash=service.token_hash(state),
                        browser_hash=service.token_hash(browser),
                        guest_identity_id=guest.id,
                        nonce=nonce,
                        code_verifier=verifier,
                        return_to=safe_return_path(return_to),
                        expires_at=int(time.time()) + 600,
                    )
                )
            self.cookie(
                response, OAUTH_COOKIE, browser, 600, path="/api/auth/google/callback"
            )
            return response

        @router.get("/api/auth/google/callback")
        async def callback(
            request: Request, state: str = "", code: str = "", error: str = ""
        ):
            return_to = "/me"
            try:
                with service.transaction(self.factory) as db:
                    self.rate_limit(
                        db,
                        "google-callback:"
                        + (request.client.host if request.client else "unknown"),
                        limit=30,
                    )
                with service.transaction(self.factory) as db:
                    attempt = db.scalar(
                        select(OAuthAttempt)
                        .where(OAuthAttempt.state_hash == service.token_hash(state))
                        .with_for_update()
                    )
                    guest = self.guest(db, request, lock=True)
                    if (
                        not attempt
                        or attempt.consumed_at
                        or attempt.expires_at <= int(time.time())
                        or not hmac.compare_digest(
                            attempt.browser_hash,
                            service.token_hash(request.cookies.get(OAUTH_COOKIE, "")),
                        )
                        or not guest
                        or guest.id != attempt.guest_identity_id
                    ):
                        raise HTTPException(400, "登录状态无效")
                    attempt.consumed_at = (
                        now()
                    )  # Commit before network calls, including cancellation/failure.
                    return_to, verifier, nonce, guest_id = (
                        attempt.return_to,
                        attempt.code_verifier,
                        attempt.nonce,
                        guest.id,
                    )
                if error or not code:
                    raise HTTPException(400, "登录已取消")
                claims = await self.google.profile(code, verifier, nonce)
                response = RedirectResponse(return_to, status_code=303)
                with service.transaction(self.factory) as db:
                    guest = self.guest(db, request, lock=True)
                    if not guest or guest.id != guest_id:
                        raise HTTPException(400, "访客身份已改变")
                    sub = claims["sub"]
                    if db.bind.dialect.name == "postgresql":
                        lock = int.from_bytes(
                            bytes.fromhex(service.token_hash(sub))[:8],
                            "big",
                            signed=True,
                        )
                        db.execute(
                            service.text("SELECT pg_advisory_xact_lock(:key)"),
                            {"key": lock},
                        )
                    user = db.scalar(
                        select(User).where(User.google_subject == sub).with_for_update()
                    )
                    nickname = str(claims.get("name") or "朋友")
                    nickname = (
                        "".join(c for c in nickname if ord(c) >= 32).strip()[:20]
                        or "朋友"
                    )
                    avatar = claims.get("picture")
                    if (
                        not isinstance(avatar, str)
                        or not avatar.startswith("https://")
                        or len(avatar) > 2048
                    ):
                        avatar = None
                    email = (
                        claims.get("email")
                        if claims.get("email_verified") is True
                        else None
                    )
                    if email is not None and (
                        not isinstance(email, str) or len(email) > 254
                    ):
                        email = None
                    if user is None and email:
                        self.email.lock_email(db, email.lower())
                        credential = db.get(EmailIdentity, email.lower())
                        candidate = (
                            db.get(User, credential.user_id) if credential else None
                        )
                        if candidate and candidate.google_subject is None:
                            # Google is authoritative only for Gmail / Workspace.
                            # Other verified third-party addresses can have changed owners.
                            if not (
                                email.lower().endswith("@gmail.com") or claims.get("hd")
                            ):
                                raise HTTPException(409, "请使用邮箱验证码验证后继续")
                            user = candidate
                            user.google_subject = sub
                    if user is None:
                        user = User(
                            google_subject=sub,
                            nickname=nickname,
                            avatar_url=avatar,
                            email=email,
                        )
                        db.add(user)
                        db.flush()
                    user.email, user.avatar_url, user.updated_at, user.last_login_at = (
                        email,
                        avatar,
                        now(),
                        now(),
                    )
                    self.sign_in(db, request, response, guest, user)
            except HTTPException as exc:
                failure = (
                    "email_verification_required"
                    if exc.detail == "请使用邮箱验证码验证后继续"
                    else "claim_conflict"
                    if exc.status_code == 409
                    else "cancelled"
                    if error
                    else "login_failed"
                )
                response = RedirectResponse(
                    "/login?" + urlencode({"error": failure, "return_to": return_to}),
                    status_code=303,
                )
            response.delete_cookie(
                OAUTH_COOKIE,
                path="/api/auth/google/callback",
                secure=self.settings.cookie_secure,
                httponly=True,
                samesite="lax",
            )
            response.headers["Cache-Control"] = "no-store"
            response.headers["Referrer-Policy"] = "no-referrer"
            return response

        @router.post("/api/auth/logout")
        def logout(request: Request, response: Response):
            with service.transaction(self.factory) as db:
                previous_user = self.current_user(db, request)
                previous_guest = self.guest(db, request, lock=True)
                token = request.cookies.get(SESSION_COOKIE, "")
                db.execute(
                    update(AuthSession)
                    .where(AuthSession.token_hash == service.token_hash(token))
                    .values(revoked_at=now())
                )
                # A fresh guest prevents the next account inheriting the logged-out user's browser identity.
                fresh_token = secrets.token_urlsafe(32)
                fresh = GuestIdentity(token_hash=service.token_hash(fresh_token))
                db.add(fresh)
                db.flush()
                billing.carry_trial_usage(db, fresh, previous_user, previous_guest)
                self.cookie(response, GUEST_COOKIE, fresh_token, GUEST_SECONDS)
            response.delete_cookie(
                SESSION_COOKIE,
                secure=self.settings.cookie_secure,
                httponly=True,
                samesite="lax",
            )
            return {"logged_out": True}

        @router.get("/api/me/history")
        def history(request: Request, response: Response, page: int = 1):
            if page < 1 or page > 10000:
                raise HTTPException(422, "页码无效")
            response.headers["Cache-Control"] = "no-store"
            with self.factory() as db:
                user = self.current_user(db, request, required=True)
                return self.history(db, user, page)

        @router.post("/api/me/games/{game_id}/replay", status_code=201)
        def replay(
            game_id: str, body: ReplayInput, request: Request, response: Response
        ):
            with service.transaction(self.factory) as db:
                user = self.current_user(db, request, required=True)
                _, guest = self.ensure(db, request, response)
                source = db.scalar(
                    select(Game).where(
                        Game.id == game_id, Game.creator_user_id == user.id
                    )
                )
                if not source:
                    raise HTTPException(404, "没有这局游戏的创建记录")
                prior = db.scalar(
                    select(Participant).where(
                        Participant.token_hash == service.token_hash(body.request_token)
                    )
                )
                if prior:
                    if prior.user_id != user.id:
                        raise HTTPException(403, "创建凭证不可用")
                    room = db.get(Room, prior.room_id)
                    p = prior
                else:
                    creation_token = secrets.token_urlsafe(32)
                    game = Game(
                        **{
                            key: getattr(source, key)
                            for key in (
                                "title",
                                "game_mode",
                                "language",
                                "config",
                                "description",
                                "source_type",
                                "original_prompt",
                                "theme",
                                "relationship",
                                "tone",
                                "ai_model",
                                "generation_version",
                            )
                        },
                        creation_token_hash=service.token_hash(creation_token),
                    )
                    self.owner(game, user, guest)
                    db.add(game)
                    db.flush()
                    for q in db.scalars(
                        select(Question)
                        .where(Question.game_id == source.id)
                        .order_by(Question.order)
                    ):
                        db.add(
                            Question(
                                game_id=game.id,
                                **{
                                    key: getattr(q, key)
                                    for key in (
                                        "content",
                                        "order",
                                        "type",
                                        "category",
                                        "options",
                                        "config",
                                    )
                                },
                            )
                        )
                    db.flush()
                    nickname = (body.nickname or user.nickname).strip()
                    if not nickname or any(ord(c) < 32 for c in nickname):
                        raise HTTPException(422, "昵称无效")
                    room, p = service.create_room(
                        db,
                        source.title,
                        nickname,
                        source.game_mode,
                        body.request_token,
                        game.id,
                        creation_token,
                        source.language,
                    )
                    self.attach(db, p, user, guest)
                self.room_cookie(response, room.id, body.request_token)
                billing.charge_room(db, room, user, guest, legacy=bool(prior))
                return {
                    "room": service.snapshot(db, room, p),
                    "session_token": body.request_token,
                }

        def owned_history_record(db, user, section, record_id):
            if section not in {"created", "joined", "results"}:
                raise HTTPException(404, "记录栏目不存在")
            model = Game if section == "created" else Participant
            owner = (
                Game.creator_user_id if section == "created" else Participant.user_id
            )
            record = db.scalar(
                select(model).where(model.id == record_id, owner == user.id)
            )
            if not record or (
                section == "results" and not db.get(Result, record.room_id)
            ):
                raise HTTPException(404, "记录不存在")
            return record

        @router.get("/api/me/trash")
        def trash_history(request: Request, response: Response, page: int = 1):
            if page < 1 or page > 10000:
                raise HTTPException(422, "页码无效")
            response.headers["Cache-Control"] = "no-store"
            with self.factory() as db:
                user = self.current_user(db, request, required=True)
                query = self.trash_query(user)
                rows = list(
                    db.scalars(
                        query.order_by(
                            HiddenHistoryRecord.created_at.desc(),
                            HiddenHistoryRecord.section,
                            HiddenHistoryRecord.record_id,
                        )
                        .offset((page - 1) * HISTORY_PAGE_SIZE)
                        .limit(HISTORY_PAGE_SIZE + 1)
                    )
                )
                records = []
                for row in rows[:HISTORY_PAGE_SIZE]:
                    if row.section == "created":
                        game = db.get(Game, row.record_id)
                    else:
                        participant = db.get(Participant, row.record_id)
                        game = db.get(Game, db.get(Room, participant.room_id).game_id)
                    records.append(
                        {
                            "record_id": row.record_id,
                            "section": row.section,
                            "title": game.title,
                            "game_mode": game.game_mode,
                            "removed_at": as_utc(row.created_at),
                        }
                    )
                return {
                    "records": records,
                    "page": page,
                    "total": db.scalar(
                        select(func.count()).select_from(query.subquery())
                    ),
                    "has_more": len(rows) > HISTORY_PAGE_SIZE,
                }

        @router.post("/api/me/history/{section}/{record_id}/hide")
        def hide_history(section: str, record_id: str, request: Request):
            with service.transaction(self.factory) as db:
                user = self.current_user(db, request, required=True)
                # Serialize duplicate removals on PostgreSQL as well as SQLite.
                db.scalar(select(User).where(User.id == user.id).with_for_update())
                owned_history_record(db, user, section, record_id)
                key = (user.id, section, record_id)
                if not db.get(HiddenHistoryRecord, key):
                    db.add(
                        HiddenHistoryRecord(
                            user_id=user.id, section=section, record_id=record_id
                        )
                    )
            return {"hidden": True}

        @router.post("/api/me/history/{section}/{record_id}/restore")
        def restore_history(section: str, record_id: str, request: Request):
            with service.transaction(self.factory) as db:
                user = self.current_user(db, request, required=True)
                db.scalar(select(User).where(User.id == user.id).with_for_update())
                owned_history_record(db, user, section, record_id)
                record = db.get(HiddenHistoryRecord, (user.id, section, record_id))
                if record and record.deleted_at:
                    raise HTTPException(409, "这条记录已彻底删除，无法恢复")
                if record:
                    db.delete(record)
            return {"restored": True, "section": section}

        @router.post("/api/me/history/{section}/{record_id}/delete")
        def delete_history(section: str, record_id: str, request: Request):
            with service.transaction(self.factory) as db:
                user = self.current_user(db, request, required=True)
                db.scalar(select(User).where(User.id == user.id).with_for_update())
                owned_history_record(db, user, section, record_id)
                record = db.get(HiddenHistoryRecord, (user.id, section, record_id))
                if not record:
                    raise HTTPException(404, "回收站中没有这条记录")
                if not record.deleted_at:
                    record.deleted_at = now()
            return {"deleted": True}

        self.email.routes(router)
        return router

    def trash_query(self, user):
        return select(HiddenHistoryRecord).where(
            HiddenHistoryRecord.user_id == user.id,
            HiddenHistoryRecord.deleted_at.is_(None),
            (
                (HiddenHistoryRecord.section == "created")
                & HiddenHistoryRecord.record_id.in_(
                    select(Game.id).where(Game.creator_user_id == user.id)
                )
            )
            | (
                HiddenHistoryRecord.section.in_(("joined", "results"))
                & HiddenHistoryRecord.record_id.in_(
                    select(Participant.id).where(Participant.user_id == user.id)
                )
            ),
        )

    def history(self, db, user, page):
        size = HISTORY_PAGE_SIZE
        offset = (page - 1) * size

        def hidden(section):
            return select(HiddenHistoryRecord.record_id).where(
                HiddenHistoryRecord.user_id == user.id,
                HiddenHistoryRecord.section == section,
            )

        created_query = select(Game).where(
            Game.creator_user_id == user.id, Game.id.not_in(hidden("created"))
        )
        played_query = select(Participant).where(
            Participant.user_id == user.id,
            Participant.status != "LEFT",
            Participant.id.not_in(hidden("joined")),
        )
        finished_query = (
            select(Participant)
            .join(Result, Result.room_id == Participant.room_id)
            .where(
                Participant.user_id == user.id,
                Participant.status != "LEFT",
                Participant.id.not_in(hidden("results")),
            )
        )
        created = list(
            db.scalars(
                created_query.order_by(Game.created_at.desc(), Game.id)
                .offset(offset)
                .limit(size + 1)
            )
        )
        played = list(
            db.scalars(
                played_query.order_by(Participant.joined_at.desc(), Participant.id)
                .offset(offset)
                .limit(size + 1)
            )
        )
        finished = list(
            db.scalars(
                finished_query.order_by(Result.created_at.desc(), Participant.id)
                .offset(offset)
                .limit(size + 1)
            )
        )
        games = []
        for game in created[:size]:
            room = db.scalar(
                select(Room)
                .where(Room.game_id == game.id)
                .order_by(Room.created_at.desc(), Room.id)
                .limit(1)
            )
            games.append(
                {
                    "game_id": game.id,
                    "title": game.title,
                    "game_mode": game.game_mode,
                    "created_at": as_utc(game.created_at),
                    "question_count": db.scalar(
                        select(func.count())
                        .select_from(Question)
                        .where(Question.game_id == game.id)
                    ),
                    "latest_room_id": room.id if room else None,
                    "latest_room_status": room.status if room else None,
                    "latest_room_created_at": as_utc(room.created_at) if room else None,
                    "participant_count": len(service.members(db, room.id))
                    if room
                    else 0,
                    "result_available": bool(room and db.get(Result, room.id)),
                }
            )

        def record(p, include_result=False):
            room, game = db.get(Room, p.room_id), None
            game = db.get(Game, room.game_id)
            data = {
                "room_id": room.id,
                "participant_id": p.id,
                "title": game.title,
                "game_mode": game.game_mode,
                "joined_at": as_utc(p.joined_at),
                "room_created_at": as_utc(room.created_at),
                "participant_count": len(service.members(db, room.id)),
                "status": room.status,
                "friends": [
                    x.nickname for x in service.members(db, room.id) if x.id != p.id
                ],
                "result_available": db.get(Result, room.id) is not None,
            }
            if include_result:
                # Public projection + this player's aggregate card, never Answer rows or private comparisons.
                result = result_snapshot(db, room, public=True)
                own = next(
                    (
                        x
                        for x in result.get("participants", [])
                        if x["participant_id"] == p.id
                    ),
                    {},
                )
                analysis = result["analysis"]["data"]
                role = (
                    next(
                        (
                            x
                            for x in analysis["participant_results"]
                            if x["participant_id"] == p.id
                        ),
                        {},
                    )
                    if analysis
                    else {}
                )
                score = (
                    {"votes": own.get("total_votes")}
                    if game.game_mode == "most_likely"
                    else own.get("knowledge_of_other", {})
                    if game.game_mode == "knows_me"
                    else own.get("dimensions", {})
                )
                data.update(
                    {
                        "role": role.get("role_name"),
                        "score": score,
                        "summary": role.get("summary")
                        or (
                            analysis["group_summary"]["description"]
                            if analysis
                            else None
                        ),
                        "result_created_at": as_utc(db.get(Result, room.id).created_at),
                        "score_labels": {
                            d["id"]: d["name"]
                            for d in result.get("dimension_definitions", [])
                        },
                    }
                )
            return data

        return {
            "created": games,
            "trash_count": db.scalar(
                select(func.count()).select_from(self.trash_query(user).subquery())
            ),
            "counts": {
                key: db.scalar(select(func.count()).select_from(query.subquery()))
                for key, query in (
                    ("created", created_query),
                    ("joined", played_query),
                    ("results", finished_query),
                )
            },
            "created_total": db.scalar(
                select(func.count())
                .select_from(Game)
                .where(Game.creator_user_id == user.id)
            ),
            "played": [record(p) for p in played[:size]],
            "results": [record(p, True) for p in finished[:size]],
            "page": page,
            "has_more": any(len(rows) > size for rows in (created, played, finished)),
            "has_more_by_tab": {
                "created": len(created) > size,
                "joined": len(played) > size,
                "results": len(finished) > size,
            },
        }
