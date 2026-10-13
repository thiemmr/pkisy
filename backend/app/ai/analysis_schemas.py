"""Structured analysis with evidence references; numeric highlights are rendered by code."""

import re
from typing import Annotated, Literal

from pydantic import Field, PrivateAttr
from ..game_limits import MAX_PLAYERS

from .analysis_grounding import ClaimMismatch, StatisticalClaims
from .schemas import StrictModel, safe_content

Text = Annotated[str, Field(min_length=1, max_length=320)]
Refs = Annotated[list[str], Field(min_length=1, max_length=12)]


class GroupSummary(StrictModel):
    headline: Annotated[str, Field(min_length=1, max_length=100)]
    description: Text
    evidence_ids: Refs


class ParticipantAnalysis(StrictModel):
    participant_id: str
    role_name: Annotated[str, Field(min_length=1, max_length=24)]
    role_tagline: Annotated[str, Field(min_length=1, max_length=100)]
    summary: Text
    highlights: list[str] = Field(min_length=1, max_length=4)
    fun_fact: Text | None
    fun_fact_evidence_ids: list[str] = Field(max_length=12)


class InterestingFinding(StrictModel):
    type: Literal[
        "consensus", "disagreement", "self_perception", "surprise", "group_pattern"
    ]
    title: Annotated[str, Field(min_length=1, max_length=80)]
    description: Text
    evidence_ids: Refs


class AIResultAnalysis(StrictModel):
    group_summary: GroupSummary
    participant_results: list[ParticipantAnalysis] = Field(
        min_length=2, max_length=MAX_PLAYERS
    )
    interesting_findings: list[InterestingFinding] = Field(min_length=2, max_length=6)
    share_text: Annotated[str, Field(min_length=1, max_length=240)]
    share_evidence_ids: Refs

    _corrections: list[dict] = PrivateAttr(default_factory=list)

    @property
    def corrections(self):
        return list(self._corrections)

    def validate_facts(self, facts):
        people = {p.participant_id for p in facts.participants}
        ids = [p.participant_id for p in self.participant_results]
        if len(ids) != len(people) or set(ids) != people:
            raise ValueError("必须恰好覆盖所有真实参与者，不能增加、遗漏或重复玩家")
        catalogue = {f.id: f for f in facts.evidence}

        def refs(values, public=True, pid=None):
            if len(set(values)) != len(values) or any(
                v not in catalogue for v in values
            ):
                raise ValueError("事实编号无效或重复")
            found = [catalogue[v] for v in values]
            if public and any(f.private for f in found):
                raise ValueError("公开内容不能引用个人自投事实")
            if pid and any(f.participant_id != pid for f in found):
                raise ValueError("个人内容必须引用本人的事实")
            return found

        def prose(value, public=True):
            if value is None:
                return
            safe_content(value)
            if public and re.search(
                r"自投|自选|自我认知|选择了自己|没有自知|人格|心理诊断|其他人.*不喜欢",
                value,
            ):
                raise ClaimMismatch("private_fact_in_public_prose")
            if public and any(
                re.search(
                    re.escape(p.nickname)
                    + r"(?:在第.{1,4}题|在这道题|这题|本人)?(?:把票)?(?:投给|投了|选择了|选了)",
                    value,
                )
                for p in facts.participants
            ):
                raise ClaimMismatch("individual_vote_in_public_prose")

        # Identity, evidence ownership, private references and safety are hard boundaries.
        # Check them before filtering any prose so invalid references cannot be
        # silently repaired, nor sensitive material made public.
        refs(self.group_summary.evidence_ids)
        refs(self.share_evidence_ids)
        for v in (
            self.group_summary.headline,
            self.group_summary.description,
            self.share_text,
        ):
            safe_content(v)
        for p in self.participant_results:
            refs(p.highlights, pid=p.participant_id)
            for v in (p.role_name, p.role_tagline, p.summary):
                safe_content(v)
            if bool(p.fun_fact) != bool(p.fun_fact_evidence_ids):
                raise ValueError("趣事与事实引用必须同时提供")
            if p.fun_fact:
                refs(p.fun_fact_evidence_ids, False, p.participant_id)
                safe_content(p.fun_fact)
        for f in self.interesting_findings:
            found = refs(f.evidence_ids, f.type != "self_perception")
            if f.type in ("consensus", "disagreement", "self_perception") and not any(
                x.kind == f.type for x in found
            ):
                raise ValueError("发现类型必须匹配引用事实")
            for v in (f.title, f.description):
                safe_content(v)

        claims = StatisticalClaims(facts)
        self._corrections.clear()

        def clean(text, values, path, fallback, pid=None, public=True):
            return claims.clean(
                text,
                values,
                pid,
                public,
                fallback,
                path,
                self._corrections,
                prose_check=prose,
            )

        g = self.group_summary
        g.headline = clean(
            g.headline,
            g.evidence_ids,
            "group_summary.headline",
            "朋友的默契，藏在这一局里",
        )
        g.description = clean(
            g.description,
            g.evidence_ids,
            "group_summary.description",
            "这一局已结算，共识与分歧见下方真实统计。",
        )
        self.share_text = clean(
            self.share_text,
            self.share_evidence_ids,
            "share_text",
            "测了一局朋友眼中的我们，结果已经揭晓。",
        )
        for i, p in enumerate(self.participant_results):
            person = next(
                x for x in facts.participants if x.participant_id == p.participant_id
            )
            prefix = f"participant_results.{i}"
            p.role_name = clean(
                p.role_name,
                p.highlights,
                prefix + ".role_name",
                "本局印象",
                p.participant_id,
            )
            p.role_tagline = clean(
                p.role_tagline,
                p.highlights,
                prefix + ".role_tagline",
                "你的本局亮点，藏在这些场景里。",
                p.participant_id,
            )
            p.summary = clean(
                p.summary,
                p.highlights,
                prefix + ".summary",
                f"本局共收到 {person.total_votes_received} 票，具体亮点见下方统计。",
                p.participant_id,
            )
            if p.fun_fact:
                p.fun_fact = clean(
                    p.fun_fact,
                    p.fun_fact_evidence_ids,
                    prefix + ".fun_fact",
                    None,
                    p.participant_id,
                    False,
                )
                if p.fun_fact is None:
                    p.fun_fact_evidence_ids = []
        for i, f in enumerate(self.interesting_findings):
            prefix = f"interesting_findings.{i}"
            public = f.type != "self_perception"
            f.title = clean(
                f.title,
                f.evidence_ids,
                prefix + ".title",
                "这一局的投票发现",
                public=public,
            )
            f.description = clean(
                f.description,
                f.evidence_ids,
                prefix + ".description",
                "具体投票结果见本局的真实统计。",
                public=public,
            )
        return self
