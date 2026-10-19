"""Unit tests never send requests to the configured paid model endpoint."""

import pytest
import app.main as main
from app.ai.analyst import ResultAnalyst
from app.feedback import FeedbackService, FeedbackSettings
from app.paddle_billing import PaddleBilling, PaddleSettings


class UnconfiguredProvider:
    configured = False
    model = "unit-test-disabled"


@pytest.fixture(autouse=True)
def disable_default_analysis_provider(monkeypatch):
    monkeypatch.setenv("BILLING_PROVIDER", "paddle")
    # Real primary/backup credentials in .env must never turn unit tests into
    # paid live calls. Tests that exercise configuration supply their own keys.
    for key in ("AI_API_KEY", "OPENAI_API_KEY", "AI_BACKUP_API_KEY"):
        monkeypatch.setenv(key, "")
    monkeypatch.setattr(
        main,
        "PaddleBilling",
        lambda factory, identity: PaddleBilling(factory, identity, PaddleSettings()),
    )
    monkeypatch.setattr(
        main,
        "FeedbackService",
        lambda factory, identity: FeedbackService(
            factory, identity, FeedbackSettings()
        ),
    )
    monkeypatch.setattr(
        main,
        "ResultAnalyst",
        lambda provider, timeout: ResultAnalyst(UnconfiguredProvider(), timeout),
    )
