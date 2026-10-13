"""New modes use evidence-rendered numbers and qualitative entertainment copy."""

import re
from typing import Literal

from pydantic import Field
from ..game_limits import MAX_PLAYERS

from .analysis_schemas import AIResultAnalysis, InterestingFinding, ParticipantAnalysis
from .schemas import safe_content


class ModeParticipantAnalysis(ParticipantAnalysis):
    fun_fact: None
    fun_fact_evidence_ids: list[str] = Field(max_length=0)


class ModeFinding(InterestingFinding):
    type: Literal["surprise", "group_pattern"]


class ModeResultAnalysis(AIResultAnalysis):
    participant_results: list[ModeParticipantAnalysis] = Field(
        min_length=2, max_length=MAX_PLAYERS
    )
    interesting_findings: list[ModeFinding] = Field(min_length=2, max_length=6)

    def validate_facts(self, facts):
        people = {p.participant_id for p in facts.participants}
        ids = [p.participant_id for p in self.participant_results]
        if len(ids) != len(people) or set(ids) != people:
            raise ValueError("必须恰好覆盖所有真实参与者")
        catalogue = {f.id: f for f in facts.evidence}

        def refs(values, pid=None):
            if len(values) != len(set(values)) or any(
                v not in catalogue for v in values
            ):
                raise ValueError("事实编号无效或重复")
            if any(
                catalogue[v].private or (pid and catalogue[v].participant_id != pid)
                for v in values
            ):
                raise ValueError("公开内容只可引用公开事实，个人卡只可引用本人事实")

        refs(self.group_summary.evidence_ids)
        refs(self.share_evidence_ids)
        for p in self.participant_results:
            refs(p.highlights, p.participant_id)
            if p.fun_fact is not None or p.fun_fact_evidence_ids:
                raise ValueError("新模式不将个人具体选择加入AI解说")
        for finding in self.interesting_findings:
            if finding.type not in {"surprise", "group_pattern"}:
                raise ValueError("发现类型与本局模式不符")
            refs(finding.evidence_ids)
        self._corrections.clear()

        def clean(value, path, fallback):
            safe_content(value)
            if re.search(
                r"应该分手|适合结婚|不适合结婚|感情有问题|心理诊断|人格诊断|不爱你|不在乎你",
                value,
            ):
                raise ValueError("娱乐解说不能作关系或心理判断")
            kept = []
            for sentence in re.findall(r"[^。！？!?]+[。！？!?]?", value):
                # Plain idioms such as 一拍即合 survive. Precise statistics are
                # rendered from backend evidence rather than free-form text.
                if re.search(
                    r"(?:[0-9０-９]+(?:[./％%][0-9０-９]*)?|[零一二两三四五六七八九十百]+)\s*(?:题|分|票|%|％|百分|名|排名|/)|百分之[零一二两三四五六七八九十百]+|(?:分数|正确率|得分|排名)[为是：:]?\s*[0-9]+",
                    sentence,
                ):
                    self._corrections.append(
                        {"field": path, "reason": "statistics_rendered_by_backend"}
                    )
                    continue
                kept.append(sentence)
            return "".join(kept).strip() or fallback

        for key in ("headline", "description"):
            setattr(
                self.group_summary,
                key,
                clean(
                    getattr(self.group_summary, key),
                    "group_summary." + key,
                    "这一局的故事，见下方真实统计。",
                ),
            )
        self.share_text = clean(
            self.share_text, "share_text", "我们的主题游戏结果揭晓了，一起来看看。"
        )
        for i, p in enumerate(self.participant_results):
            for key in ("role_name", "role_tagline", "summary"):
                setattr(
                    p,
                    key,
                    clean(
                        getattr(p, key),
                        f"participant_results.{i}.{key}",
                        "本局主题玩家"
                        if key == "role_name"
                        else "本局的选择，组成了你的主题故事。",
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
                        "本局的有趣发现",
                    ),
                )
        return self
