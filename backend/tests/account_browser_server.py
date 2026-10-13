"""Isolated browser-test server. Google/AI use signed local fixtures; not a production entrypoint."""

import json
import os
import secrets
import tempfile
import time
from pathlib import Path
from urllib.parse import parse_qs

import httpx
import uvicorn
from app.ai.analyst import ResultAnalyst
from app.ai.provider import ProviderResponse
from app.auth import AuthSettings, GoogleOAuth, Identity
from app.database import make_engine
from app.email_auth import MailSettings
from app.main import create_app
from app.feedback import FeedbackService, FeedbackSettings
from app.paddle_billing import PaddleBilling, PaddleSettings
from app.models import OAuthAttempt
from app.service import token_hash
from sqlalchemy.orm import sessionmaker
from test_analysis import valid_analysis
from test_auth import GoogleTransport
from test_multi_modes import mode_analysis


class BrowserGoogle(GoogleTransport):
    def __call__(self, request):
        if request.url.path.endswith("/token"):
            code = parse_qs(request.content.decode())["code"][0]
            subject, state = code.split(":", 1)
            with factory() as db:
                attempt = db.get(OAuthAttempt, token_hash(state))
                nonce, verifier = attempt.nonce, attempt.code_verifier
            import base64
            import hashlib

            challenge = (
                base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
                .rstrip(b"=")
                .decode()
            )
            self.codes[code] = (
                {
                    "sub": subject,
                    "iss": "https://accounts.google.com",
                    "aud": "test-client",
                    "iat": int(time.time()),
                    "exp": int(time.time()) + 300,
                    "nonce": nonce,
                    "name": "Google 测试玩家",
                    "email": subject + "@example.test",
                    "email_verified": True,
                },
                challenge,
            )
        return super().__call__(request)


class BrowserAnalyst:
    configured, model = True, "local-browser-test"

    async def generate(self, prompt, payload, schema):
        facts = payload["result_facts"]
        data = (
            valid_analysis(facts)
            if facts["game"]["game_mode"] == "most_likely"
            else mode_analysis(facts)
        )
        return ProviderResponse(data, self.model)


if __name__ == "__main__":
    port = int(os.getenv("ACCOUNT_TEST_PORT", "8001"))
    with tempfile.TemporaryDirectory(prefix="social-game-account-e2e-") as directory:
        engine = make_engine("sqlite:///" + directory.replace("\\", "/") + "/test.db")
        factory = sessionmaker(engine, expire_on_commit=False)
        settings = AuthSettings(
            "test-client",
            secrets.token_urlsafe(32),
            f"http://localhost:{port}/api/auth/google/callback",
            False,
        )
        identity = Identity(
            factory,
            settings,
            GoogleOAuth(settings, httpx.MockTransport(BrowserGoogle())),
        )
        identity.email.settings = MailSettings(
            mode="preview",
            secret=secrets.token_urlsafe(48),
            preview_dir=Path(__file__).resolve().parents[2]
            / "artifacts"
            / "test-email-preview",
        )
        app = create_app(
            engine,
            factory,
            identity=identity,
            analyst=ResultAnalyst(BrowserAnalyst()),
            feedback=FeedbackService(factory, identity, FeedbackSettings()),
            payments=PaddleBilling(factory, identity, PaddleSettings()),
        )
        print(json.dumps({"isolated_account_test_server": port}), flush=True)
        uvicorn.run(app, host="127.0.0.1", port=port, access_log=False)
