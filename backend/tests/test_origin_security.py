"""Origin checks for anonymous rooms, independent of Google login configuration."""

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.config import RequestSecuritySettings
from test_auth import setup  # noqa: F401 - shared isolated account/app fixture

PUBLIC_ORIGIN = "https://thee-sounds-employ-syracuse.trycloudflare.com"


@pytest.fixture(autouse=True)
def configured_origins(monkeypatch):
    monkeypatch.setenv(
        "ALLOWED_ORIGINS", f"http://localhost:8000, {PUBLIC_ORIGIN}/, https://game.test"
    )


def test_anonymous_guest_can_join_from_allowed_tunnel(setup):
    host, _, _, identity, app = setup
    assert identity.settings.redirect_uri.startswith("http://localhost:8000/")
    room = host.post(
        "/api/rooms", json={"title": "来源测试", "nickname": "房主"}
    ).json()["room"]
    guest = TestClient(app, base_url=PUBLIC_ORIGIN)
    try:
        assert guest.get("/api/auth/me").json()["user"] is None
        joined = guest.post(
            f"/api/rooms/{room['id']}/participants",
            json={"nickname": "匿名好友"},
            headers={"Origin": PUBLIC_ORIGIN, "Sec-Fetch-Site": "same-origin"},
        )
        assert joined.status_code == 201, joined.text
        state = joined.json()["room"]
        participant = next(p for p in state["participants"] if p["id"] == state["me"]["id"])
        assert participant["nickname"] == "匿名好友"
        assert guest.get("/api/auth/me").json()["user"] is None
    finally:
        guest.close()


@pytest.mark.parametrize("origin", [PUBLIC_ORIGIN, "https://game.test"])
def test_multiple_allowed_origins(setup, origin):
    client, *_ = setup
    response = client.post(
        "/api/rooms", json={},
        headers={"Origin": origin, "Sec-Fetch-Site": "same-origin"},
    )
    assert response.status_code == 422  # Reaches input validation, without writing data.


@pytest.mark.parametrize(
    "origin",
    ["https://attacker.test", PUBLIC_ORIGIN + ".attacker.test", "http://game.test"],
)
def test_unlisted_sources_cannot_bypass_with_same_origin_header(setup, origin):
    client, *_ = setup
    response = client.post(
        "/api/rooms", json={},
        headers={"Origin": origin, "Sec-Fetch-Site": "same-origin"},
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "请求来源不允许"


def test_allowed_origin_still_rejects_cross_site_requests(setup):
    client, *_ = setup
    assert client.post(
        "/api/rooms", json={},
        headers={"Origin": PUBLIC_ORIGIN, "Sec-Fetch-Site": "cross-site"},
    ).status_code == 403


def test_google_callback_does_not_grant_origin_access(setup):
    client, _, _, identity, _ = setup
    identity.settings = replace(
        identity.settings,
        redirect_uri="https://google-callback.test/api/auth/google/callback",
    )
    assert client.post(
        "/api/rooms", json={}, headers={"Origin": "https://google-callback.test"}
    ).status_code == 403


def test_local_requests_and_default_configuration(setup, monkeypatch):
    client, _, _, _, app = setup
    assert client.post(
        "/api/rooms", json={}, headers={"Origin": "http://localhost:8000"}
    ).status_code == 422
    local = TestClient(app, base_url="http://127.0.0.1:8123")
    try:
        assert local.post(
            "/api/rooms", json={}, headers={"Origin": "http://127.0.0.1:8123"}
        ).status_code == 422
    finally:
        local.close()
    monkeypatch.delenv("ALLOWED_ORIGINS")
    assert RequestSecuritySettings.from_env().allowed_origins == {
        "http://localhost:8000", "http://127.0.0.1:8000"
    }


def test_origin_configuration_normalizes_spaces_slashes_and_default_ports(monkeypatch):
    monkeypatch.setenv(
        "ALLOWED_ORIGINS", " https://GAME.test:443/ ,http://localhost:80,,"
    )
    assert RequestSecuritySettings.from_env().allowed_origins == {
        "https://game.test", "http://localhost"
    }


@pytest.mark.parametrize(
    "value",
    ["*", "https://*.test", "game.test", "https://game.test/room/id",
     "https://user:password@game.test", "https://game.test?room=id",
     "https://game.test#room", "https://game.test:bad"],
)
def test_invalid_origin_configuration_fails_at_startup(monkeypatch, value):
    monkeypatch.setenv("ALLOWED_ORIGINS", value)
    with pytest.raises(ValueError):
        RequestSecuritySettings.from_env()
