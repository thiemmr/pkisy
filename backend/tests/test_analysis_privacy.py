import json

import pytest
from test_analysis import finish_game, wait_analysis
from test_analysis import setup as _setup_fixture

setup = _setup_fixture


@pytest.mark.parametrize(
    "field",
    [
        "group_summary.description",
        "share_text",
        "participant_results.0.summary",
        "interesting_findings.0.description",
    ],
)
@pytest.mark.parametrize(
    "sentence", ["小王投给了小李。", "小王选择了自己。", "这是小王的自投。"]
)
def test_private_prose_is_removed_before_storage_and_public_projection(
    setup, field, sentence
):
    client, _factory, provider, _ = setup
    good = "本局还有更多亮点。"

    def mutate(data, facts):
        target = data
        path = field.split(".")
        for key in path[:-1]:
            target = target[int(key)] if isinstance(target, list) else target[key]
        target[path[-1]] = sentence + good

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client)
    result = wait_analysis(client, rid, auth, "completed")
    target = result["analysis"]["data"]
    for key in field.split("."):
        target = target[int(key)] if isinstance(target, list) else target[key]
    assert target == good
    public = client.get(f"/api/rooms/{rid}/share").json()
    assert sentence not in json.dumps(public, ensure_ascii=False)
    assert len(public["analysis"]["data"]["participant_results"]) == 3
    assert len(provider.calls) == 1
