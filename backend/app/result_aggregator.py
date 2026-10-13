"""Deterministic facts for the analyst. No raw voter-to-target records leave this module."""

from collections import Counter
from typing import Literal

from pydantic import BaseModel, ConfigDict


class FactModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class QuestionFact(FactModel):
    question_id: str
    question: str
    votes: int
    total_voters: int
    ratio: float


class SelfOtherDifference(FactModel):
    question_id: str
    question: str
    self_selected: bool
    votes_from_others: int
    other_voters: int
    kind: Literal["self_only", "others_recognize"]


class ParticipantFacts(FactModel):
    participant_id: str
    nickname: str
    total_votes_received: int
    self_votes: int
    votes_from_others: int
    top_questions: list[QuestionFact]
    self_other_differences: list[SelfOtherDifference]


class EvidenceFact(FactModel):
    id: str
    kind: str
    participant_id: str | None
    private: bool
    text: str
    question_id: str | None = None


class ResultFacts(FactModel):
    room_id: str
    facts_version: str = "result-facts-v1"
    game: dict
    participant_count: int
    question_count: int
    participants: list[ParticipantFacts]
    question_results: list[dict]
    highest_consensus: dict
    highest_disagreement: dict
    unanimous_questions: list[str]
    concentrated_questions: list[str]
    evidence: list[EvidenceFact]


class ResultAggregator:
    @staticmethod
    def aggregate(room_id, game, statistics, answers):
        # Existing mode engine remains responsible for all vote distributions.
        # Only self/other dimensions are derived from the persisted answers here.
        n = statistics["participant_count"]
        self_counts = Counter(
            a.voter_participant_id
            for a in answers
            if a.voter_participant_id == a.target_participant_id
        )
        self_by_question = {
            (a.voter_participant_id, a.question_id): a.target_participant_id
            == a.voter_participant_id
            for a in answers
        }
        participants = []
        evidence = []

        def fact(kind, text, pid=None, private=False, question_id=None):
            evidence.append(
                EvidenceFact(
                    id=f"f{len(evidence) + 1}",
                    kind=kind,
                    text=text,
                    participant_id=pid,
                    private=private,
                    question_id=question_id,
                )
            )

        for p in statistics["participants"]:
            pid, name = p["participant_id"], p["nickname"]
            top, differences = [], []
            ranked = sorted(
                statistics["questions"],
                key=lambda q: (
                    -next(
                        c["votes"] for c in q["counts"] if c["participant_id"] == pid
                    ),
                    q["order"],
                ),
            )
            fact("participant", f"{name}本局共获得 {p['total_votes']} 票。", pid)
            for q in ranked:
                votes = next(
                    c["votes"] for c in q["counts"] if c["participant_id"] == pid
                )
                if votes > 0 and len(top) < 3:
                    top.append(
                        QuestionFact(
                            question_id=q["question_id"],
                            question=q["content"],
                            votes=votes,
                            total_voters=n,
                            ratio=round(votes / n, 8),
                        )
                    )
                    fact(
                        "participant",
                        f"{votes}/{n} 人在“{q['content']}”中选择了{name}。",
                        pid,
                        question_id=q["question_id"],
                    )
                self_selected = self_by_question.get((pid, q["question_id"]), False)
                others = votes - int(self_selected)
                kind = (
                    "self_only"
                    if self_selected and others == 0
                    else "others_recognize"
                    if not self_selected and others / (n - 1) >= 2 / 3
                    else None
                )
                if kind:
                    differences.append(
                        SelfOtherDifference(
                            question_id=q["question_id"],
                            question=q["content"],
                            self_selected=self_selected,
                            votes_from_others=others,
                            other_voters=n - 1,
                            kind=kind,
                        )
                    )
                    fact(
                        "self_perception",
                        f"在“{q['content']}”中，{name}{'选择了自己' if self_selected else '没有选择自己'}，其他 {n - 1} 人中有 {others} 人选择了{name}。",
                        pid,
                        True,
                        question_id=q["question_id"],
                    )
            participants.append(
                ParticipantFacts(
                    participant_id=pid,
                    nickname=name,
                    total_votes_received=p["total_votes"],
                    self_votes=self_counts[pid],
                    votes_from_others=p["total_votes"] - self_counts[pid],
                    top_questions=top,
                    self_other_differences=differences,
                )
            )

        def distribution(q):
            return {
                "question_id": q["question_id"],
                "question": q["content"],
                "distribution": q["counts"],
                "winner_ids": q["winner_ids"],
                "winner_names": q["winner_names"],
                "votes": q["max_votes"],
                "total_voters": q["total_votes"],
                "entropy": q["entropy"],
            }

        c, d = statistics["highest_consensus"], statistics["biggest_disagreement"]
        fact(
            "consensus",
            f"最高共识题“{c['content']}”：{'、'.join(c['winner_names'])}各获得 {c['max_votes']}/{n} 票{'（并列）' if len(c['winner_ids']) > 1 else ''}。",
            question_id=c["question_id"],
        )
        dist = "，".join(f"{x['nickname']} {x['votes']} 票" for x in d["counts"])
        fact(
            "disagreement",
            f"最大分歧题“{d['content']}”：{dist}；分布熵 {d['entropy']}。",
            question_id=d["question_id"],
        )
        max_total = max(p["total_votes"] for p in statistics["participants"])
        leaders = "、".join(
            p["nickname"]
            for p in statistics["participants"]
            if p["total_votes"] == max_total
        )
        fact("group_pattern", f"本局总票数最多的是{leaders}，各获得 {max_total} 票。")
        return ResultFacts(
            room_id=room_id,
            game={
                "title": game.title,
                "theme": game.theme,
                "relationship": game.relationship,
                "tone": game.tone or "friendly",
                "game_mode": game.game_mode,
                "language": game.language,
            },
            participant_count=n,
            question_count=statistics["question_count"],
            participants=participants,
            question_results=[distribution(q) for q in statistics["questions"]],
            highest_consensus=distribution(c),
            highest_disagreement=distribution(d),
            unanimous_questions=[
                q["question_id"] for q in statistics["questions"] if q["max_votes"] == n
            ],
            concentrated_questions=[
                q["question_id"]
                for q in statistics["questions"]
                if q["max_votes"] / n >= 0.75
            ],
            evidence=evidence,
        )
