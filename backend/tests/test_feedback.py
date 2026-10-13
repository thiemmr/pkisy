import asyncio
import json
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.auth import AuthSettings, Identity
from app.database import make_engine
from app.feedback import FeedbackService, FeedbackSettings
from app.main import create_app
from app.migrations import migrate
from app.models import Feedback
from test_auth import setup, login


def body(**changes):
    return {"request_id": str(uuid4()), "message": "手机上按钮太小了", "page_path": "/play/test?token=private#secret", "language": "zh-CN", **changes}


def test_anonymous_saved_idempotent_private_and_rate_limited(setup):
    client, factory, _, _, _ = setup
    data = body(contact_email="me@example.com")
    first = client.post("/api/feedback", json=data)
    assert first.status_code == 201
    assert set(first.json()) == {"id", "status"}
    assert client.post("/api/feedback", json=data).json() == first.json()
    with factory() as db:
        records = list(db.scalars(select(Feedback)))
        assert len(records) == 1
        assert records[0].user_id is None
        assert records[0].guest_identity_id
        assert records[0].page_path == "/play/test"
        assert records[0].email_status == "PENDING"
    assert client.post("/api/feedback", json={**data, "message": "different"}).status_code == 409
    client.cookies.clear()
    assert client.post("/api/feedback", json=data).status_code == 409
    assert client.get("/api/feedback").status_code in {404, 405}
    for _ in range(5):
        assert client.post("/api/feedback", json=body()).status_code == 201
    assert client.post("/api/feedback", json=body()).status_code == 429


def test_signed_in_user_inferred_from_session(setup):
    client, factory, google, _, _ = setup
    user = login(client, google)
    saved = client.post("/api/feedback", json=body()).json()
    with factory() as db:
        assert db.get(Feedback, saved["id"]).user_id == user["id"]
    assert client.post("/api/feedback", json=body(user_id="forged")).status_code == 422


@pytest.mark.parametrize("changes", [
    {"message": "   "}, {"message": "a" * 3001}, {"contact_email": "invalid"},
    {"contact_email": "hi@example.com\r\nBcc: attacker@example.com"},
    {"page_path": "https://example.com/private"}, {"page_path": "//example.com"},
    {"language": "invalid"}, {"recipient": "attacker@example.com"},
])
def test_validation(setup, changes):
    client, *_ = setup
    assert client.post("/api/feedback", json=body(**changes)).status_code == 422


def test_cross_site_blocked(setup):
    client, *_ = setup
    assert client.post("/api/feedback", json=body(), headers={"Origin": "https://evil.test"}).status_code == 403


def test_notification_retry_and_restart_preserve_submission(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'feedback.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    identity = Identity(factory, AuthSettings(cookie_secure=False))
    unconfigured = FeedbackService(factory, identity, FeedbackSettings())
    app = create_app(engine, factory, identity=identity, feedback=unconfigured)
    data = body(contact_email="reply@example.com")
    with TestClient(app) as client:
        saved = client.post("/api/feedback", json=data)
        assert saved.status_code == 201
    migrate(engine)  # Existing records survive the additive migration.
    calls = []
    def transport(request):
        payload = json.loads(request.content)
        calls.append((request.headers["idempotency-key"], payload))
        assert payload["to"] == ["owner@example.com"]
        assert payload["reply_to"] == "reply@example.com"
        assert "private" not in payload["text"]
        assert "手机上按钮太小了" in payload["text"]
        return httpx.Response(503, json={"message": "secret-provider-error"}) if len(calls) == 1 else httpx.Response(200, json={"id": "email-123"})
    worker = FeedbackService(factory, identity, FeedbackSettings("test-secret", "Piksy <feedback@example.com>", "owner@example.com"), httpx.MockTransport(transport))
    assert asyncio.run(worker.deliver_one())
    with factory.begin() as db:
        row = db.get(Feedback, data["request_id"])
        assert row.email_status == "PENDING" and row.email_attempts == 1
        assert row.message == data["message"]
        row.next_attempt_at = 0
    # A fresh worker picks up the same durable record after restart.
    restarted = FeedbackService(factory, identity, worker.settings, worker.transport)
    assert asyncio.run(restarted.deliver_one())
    assert calls[0] == calls[1]
    assert not asyncio.run(restarted.deliver_one())
    with factory() as db:
        row = db.get(Feedback, data["request_id"])
        assert row.email_status == "SENT" and row.email_id == "email-123" and row.sent_at
    engine.dispose()
