import asyncio
import copy
import json
import logging

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

from app.ai.analyst import ResultAnalyst
from app.ai.designer import GameDesigner
from app.ai.drafts import DraftStore
from app.ai.provider import (
    FailoverProvider,
    InvalidStructuredOutput,
    OpenAICompatibleProvider,
    ProviderError,
    ProviderResponse,
    create_provider,
)
from app.ai.router import GameModeRouter
from app.config import AISettings
from app.database import make_engine
from app.main import create_app
from app.models import Game, GameDraft, ResultAnalysis, Room, RoomCharge
from test_designer import FakeProvider
from test_game import auth
from test_multi_modes import (
    ModeAnalystProvider,
    await_result,
    choose,
    create_mode,
    finish_knows,
    start,
)


class Recorder:
    configured = True

    def __init__(self, output=None, delay=0, model="primary"):
        self.output, self.delay, self.model = output, delay, model
        self.calls = []

    async def generate(self, prompt, payload, schema):
        self.calls.append(copy.deepcopy((prompt, payload, schema)))
        if self.delay:
            await asyncio.sleep(self.delay)
        if isinstance(self.output, Exception):
            raise self.output
        return ProviderResponse(self.output or {"ok": True}, self.model, 12, 7)


def generate(provider):
    return asyncio.run(provider.generate("instructions", {"input": "private"}, {}))


def test_primary_success_never_calls_backup():
    primary, backup = Recorder(), Recorder(model="backup")
    result = generate(FailoverProvider(primary, backup))
    assert result.model == "primary"
    assert len(primary.calls) == 1 and not backup.calls


@pytest.mark.parametrize("style", ["responses", "chat_completions"])
@pytest.mark.parametrize("status", [401, 402, 403, 404, 408, 429, 500, 502, 503, 504])
def test_http_failover_keeps_payload_schema_and_actual_model(style, status, caplog):
    sent = []

    def handler(request):
        body = json.loads(request.content)
        sent.append((request.url.host, body))
        if request.url.host == "primary.test":
            assert request.headers["authorization"] == "Bearer primary-secret"
            return httpx.Response(status, text="sensitive upstream body")
        assert request.headers["authorization"] == "Bearer backup-secret"
        if style == "responses":
            assert body["text"]["format"]["strict"] is True
            payload = {
                "status": "completed",
                "output": [
                    {
                        "type": "message",
                        "content": [{"type": "output_text", "text": '{"ok": true}'}],
                    }
                ],
            }
        else:
            assert body["response_format"]["json_schema"]["strict"] is True
            payload = {
                "choices": [
                    {"finish_reason": "stop", "message": {"content": '{"ok": true}'}}
                ]
            }
        return httpx.Response(
            200,
            json={
                **payload,
                "model": "actual-backup-version",
                "usage": {"input_tokens": 123, "output_tokens": 45},
            },
        )

    transport = httpx.MockTransport(handler)
    providers = [
        OpenAICompatibleProvider(
            AISettings(
                api_key=f"{name}-secret",
                base_url=f"https://{name}.test/v1",
                model=name,
                api_style=style,
            ),
            transport,
        )
        for name in ("primary", "backup")
    ]
    provider = FailoverProvider(*providers)
    with caplog.at_level(logging.WARNING, logger="ai_failover"):
        result = asyncio.run(
            provider.generate(
                "private instructions",
                {"input": "private prompt"},
                {"type": "object", "properties": {"ok": {"type": "boolean"}}},
            )
        )
    assert result.data == {"ok": True}
    assert (result.model, result.input_tokens, result.output_tokens) == (
        "actual-backup-version",
        123,
        45,
    )
    assert len(sent) == 2
    primary_body, backup_body = sent[0][1], sent[1][1]
    primary_body.pop("model")
    backup_body.pop("model")
    assert primary_body == backup_body
    for secret in ("primary-secret", "backup-secret", "private", "sensitive", ".test"):
        assert secret not in caplog.text


@pytest.mark.parametrize("code", ["timeout", "connection_failed"])
def test_network_failure_falls_back_once(code):
    primary, backup = Recorder(ProviderError(code)), Recorder(model="backup")
    assert generate(FailoverProvider(primary, backup)).model == "backup"
    assert primary.calls == backup.calls
    assert len(backup.calls) == 1


@pytest.mark.parametrize("exception", [httpx.ReadTimeout, httpx.ConnectError])
def test_http_transport_failure_switches_to_backup(exception):
    def handler(request):
        raise exception("private upstream detail", request=request)

    primary = OpenAICompatibleProvider(
        AISettings(api_key="private", model="primary"), httpx.MockTransport(handler)
    )
    backup = Recorder(model="backup")
    assert generate(FailoverProvider(primary, backup)).model == "backup"
    assert len(backup.calls) == 1


