"""Small rule interface shared by the three implemented modes."""

from abc import ABC, abstractmethod
from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy import select

from ..answer_privacy import POLICIES, without_answer_details
from ..game_limits import MAX_PLAYERS
from ..models import Answer, Game, Participant, Question


@dataclass
class GameContext:
    db: object
    room: object
    game: object
    participants: list
    questions: list
    answers: list

    @classmethod
    def load(cls, db, room):
        return cls(
            db,
            room,
            db.get(Game, room.game_id),
            list(
                db.scalars(
                    select(Participant)
                    .where(Participant.room_id == room.id, Participant.status != "LEFT")
                    .order_by(Participant.joined_at, Participant.id)
                )
            ),
            list(
                db.scalars(
                    select(Question)
                    .where(Question.game_id == room.game_id)
                    .order_by(Question.order)
                )
            ),
            list(
                db.scalars(
                    select(Answer)
                    .where(Answer.room_id == room.id)
                    .order_by(Answer.created_at, Answer.id)
                )
            ),
        )


class GameModeHandler(ABC):
    mode: str
    initial_phase = "ANSWERING"
    public_questions = False
    gameplay: str
    analysis_version: str
    facts_model: type

    @property
    def answer_privacy(self):
        return POLICIES[self.mode]

    def room_result(self, data):
        return (
            data
            if self.answer_privacy.reveal_answers_after_completion
            else without_answer_details(data)
        )

    def analysis_facts(self, facts):
        return facts

    def analysis_payload(self, facts):
        return facts.model_dump()

    @property
    def analysis_schema(self):
        from ..ai.mode_analysis import ModeResultAnalysis

        return ModeResultAnalysis

    @property
    @abstractmethod
    def analyst_prompt(self): ...

    def player_limits(self, game):
        config = (
            game.config.model_dump()
            if hasattr(game.config, "model_dump")
            else game.config
        )
        return config.get("min_players", 2), min(
            config.get("max_players", MAX_PLAYERS), MAX_PLAYERS
        )

    @abstractmethod
    def validate_game(self, game): ...

    def validate_start(self, context):
        low, high = self.player_limits(context.game)
        if not low <= len(context.participants) <= high:
            raise HTTPException(
                409,
                f"此玩法需要 {low} 人"
                if low == high
                else f"此玩法需要 {low}～{high} 人",
            )

    @abstractmethod
    def validate_answer(self, context, answer): ...

    def current_types(self, context):
        return {q.type for q in context.questions}

    def active_answers(self, context, pid):
        return [
            a
            for a in context.answers
            if a.participant_id == pid and a.answer_type in self.current_types(context)
        ]

    def submit_answer(self, context, answer):
        if context.room.status == "WAITING":
            raise HTTPException(409, "请等待房主开始游戏")
        values = self.validate_answer(context, answer)
        existing = next(
            (
                a
                for a in context.answers
                if a.participant_id == values["participant_id"]
                and a.question_id == answer["question_id"]
                and a.answer_type == values["answer_type"]
            ),
            None,
        )
        if existing:
            if any(getattr(existing, k) != v for k, v in values.items()):
                raise HTTPException(409, "这道题已提交，不能修改答案")
            return False
        if context.room.status != "PLAYING":
            raise HTTPException(409, "当前房间不在答题阶段")
        if values["answer_type"] not in self.current_types(context):
            raise HTTPException(409, "答题阶段已变化，请刷新后继续")
        answered = {
            a.question_id
            for a in self.active_answers(context, values["participant_id"])
        }
        pending = [q for q in context.questions if q.id not in answered]
        if not pending or pending[0].id != answer["question_id"]:
            raise HTTPException(422, "请按顺序回答本房间的题目")
        record = Answer(room_id=context.room.id, **values)
        context.db.add(record)
        context.db.flush()
        context.answers.append(record)
        return True

    def is_participant_complete(self, context, pid):
        return {a.question_id for a in self.active_answers(context, pid)} == {
            q.id for q in context.questions
        }

    def is_game_complete(self, context):
        return all(
            self.is_participant_complete(context, p.id) for p in context.participants
        )

    def advance_phase(self, context):
        return False

    def completion_event(self, context):
        return "participant_finished"

    def question_projection(self, q, context):
        return {
            "id": q.id,
            "type": q.type,
            "content": q.content,
            "order": q.order,
            "category": q.category,
            "options": [{"id": o["id"], "text": o["text"]} for o in q.options],
        }

    def public_result(self, data):
        return without_answer_details(data)

    @abstractmethod
    def calculate_result(self, context): ...

    @abstractmethod
    def build_result_facts(self, context, statistics): ...


def answer_values(context, answer, allowed_types):
    q = next((q for q in context.questions if q.id == answer["question_id"]), None)
    if q is None:
        raise HTTPException(422, "题目不属于本房间")
    kind = answer.get("answer_type") or q.type
    if kind not in allowed_types:
        raise HTTPException(422, "答案类型与玩法不符")
    return q, {
        "question_id": q.id,
        "participant_id": answer["participant_id"],
        "answer_type": kind,
        "target_participant_id": answer.get("target_participant_id"),
        "subject_participant_id": answer.get("subject_participant_id"),
        "selected_option_id": answer.get("selected_option_id"),
        "value_json": None,
    }


def validate_option(q, values):
    if values["selected_option_id"] not in {o["id"] for o in q.options}:
        raise HTTPException(422, "请选择本题的有效选项")
    if values["target_participant_id"] is not None:
        raise HTTPException(422, "此题是选项选择，不接受投票对象")
