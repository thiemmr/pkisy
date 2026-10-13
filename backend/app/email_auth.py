"""Email proof, delivery and login; never part of a GameMode handler."""

import asyncio
import hashlib
import hmac
import os
import re
import secrets
import smtplib
import ssl
import time
from dataclasses import dataclass
from email.message import EmailMessage
from pathlib import Path
from typing import Literal

import httpx
from fastapi import BackgroundTasks, HTTPException, Request, Response
from pydantic import Field, SecretStr, field_validator, model_validator
from sqlalchemy import func, select, update

from . import service
from .ai.schemas import StrictModel
from .config import PROJECT_ROOT
from .models import AuthSession, EmailChallenge, EmailIdentity, User, now, uid
from .passwords import hash_password, password_matches


class RequestCode(StrictModel):
    email: str = Field(min_length=3, max_length=254)
    return_to: str = Field(default="/me", max_length=512)
    intent: Literal["continue", "register", "reset_password"] = "continue"
    password: SecretStr | None = Field(default=None, min_length=8, max_length=128)

    @model_validator(mode="after")
    def registration_password_required(self):
        if self.intent == "register" and self.password is None:
            raise ValueError("密码至少需要 8 个字符")
        return self

    @field_validator("email")
    @classmethod
    def email_valid(cls, value):
        value = value.strip().lower()
        # Deliberately do not merge provider-specific dot or plus aliases.
        if not re.fullmatch(
            r"[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}",
            value,
        ):
            raise ValueError("请填写有效的邮箱地址")
        local, domain = value.rsplit("@", 1)
        if (
            len(local) > 64
            or local.startswith(".")
            or local.endswith(".")
            or ".." in value
            or any(
                part.startswith("-") or part.endswith("-") for part in domain.split(".")
            )
        ):
            raise ValueError("请填写有效的邮箱地址")
        return value


class VerifyCode(StrictModel):
    challenge_id: str = Field(min_length=36, max_length=36)
    code: str = Field(pattern=r"^[0-9]{6}$")
    password: SecretStr | None = Field(default=None, min_length=8, max_length=128)


class PasswordLogin(RequestCode):
    password: SecretStr = Field(min_length=1, max_length=128)


@dataclass(frozen=True)
class MailSettings:
    mode: str = "disabled"
    secret: str = ""
    host: str = ""
    port: int = 587
    username: str = ""
    password: str = ""
    sender: str = ""
    tls: str = "starttls"
    preview_dir: Path = PROJECT_ROOT / "backend" / "mail-preview"
    resend_api_key: str = ""
    resend_sender: str = ""
    registration_enabled: bool = True

    @classmethod
    def from_env(cls):
        return cls(
            mode=os.getenv("AUTH_EMAIL_DELIVERY", "disabled"),
            secret=os.getenv("EMAIL_CODE_SECRET", ""),
            host=os.getenv("SMTP_HOST", ""),
            port=int(os.getenv("SMTP_PORT", "587")),
            username=os.getenv("SMTP_USERNAME", ""),
            password=os.getenv("SMTP_PASSWORD", ""),
            sender=os.getenv("SMTP_FROM", ""),
            tls=os.getenv("SMTP_TLS", "starttls"),
            resend_api_key=os.getenv("RESEND_API_KEY", ""),
            resend_sender=os.getenv("RESEND_FROM", ""),
            registration_enabled=os.getenv("AUTH_EMAIL_REGISTRATION_ENABLED", "false")
            .strip()
            .lower()
            == "true",
        )


