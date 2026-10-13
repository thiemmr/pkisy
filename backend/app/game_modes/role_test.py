from fastapi import HTTPException

from .base import GameModeHandler, answer_values, validate_option
from .facts import EvidenceBuilder, RoleTestFacts, game_metadata


class RoleTestHandler(GameModeHandler):
    mode = "role_test"
    gameplay = "每个人按自己的直觉回答情境选择题。全部完成后，揭晓你们在这个主题里的角色和团队组合。"
    analysis_version = "role_test_result_analyst_v1"
    facts_model = RoleTestFacts

    @property
    def analyst_prompt(self):
        from ..ai.prompts.result_analyst.role_test_v1 import SYSTEM_PROMPT

        return SYSTEM_PROMPT

    def validate_game(self, game):
        from ..ai.schemas import RoleTestGenerationResult

        return RoleTestGenerationResult.model_validate(game)

    def validate_answer(self, context, answer):
        q, values = answer_values(context, answer, {"single_choice", "scenario_choice"})
        if values["answer_type"] != q.type or values["subject_participant_id"] not in {
            None,
            values["participant_id"],
        }:
            raise HTTPException(422, "答案类型或所属人与题目不符")
        validate_option(q, values)
        values["subject_participant_id"] = values["participant_id"]
        return values

    def calculate_result(self, context):
        definitions = context.game.config["dimensions"]
        dims = [d["id"] for d in definitions]
        ranges = {d: {"min": 0, "max": 0} for d in dims}
        options = {}
        for q in context.questions:
            for option in q.options:
                options[q.id, option["id"]] = option["config"]["scores"]
            for d in dims:
                values = [o["config"]["scores"].get(d, 0) for o in q.options]
                ranges[d]["min"] += min(values)
                ranges[d]["max"] += max(values)
        people = []
        for p in context.participants:
            raw = {d: 0 for d in dims}
            for a in context.answers:
                if a.participant_id == p.id:
                    for d, score in options[
                        a.question_id, a.selected_option_id
                    ].items():
                        raw[d] += score
            normalized = {
                d: round(
                    100
                    * (raw[d] - ranges[d]["min"])
                    / (ranges[d]["max"] - ranges[d]["min"]),
                    2,
                )
                for d in dims
            }
            maximum, minimum = max(normalized.values()), min(normalized.values())
            people.append(
                {
                    "participant_id": p.id,
                    "nickname": p.nickname,
                    "raw_dimensions": raw,
                    "dimensions": normalized,
                    "top_dimensions": [d for d in dims if normalized[d] == maximum],
                    "lowest_dimensions": [d for d in dims if normalized[d] == minimum],
                    "relative_ranks": {},
                }
            )
        for p in people:
            p["relative_ranks"] = {
                d: 1
                + sum(other["dimensions"][d] > p["dimensions"][d] for other in people)
                for d in dims
            }
        averages = {
            d: round(sum(p["dimensions"][d] for p in people) / len(people), 2)
            for d in dims
        }
        group = {
            "averages": averages,
            "highest_group_dimensions": [
                d for d in dims if averages[d] == max(averages.values())
            ],
            "lowest_group_dimensions": [
                d for d in dims if averages[d] == min(averages.values())
            ],
            "similar_profiles": all(
                p["dimensions"] == people[0]["dimensions"] for p in people
            ),
        }
        return {
            "participants": people,
            "dimension_definitions": definitions,
            "dimension_ranges": ranges,
            "group_patterns": group,
            "participant_count": len(people),
            "question_count": len(context.questions),
        }

    def build_result_facts(self, context, statistics):
        evidence = EvidenceBuilder()
        names = {d["id"]: d["name"] for d in statistics["dimension_definitions"]}
        for p in statistics["participants"]:
            for d, score in p["dimensions"].items():
                evidence.add(
                    "profile",
                    f"{p['nickname']}的{names[d]}为{score}/100，原始分{p['raw_dimensions'][d]}，组内排名{p['relative_ranks'][d]}（同分并列）。",
                    p["participant_id"],
                )
        g = statistics["group_patterns"]
        evidence.add(
            "group_pattern",
            f"本组平均最突出的维度：{'、'.join(names[d] for d in g['highest_group_dimensions'])}；相对较低：{'、'.join(names[d] for d in g['lowest_group_dimensions'])}。",
        )
        if g["similar_profiles"]:
            evidence.add(
                "group_pattern", "本组所有人的维度分数完全相同，不能虚构差异。"
            )
        return RoleTestFacts(
            room_id=context.room.id,
            facts_version="role-test-facts-v1",
            game_mode=self.mode,
            game=game_metadata(context.game),
            evidence=evidence.items,
            **{
                k: statistics[k]
                for k in (
                    "participants",
                    "participant_count",
                    "question_count",
                    "dimension_definitions",
                    "dimension_ranges",
                    "group_patterns",
                )
            },
        )
