"""Anonymous feedback, with a durable Resend notification queue."""

import asyncio
import logging
import os
import time
from dataclasses import dataclass
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import Field, field_validator
from sqlalchemy import select

from . import service
from .ai.schemas import Language, StrictModel
from .email_auth import RequestCode
from .models import Feedback, now

logger = logging.getLogger(__name__)


class FeedbackInput(StrictModel):
    request_id: UUID = Field(strict=False)
    message: str = Field(min_length=1, max_length=3000)
    contact_email: str | None = Field(default=None, max_length=254)
    page_path: str = Field(default="/", max_length=512)
    language: Language = "en"

    @field_validator("message")
    @classmethod
    def message_valid(cls, value):
        value = value.strip()
        if not value or any(ord(c) < 32 and c not in "\n\r\t" for c in value):
            raise ValueError("请填写反馈内容")
        return value

    @field_validator("contact_email")
    @classmethod
    def email_valid(cls, value):
        return RequestCode.email_valid(value) if value and value.strip() else None

    @field_validator("page_path")
    @classmethod
    def path_valid(cls, value):
        # Store the local path only. Never forward query tokens or fragments.
        if not value.startswith("/") or value.startswith("//") or "\\" in value or any(ord(c) < 32 for c in value):
            raise ValueError("页面地址无效")
        return urlsplit(value).path


@dataclass(frozen=True)
class FeedbackSettings:
    api_key: str = ""
    sender: str = ""
    recipient: str = ""

    @classmethod
    def from_env(cls):
        return cls(os.getenv("RESEND_API_KEY", ""), os.getenv("RESEND_FROM", ""), os.getenv("FEEDBACK_TO", ""))

    @property
    def configured(self):
        if not self.api_key or not self.sender or any(c in self.sender for c in "\r\n"):
            return False
        try:
            RequestCode.email_valid(self.recipient)
        except ValueError:
            return False
        return True


class FeedbackService:
    def __init__(self, factory, identity, settings=None, transport=None):
        self.factory, self.identity = factory, identity
        self.settings = settings or FeedbackSettings.from_env()
        self.transport = transport
        self.wake = asyncio.Event()
        self.task = None

    def router(self):
        router = APIRouter()

        @router.post("/api/feedback", status_code=201)
        async def submit(data: FeedbackInput, request: Request, response: Response):
            with service.transaction(self.factory) as db:
                user, guest = self.identity.ensure(db, request, response)
                existing = db.get(Feedback, str(data.request_id))
                if existing:
                    if existing.guest_identity_id != guest.id or any(
                        getattr(existing, field) != getattr(data, field)
                        for field in ("message", "contact_email", "page_path", "language")
                    ):
                        raise HTTPException(409, "请重新提交反馈")
                    return {"id": existing.id, "status": "received"}
                try:
                    self.identity.rate_limit(db, "feedback-ip:" + (request.client.host if request.client else "unknown"), limit=20, seconds=3600)
                    self.identity.rate_limit(db, "feedback-guest:" + guest.id, limit=5, seconds=3600)
                except HTTPException as exc:
                    raise HTTPException(429, "反馈提交较多，请稍后重试", headers=exc.headers) from None
                db.add(Feedback(
                    id=str(data.request_id), user_id=user.id if user else None,
                    guest_identity_id=guest.id, message=data.message,
                    contact_email=data.contact_email, page_path=data.page_path,
                    language=data.language,
                ))
            self.wake.set()
            return {"id": str(data.request_id), "status": "received"}

        return router

    async def start(self):
        self.task = asyncio.create_task(self.run())

    async def close(self):
        if self.task:
            self.task.cancel()
            try:
                await self.task
            except asyncio.CancelledError:
                pass

    async def run(self):
        while True:
            self.wake.clear()
            try:
                while await self.deliver_one():
                    pass
            except Exception:
                # Do not log user content, provider bodies, or secrets.
                logger.warning("Feedback notification worker will retry")
            try:
                await asyncio.wait_for(self.wake.wait(), timeout=30)
            except TimeoutError:
                pass

    async def deliver_one(self):
        if not self.settings.configured:
            return False
        current = int(time.time())
        with service.transaction(self.factory) as db:
            record = db.scalar(select(Feedback).where(
                Feedback.email_status.in_(["PENDING", "SENDING"]),
                Feedback.next_attempt_at <= current,
            ).order_by(Feedback.created_at).limit(1).with_for_update(skip_locked=True))
            if not record:
                return False
            record.email_status = "SENDING"
            record.email_attempts += 1
            record.next_attempt_at = current + 120
            feedback_id = record.id
            payload = {
                "from": self.settings.sender, "to": [self.settings.recipient],
                "subject": "Piksy · 新的意见反馈",
                "text": f"反馈编号：{record.id}\n页面：{record.page_path}\n界面语言：{record.language}\n时间：{record.created_at.isoformat()}\n身份：{'已登录用户' if record.user_id else '匿名访客'}\n联系邮箱：{record.contact_email or '未填写'}\n\n{record.message}",
            }
            if record.contact_email:
                payload["reply_to"] = record.contact_email
        try:
            async with httpx.AsyncClient(timeout=15, transport=self.transport) as client:
                result = await client.post("https://api.resend.com/emails", headers={
                    "Authorization": "Bearer " + self.settings.api_key,
                    "Idempotency-Key": "feedback/" + feedback_id,
                }, json=payload)
                result.raise_for_status()
                email_id = result.json().get("id")
                if not isinstance(email_id, str) or not 1 <= len(email_id) <= 128:
                    raise ValueError("Invalid delivery response")
        except (httpx.HTTPError, ValueError, AttributeError):
            with service.transaction(self.factory) as db:
                record = db.get(Feedback, feedback_id)
                record.email_status = "FAILED" if record.email_attempts >= 5 else "PENDING"
                record.next_attempt_at = current + min(900, 60 * 2 ** record.email_attempts)
            logger.warning("Feedback notification deferred: %s", feedback_id)
        else:
            with service.transaction(self.factory) as db:
                record = db.get(Feedback, feedback_id)
                record.email_status, record.email_id, record.sent_at = "SENT", email_id, now()
        return True