@pytest.mark.parametrize("style", ["responses", "chat_completions"])
def test_qwen_flash_disables_thinking_and_keeps_native_schema(style):
    def handler(request):
        body = json.loads(request.content)
        assert body["enable_thinking"] is False
        assert request.url.path.endswith("/chat/completions")
        assert body["response_format"]["type"] == "json_schema"
        assert body["response_format"]["json_schema"]["strict"] is True
        payload = {
            "choices": [
                {"finish_reason": "stop", "message": {"content": '{"ok": true}'}}
            ]
        }
        return httpx.Response(200, json={**payload, "model": "qwen3.8-flash"})

    provider = OpenAICompatibleProvider(
        AISettings(api_key="test-only", model="qwen3.8-flash", api_style=style),
        httpx.MockTransport(handler),
    )
    assert generate(provider).data == {"ok": True}
    assert provider.settings.api_style == "chat_completions"


def test_qwen_native_schema_keeps_business_bounds_without_changing_other_providers():
    from app.ai.provider import provider_schema

    schema = {
        "type": "object",
        "properties": {
            "options": {
                "type": "array",
                "minItems": 3,
                "maxItems": 4,
                "items": {"type": "string", "minLength": 1, "maxLength": 120},
            },
            "score": {"type": "integer", "minimum": 0, "maximum": 3},
        },
    }
    native = provider_schema(schema, retain_bounds=True)
    assert native["properties"]["options"]["maxItems"] == 4
    assert native["properties"]["options"]["items"]["maxLength"] == 120
    assert native["properties"]["score"]["maximum"] == 3
    portable = provider_schema(schema)
    assert "maxItems" not in portable["properties"]["options"]
    assert "maximum" not in portable["properties"]["score"]
    assert schema["properties"]["options"]["maxItems"] == 4


@pytest.mark.parametrize("style", ["responses", "chat_completions"])
def test_native_safety_refusal_does_not_call_backup(style):
    def handler(request):
        if style == "responses":
            data = {
                "status": "completed",
                "output": [
                    {
                        "type": "message",
                        "content": [{"type": "refusal", "refusal": "no"}],
                    }
                ],
            }
        else:
            data = {
                "choices": [{"finish_reason": "stop", "message": {"refusal": "no"}}]
            }
        return httpx.Response(200, json=data)

    primary = OpenAICompatibleProvider(
        AISettings(api_key="private", model="primary", api_style=style),
        httpx.MockTransport(handler),
    )
    backup = Recorder()
    with pytest.raises(ProviderError, match="refused"):
        generate(FailoverProvider(primary, backup))
    assert not backup.calls


@pytest.mark.parametrize(
    "error",
    [
        ProviderError("refused"),
        ProviderError("invalid_configuration"),
        ProviderError("provider_failed", status_code=400),
        ProviderError("provider_failed", status_code=422),
        InvalidStructuredOutput("bad schema output"),
    ],
)
def test_refusals_request_errors_and_invalid_output_do_not_switch(error):
    primary, backup = Recorder(error), Recorder()
    with pytest.raises(type(error)) as raised:
        generate(FailoverProvider(primary, backup))
    assert raised.value is error
    assert not backup.calls


def test_no_backup_preserves_primary_timeout_behavior():
    primary, backup = Recorder(delay=0.02), Recorder()
    backup.configured = False
    assert (
        generate(FailoverProvider(primary, backup, primary_timeout=0.001)).model
        == "primary"
    )
    assert not backup.calls


def test_missing_primary_can_use_configured_backup():
    primary, backup = Recorder(), Recorder(model="backup")
    primary.configured = False
    provider = FailoverProvider(primary, backup)
    assert provider.configured and provider.model == "backup"
    assert generate(provider).model == "backup"
    assert not primary.calls


def test_both_fail_without_loops():
    primary, backup = (
        Recorder(ProviderError("connection_failed")),
        Recorder(ProviderError("rate_limited")),
    )
    with pytest.raises(ProviderError, match="rate_limited"):
        generate(FailoverProvider(primary, backup))
    assert len(primary.calls) == len(backup.calls) == 1


def test_primary_timeout_leaves_time_for_backup():
    primary, backup = Recorder(delay=1), Recorder(model="backup")
    provider = FailoverProvider(
        primary, backup, primary_timeout=0.01, backup_timeout=0.02
    )
    assert generate(provider).model == "backup"
    assert len(primary.calls) == len(backup.calls) == 1


def test_backup_timeout_is_a_safe_provider_error():
    provider = FailoverProvider(
        Recorder(ProviderError()), Recorder(delay=1), backup_timeout=0.01
    )
    with pytest.raises(ProviderError, match="timeout"):
        generate(provider)


def test_outer_cancellation_does_not_start_another_request():
    primary, backup = Recorder(delay=1), Recorder()
    provider = FailoverProvider(primary, backup)

    async def run():
        async with asyncio.timeout(0.01):
            await provider.generate("system", {}, {})

    with pytest.raises(TimeoutError):
        asyncio.run(run())
    assert len(primary.calls) == 1 and not backup.calls


