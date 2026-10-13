from fastapi import HTTPException

from ..answer_privacy import without_answer_details
from ..modes import MostLikely
from ..result_aggregator import ResultAggregator, ResultFacts
from .base import GameModeHandler, answer_values


class MostLikelyHandler(GameModeHandler):
    mode = "most_likely"
    public_questions = True  # Preserve legacy room snapshots, which contain no votes.
    gameplay = (
        "每道题从在场朋友中选一个人，也可以选自己。全部答完后，一起揭晓投票结果。"
    )
    analysis_version = "most_likely_anonymous_v2"
    facts_model = ResultFacts

    @property
    def analysis_schema(self):
        from ..ai.anonymous_analysis import AnonymousResultAnalysis

        return AnonymousResultAnalysis

    @property
    def analyst_prompt(self):
        from ..ai.prompts.result_analyst.most_likely_v2 import SYSTEM_PROMPT

        return SYSTEM_PROMPT

    def questions(self, language="zh-CN"):
        return MostLikely().questions(language)

    def validate_game(self, game):
        from ..ai.schemas import MostLikelyGenerationResult

        return MostLikelyGenerationResult.model_validate(game)

    def validate_answer(self, context, answer):
        _, values = answer_values(context, answer, {"player_vote"})
        if values["target_participant_id"] not in {p.id for p in context.participants}:
            raise HTTPException(422, "请选择本房间的参与者")
        if (
            values["selected_option_id"] is not None
            or values["subject_participant_id"] is not None
        ):
            raise HTTPException(422, "投票题不接受选项或真实答案所属人")
        return values

    def calculate_result(self, context):
        return MostLikely().calculate(
            context.participants, context.questions, context.answers
        )

    def build_result_facts(self, context, statistics):
        return ResultAggregator.aggregate(
            context.room.id, context.game, statistics, context.answers
        )

    def analysis_facts(self, facts):
        # Keep persisted self/other statistics internal; none reach the model.
        return facts.model_copy(
            update={"evidence": [e for e in facts.evidence if not e.private]}
        )

    def analysis_payload(self, facts):
        return without_answer_details(facts.model_dump())

    def public_result(self, data):
        data = without_answer_details(data)
        data["questions"] = []
        data["highest_consensus_ties"] = data["highest_consensus_ties"][:1]
        data["biggest_disagreement_ties"] = data["biggest_disagreement_ties"][:1]
        return data
