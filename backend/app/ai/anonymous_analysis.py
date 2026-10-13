"""Anonymous voting never produces private fun facts or attributed choices."""

import re
from typing import Literal

from pydantic import Field
from ..game_limits import MAX_PLAYERS

from .analysis_schemas import AIResultAnalysis, InterestingFinding, ParticipantAnalysis


class AnonymousParticipantAnalysis(ParticipantAnalysis):
    fun_fact: None
    fun_fact_evidence_ids: list[str] = Field(max_length=0)


class AnonymousFinding(InterestingFinding):
    type: Literal["consensus", "disagreement", "surprise", "group_pattern"]


class AnonymousResultAnalysis(AIResultAnalysis):
    participant_results: list[AnonymousParticipantAnalysis] = Field(
        min_length=2, max_length=MAX_PLAYERS
    )
    interesting_findings: list[AnonymousFinding] = Field(min_length=2, max_length=6)

    def validate_facts(self, facts):
        result = super().validate_facts(facts)
        # A compatible provider can ignore schema/prompts. Check qualitative
        # attribution too, in each supported language, before persistence.
        people = [re.escape(p.nickname) for p in facts.participants]
        individual = re.compile(
            r"(?:" + "|".join(people) + r").{0,28}"
            r"(?:投给|投了|选了|选择了|voted\s+for|chose|picked|を選|に投票|선택했|투표했)",
            re.IGNORECASE,
        )
        private = re.compile(
            r"自投|自选|(?:选|选择|投).{0,4}自己|自我认知|self[- ]vote|"
            r"(?:voted|chose|picked).{0,20}(?:himself|herself|themselves|yourself)|"
            r"did(?:n't| not).{0,12}(?:vote|choose).{0,12}(?:himself|herself|themselves)|"
            r"自分.{0,12}(?:選|投票)|自分に投票|자신.{0,12}(?:선택|투표)|자기.{0,12}(?:선택|투표)",
            re.IGNORECASE,
        )

        def clean(value, field, fallback):
            kept = []
            for sentence in re.split(r"(?<=[。！？!?；;])|(?<=\.)(?!\d)\s*|\n+", value):
                if individual.search(sentence) or private.search(sentence):
                    self._corrections.append(
                        {"field": field, "reason": "anonymous_answer_attribution"}
                    )
                else:
                    kept.append(sentence)
            return "".join(kept).strip() or fallback

        for key in ("headline", "description"):
            setattr(
                self.group_summary,
                key,
                clean(
                    getattr(self.group_summary, key),
                    "group_summary." + key,
                    "这一局的聚合结果已揭晓。",
                ),
            )
        self.share_text = clean(
            self.share_text, "share_text", "这一局的聚合结果已揭晓。"
        )
        for i, p in enumerate(self.participant_results):
            for key in ("role_name", "role_tagline", "summary"):
                setattr(
                    p,
                    key,
                    clean(
                        getattr(p, key),
                        f"participant_results.{i}.{key}",
                        "本局印象" if key == "role_name" else "本局亮点见下方统计。",
                    ),
                )
        for i, f in enumerate(self.interesting_findings):
            for key in ("title", "description"):
                setattr(
                    f,
                    key,
                    clean(
                        getattr(f, key),
                        f"interesting_findings.{i}.{key}",
                        "本局聚合发现",
                    ),
                )
        return result