def test_cooldown_reuses_backup_then_recovers_primary():
    primary, backup = Recorder(ProviderError()), Recorder(model="backup")
    provider = FailoverProvider(primary, backup)
    assert generate(provider).model == "backup"
    primary.output = {"recovered": True}
    assert generate(provider).model == "backup"
    assert len(primary.calls) == 1
    provider.primary_retry_at = 0  # The cooldown elapsed.
    assert generate(provider).data == {"recovered": True}
    assert len(primary.calls) == len(backup.calls) == 2


def test_backup_config_does_not_inherit_primary_credentials(monkeypatch):
    for key in ("AI_BACKUP_API_KEY", "AI_BACKUP_BASE_URL", "AI_BACKUP_MODEL"):
        monkeypatch.delenv(key, raising=False)
    primary = AISettings(api_key="primary-private", model="primary")
    provider = create_provider(primary)
    assert not provider.backup.configured
    assert provider.backup.settings.api_key == ""
    monkeypatch.setenv("AI_BACKUP_MODEL", "backup")
    monkeypatch.setenv("AI_BACKUP_API_KEY", "backup-private")
    assert not create_provider(primary).backup.configured
    monkeypatch.setenv("AI_BACKUP_BASE_URL", "https://backup.test/v1")
    monkeypatch.setenv("AI_BACKUP_API_STYLE", "chat_completions")
    provider = create_provider(primary)
    assert provider.backup.configured
    assert provider.backup.settings.api_style == "chat_completions"


def test_ambiguous_mode_routing_uses_backup():
    primary = Recorder(ProviderError("connection_failed"))
    backup = Recorder({"game_mode": "knows_me"}, model="backup")
    mode = asyncio.run(
        GameModeRouter().route("情侣默契测试", FailoverProvider(primary, backup))
    )
    assert mode == "knows_me"
    assert len(primary.calls) == len(backup.calls) == 1


def test_default_designer_and_analyst_share_failover(tmp_path, monkeypatch):
    import app.main as main

    engine = make_engine(f"sqlite:///{tmp_path / 'wiring.db'}")
    factory = sessionmaker(engine, expire_on_commit=False)
    provider = FailoverProvider(Recorder(), Recorder())
    monkeypatch.setattr(main, "create_provider", lambda settings: provider)
    monkeypatch.setattr(main, "ResultAnalyst", ResultAnalyst)
    app = create_app(engine, factory)
    assert app.state.designer.provider is provider
    assert app.state.analysis_jobs.analyst.provider is provider
    engine.dispose()


@pytest.mark.parametrize("mode", ["most_likely", "knows_me", "role_test"])
def test_full_game_with_both_ai_stages_using_backup(tmp_path, mode):
    engine = make_engine(f"sqlite:///{tmp_path / (mode + '.db')}")
    factory = sessionmaker(engine, expire_on_commit=False)
    primary_designer = Recorder(ProviderError("connection_failed"))
    backup_designer = FakeProvider()
    primary_analyst = Recorder(ProviderError("rate_limited"))
    backup_analyst = ModeAnalystProvider()
    designer = GameDesigner(
        FailoverProvider(primary_designer, backup_designer), DraftStore(factory)
    )
    analyst = ResultAnalyst(FailoverProvider(primary_analyst, backup_analyst))
    with TestClient(
        create_app(engine, factory, designer=designer, analyst=analyst)
    ) as client:
        rid, players = create_mode(
            (client, factory, backup_designer, backup_analyst), mode
        )
        questions = start(client, rid, players)
        if mode == "knows_me":
            finish_knows(client, rid, players, questions)
        else:
            for player in players:
                for question in questions:
                    if mode == "role_test":
                        response = choose(client, rid, player, question, "A")
                    else:
                        response = client.post(
                            f"/api/rooms/{rid}/answers",
                            headers=auth(player),
                            json={
                                "question_id": question["id"],
                                "target_participant_id": players[0]["room"]["me"]["id"],
                            },
                        )
                    assert response.status_code == 200, response.text
        result = await_result(client, rid, players[0])
        assert result["analysis"]["status"] == "completed", result
        for _ in range(3):
            client.get(f"/api/rooms/{rid}/result", headers=auth(players[0]))
            public = client.get(f"/api/rooms/{rid}/share").json()
            assert '"selected_option_id"' not in json.dumps(public)
            assert '"voter_participant_id"' not in json.dumps(public)
        assert len(primary_designer.calls) == len(backup_designer.calls) == 1
        assert len(primary_analyst.calls) == len(backup_analyst.calls) == 1
        with factory() as db:
            for model in (Game, Room, GameDraft, RoomCharge, ResultAnalysis):
                assert db.scalar(select(func.count()).select_from(model)) == 1
            assert db.scalar(select(Game)).ai_model == backup_designer.model
            job = db.scalar(select(ResultAnalysis))
            assert job.model == backup_analyst.model and job.attempt_count == 1
    engine.dispose()
