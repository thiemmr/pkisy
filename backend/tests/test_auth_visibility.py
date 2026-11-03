# ruff: noqa: F811
import pytest
from test_auth import setup  # noqa: F401


@pytest.mark.parametrize(
    "value,visible",
    [
        (None, True),
        ("false", False),
        ("true", True),
        (" TRUE ", True),
        ("invalid", False),
    ],
)
def test_email_login_visibility_defaults_visible_and_can_be_disabled(
    setup, monkeypatch, value, visible
):
    client, *_ = setup
    if value is None:
        monkeypatch.delenv("AUTH_EMAIL_LOGIN_VISIBLE", raising=False)
    else:
        monkeypatch.setenv("AUTH_EMAIL_LOGIN_VISIBLE", value)
    response = client.get("/api/auth/me")
    assert response.status_code == 200
    assert response.json()["email_login_visible"] is visible
    assert response.json()["google_enabled"] is True
    assert response.headers["Cache-Control"] == "no-store"