class EmailAuth:
    def __init__(self, identity, settings=None, deliver=None, resend_transport=None):
        self.identity = identity
        self.settings = settings or MailSettings.from_env()
        self.deliver = deliver or self.send
        self.resend_transport = resend_transport

    def enabled(self, request):
        s = self.settings
        if len(s.secret) < 32:
            return False
        local = (
            request.url.hostname in {"localhost", "127.0.0.1"}
            and request.client
            and request.client.host in {"127.0.0.1", "::1"}
        )
        if s.mode == "preview":
            return bool(local)
        configured = (
            s.mode == "smtp" and s.host and s.sender and s.tls in {"ssl", "starttls"}
        ) or (
            s.mode == "resend"
            and s.resend_api_key
            and s.resend_sender
            and not any(c in s.resend_sender for c in "\r\n")
        )
        return bool(
            configured
            and (
                local
                or (
                    request.url.scheme == "https"
                    and self.identity.settings.cookie_secure
                )
            )
        )

    def password_enabled(self, request):
        local = (
            request.url.hostname in {"localhost", "127.0.0.1"}
            and request.client
            and request.client.host in {"127.0.0.1", "::1"}
        )
        return bool(
            local
            or (request.url.scheme == "https" and self.identity.settings.cookie_secure)
        )

    def digest(self, challenge_id, code):
        return hmac.new(
            self.settings.secret.encode(),
            f"{challenge_id}:{code}".encode(),
            hashlib.sha256,
        ).hexdigest()

    def send(self, email, code, challenge_id):
        with self.identity.factory() as db:
            challenge = db.get(EmailChallenge, challenge_id)
            resetting = bool(challenge and challenge.intent == "reset_password")
        message = EmailMessage()
        message["Subject"] = (
            "Reset your Piksy password" if resetting else "邮箱验证码 · Piksy"
        )
        message["From"] = (
            self.settings.resend_sender
            if self.settings.mode == "resend"
            else self.settings.sender
        ) or "games@localhost"
        message["To"] = email
        message.set_content(
            f"Your verification code is: {code}\n\nThis code expires in 10 minutes and can only be used once.\nYou can use it to reset or set a password for your existing Piksy account.\nIf you didn't request this, ignore this email."
            if resetting
            else f"你的验证码是：{code}\n\n用于验证邮箱，10 分钟内有效，仅可使用一次。\n如果不是你发起的请求，请忽略这封邮件。"
        )
        if self.settings.mode == "preview":
            self.settings.preview_dir.mkdir(parents=True, exist_ok=True)
            with (self.settings.preview_dir / f"{challenge_id}.eml").open(
                "xb"
            ) as preview:
                preview.write(message.as_bytes())
            return
        if self.settings.mode == "resend":
            try:
                with httpx.Client(
                    timeout=15, transport=self.resend_transport
                ) as client:
                    response = client.post(
                        "https://api.resend.com/emails",
                        headers={
                            "Authorization": "Bearer " + self.settings.resend_api_key,
                            "Idempotency-Key": "email-code/" + challenge_id,
                        },
                        json={
                            "from": self.settings.resend_sender,
                            "to": [email],
                            "subject": str(message["Subject"]),
                            "text": message.get_content(),
                        },
                    )
                    response.raise_for_status()
                    payload = response.json()
                    if (
                        not isinstance(payload, dict)
                        or not isinstance(payload.get("id"), str)
                        or not payload["id"]
                    ):
                        raise ValueError("invalid delivery response")
            except (httpx.HTTPError, ValueError):
                # Never include Resend's response, API key or verification code.
                raise OSError("Resend 邮件发送未完成") from None
            return
        context = ssl.create_default_context()
        constructor = smtplib.SMTP_SSL if self.settings.tls == "ssl" else smtplib.SMTP
        kwargs = {"context": context} if self.settings.tls == "ssl" else {}
        with constructor(
            self.settings.host, self.settings.port, timeout=15, **kwargs
        ) as smtp:
            if self.settings.tls == "starttls":
                smtp.starttls(context=context)
            if self.settings.username:
                smtp.login(self.settings.username, self.settings.password)
            smtp.send_message(message)

    def routes(self, router):
        from .auth import safe_return_path
        from .reset_codes import CompleteReset, ResetCodes

        reset = ResetCodes(self)

        @router.post("/api/auth/login")
        def password_login(data: PasswordLogin, request: Request, response: Response):
            if not self.password_enabled(request):
                raise HTTPException(503, "请通过 HTTPS 登录")
            with service.transaction(self.identity.factory) as db:
                self.identity.rate_limit(
                    db, "password-ip:" + request.client.host, limit=30, seconds=600
                )
                self.identity.rate_limit(
                    db, "password-email:" + data.email, limit=10, seconds=600
                )
            with service.transaction(self.identity.factory) as db:
                self.lock_email(db, data.email)
                credential = db.get(EmailIdentity, data.email)
                matches = password_matches(
                    data.password.get_secret_value(),
                    credential.password_hash if credential else None,
                )
                user = db.get(User, credential.user_id) if credential else None
                if not matches or not user or user.status != "ACTIVE":
                    raise HTTPException(401, "邮箱或密码不正确")
                _, guest = self.identity.ensure(db, request, response)
                self.identity.sign_in(db, request, response, guest, user)
                return {"return_to": safe_return_path(data.return_to)}

        @router.post("/api/auth/request-code")
        async def request_code(
            data: RequestCode,
            request: Request,
            response: Response,
            background: BackgroundTasks,
        ):
            if data.intent == "register" and not self.settings.registration_enabled:
                raise HTTPException(403, "邮箱注册暂时关闭")
            if not self.enabled(request):
                raise HTTPException(503, "邮箱登录尚未配置，仍可使用 Google 或匿名试玩")
            if data.intent == "reset_password":
                return reset.request(data, request, response, background)
            ip = request.client.host
            # Commit rate limits even if cooldown/delivery later rejects the request.
            with service.transaction(self.identity.factory) as db:
                self.identity.rate_limit(
                    db, "email-send-ip:" + ip, limit=15, seconds=3600
                )
                self.identity.rate_limit(
                    db, "email-send-address:" + data.email, limit=5, seconds=3600
                )
            code, challenge_id = f"{secrets.randbelow(1000000):06d}", uid()
            with service.transaction(self.identity.factory) as db:
                self.lock_email(db, data.email)
                if not self.settings.registration_enabled and not (
                    db.get(EmailIdentity, data.email)
                    or db.scalar(
                        select(User.id)
                        .where(
                            func.lower(User.email) == data.email,
                            User.google_subject.is_not(None),
                        )
                        .limit(1)
                    )
                ):
                    raise HTTPException(403, "邮箱注册暂时关闭")
                if data.intent == "register" and (
                    db.get(EmailIdentity, data.email)
                    or db.scalar(
                        select(User.id)
                        .where(
                            func.lower(User.email) == data.email,
                            User.google_subject.is_not(None),
                        )
                        .limit(1)
                    )
                ):
                    raise HTTPException(409, "邮箱已注册，请登录或设置密码")
                _, guest = self.identity.ensure(db, request, response)
                latest = db.scalar(
                    select(EmailChallenge)
                    .where(EmailChallenge.email == data.email)
                    .order_by(EmailChallenge.expires_at.desc())
                    .limit(1)
                )
                if latest and latest.expires_at - 600 + 60 > int(time.time()):
                    raise HTTPException(
                        429,
                        "请等待 60 秒后重新发送验证码",
                        headers={"Retry-After": "60"},
                    )
                db.execute(
                    update(EmailChallenge)
                    .where(
                        EmailChallenge.email == data.email,
                        EmailChallenge.guest_identity_id == guest.id,
                        EmailChallenge.consumed_at.is_(None),
                    )
                    .values(consumed_at=now())
                )
                db.add(
                    EmailChallenge(
                        id=challenge_id,
                        email=data.email,
                        guest_identity_id=guest.id,
                        code_hash=self.digest(challenge_id, code),
                        return_to=safe_return_path(data.return_to),
                        intent=data.intent,
                        expires_at=int(time.time()) + 600,
                    )
                )
            try:
                await asyncio.to_thread(self.deliver, data.email, code, challenge_id)
            except (OSError, smtplib.SMTPException):
                # SMTP failures must never expose passwords, codes or server responses.
                with service.transaction(self.identity.factory) as db:
                    db.execute(
                        update(EmailChallenge)
                        .where(EmailChallenge.id == challenge_id)
                        .values(consumed_at=now())
                    )
                raise HTTPException(502, "邮件发送未完成，请稍后重试") from None
            return {
                "challenge_id": challenge_id,
                "expires_in": 600,
                "retry_after": 60,
                "delivery": self.settings.mode,
            }

        @router.post("/api/auth/verify-code")
        def verify_code(data: VerifyCode, request: Request, response: Response):
            if not self.enabled(request):
                raise HTTPException(503, "邮箱登录尚未配置")
            with service.transaction(self.identity.factory) as db:
                self.identity.rate_limit(
                    db, "email-verify-ip:" + request.client.host, limit=60, seconds=600
                )
            with self.identity.factory() as db:
                challenge = db.get(EmailChallenge, data.challenge_id)
                resetting = bool(challenge and challenge.intent == "reset_password")
            if resetting:
                return reset.verify(data, request)
            failure = None
            with service.transaction(self.identity.factory) as db:
                challenge = db.scalar(
                    select(EmailChallenge)
                    .where(EmailChallenge.id == data.challenge_id)
                    .with_for_update()
                )
                guest = self.identity.guest(db, request, lock=True)
                if (
                    not challenge
                    or not guest
                    or challenge.guest_identity_id != guest.id
                    or challenge.consumed_at
                    or challenge.expires_at <= int(time.time())
                    or challenge.attempts >= 5
                ):
                    failure = HTTPException(400, "验证码无效或已过期，请重新获取")
                elif (
                    challenge.intent == "register"
                    and not self.settings.registration_enabled
                ):
                    failure = HTTPException(403, "邮箱注册暂时关闭")
                elif not hmac.compare_digest(
                    challenge.code_hash, self.digest(challenge.id, data.code)
                ):
                    challenge.attempts += 1
                    if challenge.attempts >= 5:
                        challenge.consumed_at = now()
                    failure = HTTPException(400, "验证码错误，请重新输入")
                else:
                    self.lock_email(db, challenge.email)
                    if challenge.intent == "continue" and data.password is not None:
                        raise HTTPException(422, "密码重置需要先验证重置验证码")
                    if challenge.intent != "continue" and data.password is None:
                        raise HTTPException(422, "请设置密码")
                    credential = db.get(EmailIdentity, challenge.email)
                    user = db.get(User, credential.user_id) if credential else None
                    if user and challenge.intent == "register":
                        failure = HTTPException(409, "邮箱已注册，请登录或设置密码")
                    if not user:
                        # Existing Google email was stored only after Google verified it.
                        candidates = list(
                            db.scalars(
                                select(User).where(
                                    func.lower(User.email) == challenge.email,
                                    User.google_subject.is_not(None),
                                )
                            )
                        )
                        if len(candidates) > 1:
                            failure = HTTPException(
                                409, "此邮箱关联多个 Google 账号，请使用 Google 登录"
                            )
                        elif candidates and challenge.intent == "register":
                            failure = HTTPException(409, "邮箱已注册，请登录或设置密码")
                        elif not candidates and not self.settings.registration_enabled:
                            failure = HTTPException(403, "邮箱注册暂时关闭")
                        else:
                            user = (
                                candidates[0]
                                if candidates
                                else User(
                                    email=challenge.email,
                                    nickname=challenge.email.split("@")[0][:20],
                                )
                            )
                            db.add(user)
                            db.flush()
                            db.add(
                                EmailIdentity(email=challenge.email, user_id=user.id)
                            )
                    challenge.consumed_at = now()
                    if not failure:
                        if data.password is not None:
                            db.flush()
                            credential = db.get(EmailIdentity, challenge.email)
                            credential.password_hash = hash_password(
                                data.password.get_secret_value()
                            )
                            # A password change invalidates old sessions and outstanding codes.
                            db.execute(
                                update(AuthSession)
                                .where(
                                    AuthSession.user_id == user.id,
                                    AuthSession.revoked_at.is_(None),
                                )
                                .values(revoked_at=now())
                            )
                            db.execute(
                                update(EmailChallenge)
                                .where(
                                    EmailChallenge.email == challenge.email,
                                    EmailChallenge.consumed_at.is_(None),
                                )
                                .values(consumed_at=now())
                            )
                        self.identity.sign_in(db, request, response, guest, user)
                        result = {
                            "user": {
                                "id": user.id,
                                "email": user.email,
                                "nickname": user.nickname,
                                "avatar_url": user.avatar_url,
                            },
                            "return_to": challenge.return_to,
                        }
            if failure:
                raise failure
            return result

        @router.post("/api/auth/reset-password")
        def complete_reset(data: CompleteReset, request: Request, response: Response):
            if not self.password_enabled(request):
                raise HTTPException(503, "请通过 HTTPS 登录")
            return reset.complete(data, request, response)

    @staticmethod
    def lock_email(db, email):
        if db.bind.dialect.name == "postgresql":
            key = int.from_bytes(
                hashlib.sha256(("email:" + email).encode()).digest()[:8],
                "big",
                signed=True,
            )
            db.execute(service.text("SELECT pg_advisory_xact_lock(:key)"), {"key": key})
