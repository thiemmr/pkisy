from collections import Counter

from fastapi import HTTPException

from ..answer_privacy import without_answer_details
from .base import GameModeHandler, answer_values, validate_option
from .facts import EvidenceBuilder, KnowsMeFacts, game_metadata


class KnowsMeHandler(GameModeHandler):
    mode = "knows_me"
    initial_phase = "SELF_ANSWER"
    gameplay = "两人先分别回答自己的真实偏好，再猜对方会怎么选。双方猜完后，揭晓彼此了解的领域。"
    analysis_version = "knows_me_result_analyst_v1"
    facts_model = KnowsMeFacts

    @property
    def analyst_prompt(self):
        from ..ai.prompts.result_analyst.knows_me_v1 import SYSTEM_PROMPT

        return SYSTEM_PROMPT

    def player_limits(self, game):
        return 2, 2

    def validate_game(self, game):
        from ..ai.schemas import KnowsMeGenerationResult

        return KnowsMeGenerationResult.model_validate(game)

    def current_types(self, context):
        return {
            "self_choice"
            if context.room.mode_phase == "SELF_ANSWER"
            else "guess_choice"
        }

    def validate_answer(self, context, answer):
        if len(context.participants) != 2:
            raise HTTPException(409, "此玩法需要恰好两名参与者")
        if answer.get("answer_type") not in {"self_choice", "guess_choice"}:
            raise HTTPException(422, "请指定本次提交是真实答案还是猜测")
        q, values = answer_values(context, answer, {"self_choice", "guess_choice"})
        validate_option(q, values)
        pid = values["participant_id"]
        subject = (
            pid
            if values["answer_type"] == "self_choice"
            else next(p.id for p in context.participants if p.id != pid)
        )
        if values["subject_participant_id"] not in {None, subject}:
            raise HTTPException(422, "答案所属人与当前阶段不符")
        values["subject_participant_id"] = subject
        return values

    def is_game_complete(self, context):
        return context.room.mode_phase == "GUESS_OTHER" and super().is_game_complete(
            context
        )

    def completion_event(self, context):
        return (
            "participant_phase_finished"
            if context.room.mode_phase == "SELF_ANSWER"
            else "participant_finished"
        )

    def advance_phase(self, context):
        if context.room.mode_phase == "SELF_ANSWER" and all(
            self.is_participant_complete(context, p.id) for p in context.participants
        ):
            context.room.mode_phase = "GUESS_OTHER"
            for p in context.participants:
                p.status = "ACTIVE"
            return True
        return False

    def question_projection(self, q, context):
        data = super().question_projection(q, context)
        data["type"] = next(iter(self.current_types(context)))
        return data

    def calculate_result(self, context):
        true = {
            (a.subject_participant_id, a.question_id): a.selected_option_id
            for a in context.answers
            if a.answer_type == "self_choice"
        }
        guesses = {
            (a.participant_id, a.question_id): a.selected_option_id
            for a in context.answers
            if a.answer_type == "guess_choice"
        }
        people, questions = [], []
        for p in context.participants:
            other = next(x for x in context.participants if x.id != p.id)
            total = Counter(q.category for q in context.questions)
            correct = Counter(
                q.category
                for q in context.questions
                if guesses[p.id, q.id] == true[other.id, q.id]
            )
            categories = {
                c: {
                    "correct": correct[c],
                    "total": t,
                    "ratio": round(correct[c] / t, 8),
                }
                for c, t in total.items()
            }
            ratios = [c["ratio"] for c in categories.values()]
            people.append(
                {
                    "participant_id": p.id,
                    "nickname": p.nickname,
                    "subject_participant_id": other.id,
                    "subject_nickname": other.nickname,
                    "knowledge_of_other": {
                        "correct": sum(correct.values()),
                        "total": len(context.questions),
                        "ratio": round(
                            sum(correct.values()) / len(context.questions), 8
                        ),
                    },
                    "categories": categories,
                    "best_categories": [
                        c for c, x in categories.items() if x["ratio"] == max(ratios)
                    ],
                    "weakest_categories": [
                        c for c, x in categories.items() if x["ratio"] == min(ratios)
                    ],
                }
            )
        for q in context.questions:
            text = {o["id"]: o["text"] for o in q.options}
            comparisons = []
            for p in context.participants:
                other = next(x for x in context.participants if x.id != p.id)
                actual, guess = true[other.id, q.id], guesses[p.id, q.id]
                comparisons.append(
                    {
                        "participant_id": p.id,
                        "nickname": p.nickname,
                        "subject_nickname": other.nickname,
                        "actual_option": text[actual],
                        "guessed_option": text[guess],
                        "correct": actual == guess,
                    }
                )
            questions.append(
                {
                    "question_id": q.id,
                    "content": q.content,
                    "category": q.category,
                    "correct_count": sum(x["correct"] for x in comparisons),
                    "comparisons": comparisons,
                }
            )
        topics = lambda rows: [
            {k: v for k, v in q.items() if k != "comparisons"} for q in rows
        ]
        categories = [
            {
                "category": c,
                "directions": [
                    {
                        "participant_id": p["participant_id"],
                        "nickname": p["nickname"],
                        "subject_nickname": p["subject_nickname"],
                        **p["categories"][c],
                    }
                    for p in people
                ],
            }
            for c in people[0]["categories"]
        ]
        gaps = [
            c
            for c in categories
            if c["directions"][0]["ratio"] != c["directions"][1]["ratio"]
        ]
        if gaps:
            maximum = max(
                abs(c["directions"][0]["ratio"] - c["directions"][1]["ratio"])
                for c in gaps
            )
            gaps = [
                c
                for c in gaps
                if abs(c["directions"][0]["ratio"] - c["directions"][1]["ratio"])
                == maximum
            ]
        return {
            "participants": people,
            "questions": questions,
            "categories": categories,
            "mutual_matches": topics([q for q in questions if q["correct_count"] == 2]),
            "mutual_misses": topics([q for q in questions if q["correct_count"] == 0]),
            "one_sided_matches": topics(
                [q for q in questions if q["correct_count"] == 1]
            ),
            "largest_gaps": gaps,
            "participant_count": 2,
            "question_count": len(context.questions),
        }

    def build_result_facts(self, context, statistics):
        evidence = EvidenceBuilder()
        for p in statistics["participants"]:
            s = p["knowledge_of_other"]
            evidence.add(
                "knowledge",
                f"{p['nickname']}猜{s['total']}题，猜对{s['correct']}题，了解对象是{p['subject_nickname']}。",
                p["participant_id"],
            )
            for c, s in p["categories"].items():
                evidence.add(
                    "category",
                    f"{p['nickname']}了解{p['subject_nickname']}的{c}领域：{s['correct']}/{s['total']}。",
                    p["participant_id"],
                )
        evidence.add(
            "group_pattern",
            f"双方都猜对{len(statistics['mutual_matches'])}题，双方都猜错{len(statistics['mutual_misses'])}题。",
        )
        return KnowsMeFacts(
            room_id=context.room.id,
            facts_version="knows-me-facts-v1",
            game_mode=self.mode,
            game=game_metadata(context.game),
            participants=statistics["participants"],
            participant_count=2,
            question_count=len(context.questions),
            evidence=evidence.items,
            **{
                k: statistics[k]
                for k in (
                    "categories",
                    "mutual_matches",
                    "mutual_misses",
                    "largest_gaps",
                )
            },
        )

    def public_result(self, data):
        # Actual preferences and individual guesses are private to the room.
        data["questions"] = []
        return without_answer_details(data)
