from app.ai.provider import ProviderError
from app.models import ResultAnalysis
from sqlalchemy import select
from test_analysis import finish_game, wait_analysis
from test_analysis import setup as analysis_setup

setup = analysis_setup


def test_participant_can_retry_failed_analysis_more_than_three_times(setup):
    client, factory, provider, _ = setup
    provider.error = ProviderError("connection_failed")
    rid, host_auth, players, *_ = finish_game(client)
    wait_analysis(client, rid, host_auth, "failed")
    participant_auth = {"Authorization": "Bearer " + players[1]["session_token"]}
    for _ in range(4):
        response = client.post(
            f"/api/rooms/{rid}/analysis/retry", headers=participant_auth
        )
        assert response.status_code == 202
        assert response.json() == {"status": "pending"}
        result = wait_analysis(client, rid, participant_auth, "failed")
        assert not {
            "can_retry",
            "retries_used",
            "retries_remaining",
            "retry_limit",
        }.intersection(result["analysis"])
    assert len(provider.calls) == 5
    with factory() as db:
        assert (
            db.scalar(
                select(ResultAnalysis).where(ResultAnalysis.room_id == rid)
            ).attempt_count
            == 5
        )
    assert (
        client.post(
            f"/api/rooms/{rid}/analysis/retry", headers={"Cookie": ""}
        ).status_code
        == 401
    )
