import json

import pytest
from test_analysis import finish_game, wait_analysis
from test_analysis import setup as _setup_fixture

setup = _setup_fixture


def test_two_players_normal_expressions_do_not_need_numeric_evidence(setup):
    client, _, provider, _ = setup
    sentence = "每一题都很有趣。一票难分高下，同一题也能聊半天。"

    def mutate(data, facts):
        data["group_summary"]["description"] = sentence
        data["group_summary"]["evidence_ids"] = [
            next(e["id"] for e in facts["evidence"] if e["kind"] == "group_pattern")
        ]

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client, n=2)
    result = wait_analysis(client, rid, auth, "completed")
    assert result["analysis"]["data"]["group_summary"]["description"] == sentence
    assert len(provider.calls) == 1


@pytest.mark.parametrize(
    "statement,valid",
    [
        ("第一题中3/3人选择了小王。", True),
        ("第一题中三分之三的人选择了小王。", True),
        ("小王在第一题获得了三票。", True),
        ("第二题中3/3人选择了小王。", False),
        ("第一题中3/3人选择了小李。", False),
        ("小王在第二题获得了三票。", False),
        ("第一题中3/4人选择了小王。", False),
        ("小王在第二题被全票选中。", False),
        ("小王在第一题被全票选中。", True),
        ("每一题大家都一致选择小王。", False),
        ("小王在第二题是唯一赢家。", False),
        ("小王在第一题是唯一赢家。", True),
        ("第一题很有趣。", True),
        ("第九十九题很有趣。", False),
        ("本局共有三个人。", True),
        ("本局共有两个人。", False),
        ("本局共有八道题。", True),
        ("本局共有一道题。", False),
        ("其他两个人也完成了。", True),
        ("其他三个人也完成了。", False),
    ],
)
def test_statistics_are_checked_for_the_specific_target_and_question(
    setup, statement, valid
):
    client, _, provider, _ = setup

    def mutate(data, facts):
        data["group_summary"]["description"] = (
            statement + "这局也留下了有趣的聊天开场白。"
        )

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client)
    result = wait_analysis(client, rid, auth, "completed")
    expected = (statement if valid else "") + "这局也留下了有趣的聊天开场白。"
    assert result["analysis"]["data"]["group_summary"]["description"] == expected
    assert result["highest_consensus"]["max_votes"] == 3
    assert sum(p["total_votes"] for p in result["participants"]) == 24
    assert len(provider.calls) == 1


@pytest.mark.parametrize(
    "field",
    [
        "group_summary.headline",
        "group_summary.description",
        "share_text",
        "participant_results.0.role_name",
        "participant_results.0.role_tagline",
        "participant_results.0.fun_fact",
        "interesting_findings.0.title",
        "interesting_findings.0.description",
    ],
)
def test_bad_statistics_use_local_fallback_in_each_prose_field(setup, field):
    client, _, provider, _ = setup

    def mutate(data, facts):
        target = data
        path = field.split(".")
        for key in path[:-1]:
            target = target[int(key)] if isinstance(target, list) else target[key]
        target[path[-1]] = "小王获得99票。"

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client)
    result = wait_analysis(
        client, rid, auth, "failed" if field.endswith("fun_fact") else "completed"
    )
    analysis = result["analysis"]["data"]
    if field.endswith("fun_fact"):
        assert analysis is None
        assert result["analysis"]["error_code"] == "validation_failed"
        return
    assert "99票" not in json.dumps(analysis, ensure_ascii=False)
    assert len(analysis["participant_results"]) == 3


def test_filtered_diagnostics_do_not_log_generated_prose(setup, caplog):
    client, _, provider, _ = setup

    def mutate(data, facts):
        data["participant_results"][0]["summary"] = "你获得99票，PRIVATE_TEST_MARKER。"

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client)
    wait_analysis(client, rid, auth, "completed")
    assert '"filtered_statement_count": 1' in caplog.text
    assert "wrong_total_votes" in caplog.text
    assert "PRIVATE_TEST_MARKER" not in caplog.text


@pytest.mark.parametrize(
    "statement,valid",
    [
        ("每一题小王都获得一票。", True),
        ("小王本局获得八票。", True),
        ("小王是本局唯一赢家。", False),
        ("第一题中2/2人选择了小王。", False),
    ],
)
def test_two_player_self_vote_tie_preserves_correct_counts(setup, statement, valid):
    client, _, provider, _ = setup

    def mutate(data, facts):
        data["group_summary"]["description"] = (
            statement + "一票难分高下，每一题都很有趣。"
        )

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client, n=2, self_only=True)
    result = wait_analysis(client, rid, auth, "completed")
    assert result["analysis"]["data"]["group_summary"]["description"] == (
        (statement if valid else "") + "一票难分高下，每一题都很有趣。"
    )
    assert [p["total_votes"] for p in result["participants"]] == [8, 8]
    assert len(provider.calls) == 1


def test_another_players_total_cannot_validate_a_wrong_total(setup):
    client, _, provider, _ = setup

    def mutate(data, facts):
        other_total = facts["participants"][1]["total_votes_received"]
        assert facts["participants"][0]["total_votes_received"] != other_total
        data["participant_results"][0]["summary"] = (
            f"你本局获得{other_total}票。正确的亮点在下面。"
        )

    provider.mutation = mutate
    rid, auth, *_ = finish_game(client)
    result = wait_analysis(client, rid, auth, "completed")
    assert (
        result["analysis"]["data"]["participant_results"][0]["summary"]
        == "正确的亮点在下面。"
    )
