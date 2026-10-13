from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from app.ai.designer import GameDesigner
from app.ai.drafts import DraftStore
from app.ai.provider import ProviderError
from app.main import create_app
from fastapi.testclient import TestClient
from test_designer import FakeProvider, draft_for, save, valid_game
from test_designer import setup as designer_setup

setup = designer_setup


def regenerate(client, draft, **extra):
    return client.post(
        "/api/ai/games/generate",
        json={
            "request_id": str(uuid4()),
            "user_prompt": "朋友聚会，测测谁最可能突然创业",
            "previous_draft_id": draft["draft_id"],
            "previous_draft_token": draft["draft_token"],
            **extra,
        },
    )


def retrieve(client, draft):
    response = client.get(
        f"/api/ai/games/drafts/{draft['draft_id']}",
        headers={"Authorization": "Bearer " + draft["draft_token"]},
    )
    assert response.status_code == 200
    return response.json()


def test_three_regenerations_share_a_budget_across_versions_and_old_drafts(setup):
    client, _, provider, _ = setup
    provider.outputs = [valid_game(suffix=f"版本{i}") for i in range(4)]
    root = draft_for(client)
    assert root["regenerations_remaining"] == root["regeneration_limit"] == 3
    draft = root
    for used in range(1, 4):
        response = regenerate(client, draft)
        assert response.status_code == 200, response.text
        draft = response.json()
        assert draft["regenerations_used"] == used
        assert draft["regenerations_remaining"] == 3 - used
        assert "questions" not in draft
        assert retrieve(client, root)["regenerations_remaining"] == 3 - used
    for previous in (root, draft):
        response = regenerate(client, previous, user_prompt="按新要求测测谁最可能旅行")
        assert response.status_code == 409
        assert response.headers["x-error-code"] == "regeneration_limit"
    assert len(provider.calls) == 4
    assert save(client, draft).status_code == 201


def test_failures_consume_budget_but_invalid_credentials_and_replayed_requests_do_not(
    setup,
):
    client, _, provider, _ = setup
    root = draft_for(client)
    provider.outputs = [ProviderError("connection_failed")]
    assert regenerate(client, root, previous_draft_token="x" * 64).status_code == 422
    assert retrieve(client, root)["regenerations_used"] == 0
    request_id = str(uuid4())
    assert regenerate(client, root, request_id=request_id).status_code == 502
    assert regenerate(client, root, request_id=request_id).status_code == 409
    assert retrieve(client, root)["regenerations_used"] == 1
    for _ in range(2):
        assert regenerate(client, root).status_code == 502
    assert regenerate(client, root).status_code == 409
    assert retrieve(client, root)["regenerations_remaining"] == 0
    assert len(provider.calls) == 4


def test_concurrent_requests_cannot_exceed_three_and_budget_survives_restart(setup):
    client, factory, provider, _ = setup
    root = draft_for(client)
    provider.outputs = [valid_game(suffix=f"新版本{i}") for i in range(5)]
    provider.delay = 0.1
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(lambda _: regenerate(client, root), range(4)))
    assert sorted(r.status_code for r in responses) == [200, 200, 200, 409]
    assert len(provider.calls) == 4
    other_provider = FakeProvider([valid_game(suffix="不应调用")])
    other = GameDesigner(other_provider, DraftStore(factory))
    with TestClient(
        create_app(factory.kw["bind"], factory, designer=other)
    ) as restarted:
        assert retrieve(restarted, root)["regenerations_remaining"] == 0
        assert regenerate(restarted, root).status_code == 409
        assert not other_provider.calls


def test_duplicate_regeneration_requests_consume_only_one_slot(setup):
    client, _, provider, _ = setup
    root = draft_for(client)
    provider.outputs = [valid_game(suffix="新版本")]
    provider.delay = 0.1
    request_id = str(uuid4())
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(
            pool.map(
                lambda _: regenerate(client, root, request_id=request_id), range(4)
            )
        )
    assert all(r.status_code == 200 for r in responses)
    assert len({r.json()["draft_id"] for r in responses}) == 1
    assert retrieve(client, root)["regenerations_used"] == 1
    assert len(provider.calls) == 2
