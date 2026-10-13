import math
import random
from collections import Counter

QUESTION_BANK = [
    "谁最可能突然辞职去旅行？",
    "谁最可能凌晨两点提出创业？",
    "谁最容易在旅行第一天花完预算？",
    "谁最可能忘记自己的生日？",
    "谁最适合当老板？",
    "谁最容易在群里潜水半年？",
    "谁最可能临时改变计划？",
    "谁最容易成为朋友圈红人？",
    "谁最可能把周末过成一场冒险？",
    "谁最可能在聚会上认识所有人？",
    "谁最容易为了一顿饭跨越半座城市？",
    "谁最可能偷偷练成一项新技能？",
    "谁最可能在迷路时发现宝藏小店？",
    "谁最可能成为大家的旅行策划师？",
    "谁最可能把普通的一天变成纪念日？",
    "谁最容易记住朋友随口说过的愿望？",
]

TRANSLATED_BANKS = {
    "en": [
        "Who is most likely to quit their job and go traveling?",
        "Who is most likely to pitch a startup idea at 2 a.m.?",
        "Who is most likely to spend the trip budget on day one?",
        "Who is most likely to forget their own birthday?",
        "Who is most likely to be the boss of the group?",
        "Who is most likely to disappear from the group chat for months?",
        "Who is most likely to change the plan at the last minute?",
        "Who is most likely to become everyone's favorite online creator?",
        "Who is most likely to turn an ordinary weekend into an adventure?",
        "Who is most likely to make friends with everyone at a party?",
    ],
    "ja": [
        "誰が一番、突然仕事を辞めて旅に出そう？",
        "誰が一番、深夜2時に起業を提案しそう？",
        "誰が一番、旅行初日に予算を使い切りそう？",
        "誰が一番、自分の誕生日を忘れそう？",
        "誰が一番、グループのリーダーに向いていそう？",
        "誰が一番、半年間グループチャットを見ているだけになりそう？",
        "誰が一番、直前に予定を変えそう？",
        "誰が一番、SNSで人気者になりそう？",
        "誰が一番、普通の週末を冒険に変えそう？",
        "誰が一番、パーティーで全員と仲良くなりそう？",
    ],
    "ko": [
        "누가 가장 갑자기 회사를 그만두고 여행을 떠날 것 같나요?",
        "누가 가장 새벽 2시에 창업하자고 말할 것 같나요?",
        "누가 가장 여행 첫날 예산을 다 써버릴 것 같나요?",
        "누가 가장 자기 생일을 잊어버릴 것 같나요?",
        "누가 가장 우리 모임의 리더에 어울리나요?",
        "누가 가장 단체 채팅방에서 몇 달 동안 잠수 탈 것 같나요?",
        "누가 가장 마지막 순간에 계획을 바꿀 것 같나요?",
        "누가 가장 SNS 인기인이 될 것 같나요?",
        "누가 가장 평범한 주말을 모험으로 만들 것 같나요?",
        "누가 가장 파티에서 모두와 친구가 될 것 같나요?",
    ],
}


class MostLikely:
    @staticmethod
    def questions(language="zh-CN"):
        return random.sample(TRANSLATED_BANKS.get(language, QUESTION_BANK), 8)

    @staticmethod
    def calculate(participants, questions, answers):
        totals = Counter(a.target_participant_id for a in answers)
        names = {p.id: p.nickname for p in participants}
        rows = []
        for q in questions:
            votes = [a for a in answers if a.question_id == q.id]
            counts = Counter(a.target_participant_id for a in votes)
            maximum = max(counts.values())
            winners = [p.id for p in participants if counts[p.id] == maximum]
            entropy = -sum(
                (c / len(votes)) * math.log2(c / len(votes)) for c in counts.values()
            )
            rows.append(
                {
                    "question_id": q.id,
                    "content": q.content,
                    "order": q.order,
                    "counts": [
                        {
                            "participant_id": p.id,
                            "nickname": p.nickname,
                            "votes": counts[p.id],
                        }
                        for p in participants
                    ],
                    "winner_ids": winners,
                    "winner_names": [names[i] for i in winners],
                    "max_votes": maximum,
                    "total_votes": len(votes),
                    "entropy": round(entropy, 8),
                    "choices": [
                        {
                            "voter_id": a.voter_participant_id,
                            "voter_name": names[a.voter_participant_id],
                            "target_id": a.target_participant_id,
                            "target_name": names[a.target_participant_id],
                        }
                        for a in votes
                    ],
                }
            )
        consensus_max = max(r["max_votes"] for r in rows)
        consensus = [r for r in rows if r["max_votes"] == consensus_max]
        disagreement_max = max(r["entropy"] for r in rows)
        disagreement = [r for r in rows if r["entropy"] == disagreement_max]
        consensus_people = Counter(pid for r in consensus for pid in r["winner_ids"])
        best = max(consensus_people.values())
        summary_names = [
            names[pid] for pid, count in consensus_people.items() if count == best
        ]
        cards = []
        for p in participants:
            ranked = sorted(
                rows,
                key=lambda r: (
                    -next(
                        c["votes"] for c in r["counts"] if c["participant_id"] == p.id
                    ),
                    r["order"],
                ),
            )
            tags = [
                {
                    "content": r["content"],
                    "votes": next(
                        c["votes"] for c in r["counts"] if c["participant_id"] == p.id
                    ),
                    "is_winner": p.id in r["winner_ids"],
                }
                for r in ranked
            ]
            cards.append(
                {
                    "participant_id": p.id,
                    "nickname": p.nickname,
                    "total_votes": totals[p.id],
                    "tags": [t for t in tags if t["votes"] > 0][:3],
                    "won_questions": [
                        r["content"] for r in rows if p.id in r["winner_ids"]
                    ],
                }
            )
        return {
            "summary_names": summary_names,
            "participants": cards,
            "questions": rows,
            "highest_consensus": consensus[0],
            "highest_consensus_ties": consensus,
            "biggest_disagreement": disagreement[0],
            "biggest_disagreement_ties": disagreement,
            "participant_count": len(participants),
            "question_count": len(questions),
        }


MODES = {"most_likely": MostLikely()}
