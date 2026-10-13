import asyncio
import json
import subprocess
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest.mock import AsyncMock

import pytest
from app.ai.analyst import ResultAnalyst
from app.ai.designer import GameDesigner
from app.ai.drafts import DraftStore
from app.database import make_engine
from app.main import create_app
from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker
from test_analysis import FakeAnalystProvider
from test_designer import FakeProvider


@pytest.fixture
def health_app(tmp_path, monkeypatch):
    monkeypatch.setenv("PADDLE_ENV", "sandbox")
    for key in (
        "PADDLE_API_KEY",
        "PADDLE_CLIENT_TOKEN",
        "PADDLE_WEBHOOK_SECRET",
        "PADDLE_GAME_PACK_PRICE_ID",
        "PADDLE_PLUS_MONTHLY_PRICE_ID",
    ):
        monkeypatch.setenv(key, "")
    engine = make_engine(f"sqlite:///{tmp_path / 'health.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    static = tmp_path / "dist"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<!doctype html>HOME", encoding="utf-8")
    provider = FakeProvider()
    analyst = FakeAnalystProvider()
    app = create_app(
        engine,
        factory,
        static_dir=static,
        designer=GameDesigner(provider, DraftStore(factory)),
        analyst=ResultAnalyst(analyst),
    )
    with TestClient(app) as client:
        yield client, app, engine, provider, analyst
    engine.dispose()


def test_health_paths_are_real_json_without_auth_cache_or_ai_calls(health_app):
    client, _, _, provider, analyst = health_app
    for path in ("/api/health", "/health"):
        response = client.get(path)
        assert response.status_code == 200
        assert response.headers["content-type"] == "application/json"
        assert response.headers["cache-control"] == "no-store"
        assert "set-cookie" not in response.headers
        assert response.json() == {
            "status": "ok",
            "database": "sqlite",
            "realtime": "single_process",
            "ai_configured": True,
            "checks": {"database": "ok", "redis": "not_configured"},
        }
    provider.configured = False
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["ai_configured"] is False
    assert provider.calls == []
    assert analyst.calls == []


def test_database_failure_returns_503_without_connection_details_and_recovers(
    health_app,
):
    client, _, engine, _, _ = health_app

    def fail_select(connection, cursor, statement, parameters, context, many):
        if statement == "SELECT 1":
            raise OperationalError(
                statement, parameters, Exception("private-db-password")
            )

    event.listen(engine, "before_cursor_execute", fail_select)
    try:
        for path in ("/api/health", "/health"):
            response = client.get(path)
            assert response.status_code == 503
            assert response.json()["status"] == "error"
            assert response.json()["checks"]["database"] == "error"
            assert "private-db-password" not in response.text
            assert response.headers["cache-control"] == "no-store"
    finally:
        event.remove(engine, "before_cursor_execute", fail_select)
    assert client.get("/api/health").status_code == 200


@pytest.mark.parametrize("failure", [RedisConnectionError("private-redis-url"), False])
def test_redis_unavailable_is_not_reported_as_healthy_and_recovers(health_app, failure):
    client, app, _, _, _ = health_app
    redis = AsyncMock()
    app.state.hub.redis = redis
    try:
        if isinstance(failure, Exception):
            redis.ping.side_effect = failure
        else:
            redis.ping.return_value = failure
        response = client.get("/api/health")
        assert response.status_code == 503
        assert response.json()["realtime"] == "redis"
        assert response.json()["checks"] == {"database": "ok", "redis": "error"}
        assert "private-redis-url" not in response.text
        redis.ping.side_effect = None
        redis.ping.return_value = True
        response = client.get("/api/health")
        assert response.status_code == 200
        assert response.json()["checks"]["redis"] == "ok"
    finally:
        app.state.hub.redis = None


@pytest.mark.parametrize(
    "status,body,success",
    [
        (200, '{"status":"ok"}', True),
        (200, "<!doctype html>HOME", False),
        (200, '{"status":"error"}', False),
        (503, '{"status":"error"}', False),
    ],
)
def test_deployment_probe_checks_json_and_not_just_http_200(status, body, success):
    config = Path(__file__).resolve().parents[2] / "compose.production.yaml"
    line = next(
        line
        for line in config.read_text(encoding="utf-8").splitlines()
        if "test:" in line and "urllib.request.urlopen" in line
    )
    command = json.loads(line.split("test:", 1)[1].strip())[-1]
    assert "http://127.0.0.1:8000/api/health" in command

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            assert self.path == "/api/health"
            self.send_response(status)
            self.end_headers()
            self.wfile.write(body.encode())

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            probe = command.replace("127.0.0.1:8000", f"127.0.0.1:{server.server_port}")
            result = subprocess.run(
                [sys.executable, "-c", probe],
                check=False,
                capture_output=True,
                text=True,
                timeout=10,
            )
            assert (result.returncode == 0) is success
        finally:
            server.shutdown()
            thread.join(timeout=2)


def test_redis_ping_has_a_timeout(health_app):
    client, app, _, _, _ = health_app
    cancelled = False

    async def hang():
        nonlocal cancelled
        try:
            await asyncio.Future()
        finally:
            cancelled = True

    redis = AsyncMock()
    redis.ping.side_effect = hang
    app.state.hub.redis = redis
    try:
        started = time.monotonic()
        response = client.get("/api/health")
        assert response.status_code == 503
        assert response.json()["checks"]["redis"] == "error"
        assert time.monotonic() - started < 4
        assert cancelled
    finally:
        app.state.hub.redis = None
