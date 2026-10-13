"""Email reset proof is separate from login and never creates an account."""

import asyncio
import hmac
import secrets
import smtplib
import time

from fastapi import HTTPException
from pydantic import Field, SecretStr, model_validator
from sqlalchemy import func, or_, select, update

from . import service
from .ai.schemas import StrictModel
from .models import AuthSession, EmailChallenge, EmailIdentity, User, now, uid
from .passwords import hash_password

RESET_MESSAGE = "If an account exists for this email, we'll send a verification code."
INVALID_CODE = "验证码无效或已过期，请重新获取"
INVALID_PROOF = "重置验证已过期或已使用，请重新获取验证码"


class CompleteReset(StrictModel):
    challenge_id: str = Field(min_length=36, max_length=36)
    reset_token: SecretStr = Field(min_length=43, max_length=43)
    password: SecretStr = Field(min_length=8, max_length=128)
    confirm_password: SecretStr = Field(min_length=8, max_length=128)

    @model_validator(mode="after")
    def matching_passwords(self):
        if self.password.get_secret_value() != self.confirm_password.get_secret_value():
            raise ValueError("两次输入的密码不一致。")
        return self


class ResetCodes:
    def __init__(self, email):
        self.email = email
        self.identity = email.identity

    @staticmethod
    def pending(challenge_id):
        return {
            "challenge_id": challenge_id,
            "message": RESET_MESSAGE,
            "expires_in": 600,
            "retry_after": 60,
        }

    def request(self, data, request, response, background):
        # IP limits apply equally to all addresses. Address throttling always
        # returns the same acknowledgement, including unknown accounts.
        with service.transaction(self.identity.factory) as db:
            self.identity.rate_limit(
                db, "reset-send-ip:" + request.client.host, limit=15, seconds=3600
            )
        try:
            with service.transaction(self.identity.factory) as db:
                self.identity.rate_limit(
                    db, "reset-send-address:" + data.email, limit=5, seconds=3600
                )
        except HTTPException as exc:
            if exc.status_code != 429:
                raise
            return self.pending(uid())
        code, challenge_id = f"{secrets.randbelow(1000000):06d}", uid()
        with service.transaction(self.identity.factory) as db:
            self.email.lock_email(db, data.email)
            _, guest = self.identity.ensure(db, request, response)
            latest = db.scalar(
                select(EmailChallenge)
                .where(
                    EmailChallenge.email == data.email,
                    EmailChallenge.intent == "reset_password",
                )
                .order_by(EmailChallenge.expires_at.desc())
                .limit(1)
            )
            if latest and latest.expires_at - 600 + 60 > int(time.time()):
                return self.pending(
                    latest.id if latest.guest_identity_id == guest.id else uid()
                )
            credential = db.get(EmailIdentity, data.email)
            user = db.get(User, credential.user_id) if credential else None
            if not user:
                candidates = list(
                    db.scalars(
                        select(User).where(
                            func.lower(User.email) == data.email,
                            User.google_subject.is_not(None),
                        )
                    )
                )
                user = candidates[0] if len(candidates) == 1 else None
            eligible = user is not None and user.status == "ACTIVE"
            db.execute(
                update(EmailChallenge)
                .where(
                    EmailChallenge.email == data.email,
                    EmailChallenge.intent == "reset_password",
                    EmailChallenge.guest_identity_id == guest.id,
                )
                .values(consumed_at=now(), reset_token_hash=None, reset_expires_at=None)
            )
            from .auth import safe_return_path

            db.add(
                EmailChallenge(
                    id=challenge_id,
                    email=data.email,
                    guest_identity_id=guest.id,
                    intent="reset_password",
                    code_hash=self.email.digest(challenge_id, code),
                    return_to=safe_return_path(data.return_to),
                    expires_at=int(time.time()) + 600,
                    reset_user_id=user.id if eligible else None,
                )
            )
        if eligible:
            # Finish the HTTP response before contacting the mail provider.
            background.add_task(self.deliver, data.email, code, challenge_id)
        return self.pending(challenge_id)

    async def deliver(self, email, code, challenge_id):
        try:
            await asyncio.to_thread(self.email.deliver, email, code, challenge_id)
        except (OSError, smtplib.SMTPException):
            with service.transaction(self.identity.factory) as db:
                db.execute(
                    update(EmailChallenge)
                    .where(EmailChallenge.id == challenge_id)
                    .values(
                        consumed_at=now(), reset_token_hash=None, reset_expires_at=None
                    )
                )
            # The acknowledgement must not reveal delivery or account state.

    def locked_challenge(self, db, challenge_id):
        initial = db.get(EmailChallenge, challenge_id)
        if not initial:
            return None
        self.email.lock_email(db, initial.email)
        return db.scalar(
            select(EmailChallenge)
            .where(EmailChallenge.id == challenge_id)
            .execution_options(populate_existing=True)
            .with_for_update()
        )

    def verify(self, data, request):
        failure = None
        with service.transaction(self.identity.factory) as db:
            challenge = self.locked_challenge(db, data.challenge_id)
            guest = self.identity.guest(db, request, lock=True)
            if (
                not challenge
                or challenge.intent != "reset_password"
                or not guest
                or challenge.guest_identity_id != guest.id
                or challenge.consumed_at
                or challenge.expires_at <= int(time.time())
                or challenge.attempts >= 5
            ):
                failure = HTTPException(400, INVALID_CODE)
            elif not hmac.compare_digest(
                challenge.code_hash, self.email.digest(challenge.id, data.code)
            ):
                challenge.attempts += 1
                if challenge.attempts >= 5:
                    challenge.consumed_at = now()
                failure = HTTPException(400, "验证码错误，请重新输入")
            else:
                user = (
                    db.get(User, challenge.reset_user_id)
                    if challenge.reset_user_id
                    else None
                )
                if not user or user.status != "ACTIVE":
                    challenge.consumed_at = now()
                    failure = HTTPException(400, INVALID_CODE)
                else:
                    token = secrets.token_urlsafe(32)
                    challenge.consumed_at = now()
                    challenge.reset_token_hash = service.token_hash(token)
                    challenge.reset_expires_at = int(time.time()) + 300
                    result = {"reset_token": token, "expires_in": 300}
        if failure:
            raise failure
        return result

    def complete(self, data, request, response):
        with service.transaction(self.identity.factory) as db:
            self.identity.rate_limit(
                db, "reset-complete-ip:" + request.client.host, limit=30, seconds=600
            )
        with service.transaction(self.identity.factory) as db:
            challenge = self.locked_challenge(db, data.challenge_id)
            guest = self.identity.guest(db, request, lock=True)
            if (
                not challenge
                or challenge.intent != "reset_password"
                or not guest
                or challenge.guest_identity_id != guest.id
                or not challenge.consumed_at
                or not challenge.reset_token_hash
                or not challenge.reset_expires_at
                or challenge.reset_expires_at <= int(time.time())
                or not hmac.compare_digest(
                    challenge.reset_token_hash,
                    service.token_hash(data.reset_token.get_secret_value()),
                )
            ):
                raise HTTPException(400, INVALID_PROOF)
            user = db.get(User, challenge.reset_user_id)
            if not user or user.status != "ACTIVE":
                raise HTTPException(400, INVALID_PROOF)
            credential = db.get(EmailIdentity, challenge.email)
            if credential and credential.user_id != user.id:
                raise HTTPException(400, INVALID_PROOF)
            if not credential:
                credential = EmailIdentity(email=challenge.email, user_id=user.id)
                db.add(credential)
            credential.password_hash = hash_password(data.password.get_secret_value())
            db.flush()
            db.execute(
                update(AuthSession)
                .where(AuthSession.user_id == user.id)
                .values(revoked_at=now())
            )
            db.execute(
                update(EmailChallenge)
                .where(
                    or_(
                        EmailChallenge.reset_user_id == user.id,
                        EmailChallenge.email.in_(
                            select(EmailIdentity.email).where(
                                EmailIdentity.user_id == user.id
                            )
                        ),
                    )
                )
                .values(consumed_at=now(), reset_token_hash=None, reset_expires_at=None)
            )
            from .auth import SESSION_COOKIE

            response.delete_cookie(
                SESSION_COOKIE,
                httponly=True,
                secure=self.identity.settings.cookie_secure,
                samesite="lax",
            )
            return {
                "message": "Password updated successfully.",
                "return_to": challenge.return_to,
            }
