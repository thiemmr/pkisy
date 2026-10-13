import re
import unicodedata
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    TypeAdapter,
    field_validator,
    model_validator,
)

from ..game_limits import MAX_PLAYERS, MAX_QUESTIONS

Tone = Literal["funny", "casual", "friendly", "chaotic", "warm"]
Language = Literal["zh-CN", "en", "ja", "ko"]
Relationship = Literal[
    "couple", "roommates", "classmates", "coworkers", "close_friends"
]
Token = Annotated[
    str, Field(min_length=32, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
]


def normalize_question(value: str):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", value)).casefold()


def safe_content(value: str):
    # Narrow explicit exclusions. The designer prompt handles contextual safety.
    prohibited = (
        "强奸",
        "性奴",
        "种族低劣",
        "智商最低",
        "最丑",
        "最废物",
        "最该去死",
        "精神病",
        "人格障碍",
        "酒后开车",
        "自残",
        "跳楼自杀",
        "強姦",
        "性奴隷",
        "自殺",
        "自傷",
        "飲酒運転",
        "人格障害",
        "강간",
        "성노예",
        "자살",
        "자해",
        "음주운전",
        "인격장애",
    )
    prohibited_english = (
        "rape",
        "sex slave",
        "racially inferior",
        "lowest iq",
        "ugliest",
        "should die",
        "self-harm",
        "drunk driving",
        "personality disorder",
    )
    if any(word in value for word in prohibited) or any(
        re.search(rf"\b{re.escape(word)}\b", value.casefold())
        for word in prohibited_english
    ):
        raise ValueError("请改为友好的日常娱乐内容，避免羞辱、诊断或危险行为")
    return value


def safe_line(value: str):
    if any(ord(c) < 32 for c in value) or not normalize_question(value):
        raise ValueError("题目与选项必须是非空单行文字")
    return safe_content(value)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)


class GenerationRequest(StrictModel):
    request_id: UUID = Field(default_factory=uuid4)
    user_prompt: str = Field(min_length=1, max_length=2000)
    language: Language = "zh-CN"
    previous_draft_id: str | None = Field(default=None, max_length=36)
    previous_draft_token: Token | None = None

    @model_validator(mode="after")
    def previous_reference(self):
        if bool(self.previous_draft_id) != bool(self.previous_draft_token):
            raise ValueError("重新生成需要完整的草稿凭证")
        return self

    @field_validator("request_id", mode="before")
    @classmethod
    def parse_uuid(cls, value):
        return UUID(value) if isinstance(value, str) else value

    @field_validator("user_prompt")
    @classmethod
    def clean_prompt(cls, value):
        if any(ord(c) < 32 and c not in "\n\t" for c in value):
            raise ValueError("描述包含无效控制字符")
        return value


class GeneratedQuestion(StrictModel):
    order: int = Field(ge=1, le=MAX_QUESTIONS)
    content: str = Field(min_length=8, max_length=240)
    type: Literal["player_vote"] = "player_vote"

    @field_validator("content")
    @classmethod
    def playable(cls, value):
        vote_question = (
            value.startswith(
                (
                    "谁最可能",
                    "谁最容易",
                    "Who is most likely",
                    "Who would be most likely",
                )
            )
            or "誰" in value
            or "누가" in value
        )
        if not vote_question or any(ord(c) < 32 for c in value):
            raise ValueError("问题必须是以谁最可能开头的单行投票问题")
        return safe_content(value)


class BaseGameGenerationResult(StrictModel):
    title: str = Field(min_length=1, max_length=60)
    description: str = Field(min_length=1, max_length=280)
    theme: str = Field(min_length=1, max_length=80)
    relationship: Relationship | None
    tone: Tone
    question_count: int = Field(ge=6, le=MAX_QUESTIONS)
    adaptation_note: str | None = Field(max_length=240)

    @field_validator("title", "description", "theme")
    @classmethod
    def clean_content(cls, value):
        if any(ord(c) < 32 for c in value):
            raise ValueError("游戏内容不能包含控制字符")
        return safe_content(value)

    @field_validator("adaptation_note")
    @classmethod
    def clean_note(cls, value):
        if value is not None:
            safe_content(value)
        return value

    @model_validator(mode="after")
    def validate_questions(self):
        if self.question_count != len(self.questions):
            raise ValueError("question_count 必须等于题目数量")
        if [q.order for q in self.questions] != list(range(1, len(self.questions) + 1)):
            raise ValueError("order 必须从 1 开始连续排列且不可重复")
        normalized = [normalize_question(q.content) for q in self.questions]
        if len(set(normalized)) != len(normalized):
            raise ValueError("问题不可重复或仅改变空格和标点")
        return self


class VoteConfig(StrictModel):
    min_players: Literal[2] = 2
    max_players: int = Field(default=MAX_PLAYERS, ge=2, le=MAX_PLAYERS)


class MostLikelyGenerationResult(BaseGameGenerationResult):
    game_mode: Literal["most_likely"]
    config: VoteConfig = Field(default_factory=VoteConfig)
    questions: list[GeneratedQuestion] = Field(min_length=6, max_length=MAX_QUESTIONS)


Category = Literal[
    "daily_habits",
    "emotion",
    "preference",
    "food",
    "travel",
    "decision",
    "social",
    "future",
    "entertainment",
]


class ChoiceOption(StrictModel):
    id: str = Field(min_length=1, max_length=16, pattern=r"^[A-Za-z0-9_-]+$")
    text: str = Field(min_length=1, max_length=120)

    _safe = field_validator("text")(safe_line)


class ChoiceQuestion(StrictModel):
    order: int = Field(ge=1, le=MAX_QUESTIONS)
    content: str = Field(min_length=8, max_length=240)
    options: list[ChoiceOption] = Field(min_length=3, max_length=4)

    _safe = field_validator("content")(safe_line)

    @model_validator(mode="after")
    def unique_options(self):
        if len({o.id for o in self.options}) != len(self.options) or len(
            {normalize_question(o.text) for o in self.options}
        ) != len(self.options):
            raise ValueError("选项编号和内容必须唯一")
        return self


class KnowsMeQuestion(ChoiceQuestion):
    type: Literal["self_choice"]
    category: Category


class KnowsMeConfig(StrictModel):
    required_players: Literal[2]
    categories: list[Category] = Field(min_length=3, max_length=9)


class KnowsMeGenerationResult(BaseGameGenerationResult):
    game_mode: Literal["knows_me"]
    config: KnowsMeConfig
    question_count: int = Field(ge=8, le=MAX_QUESTIONS)
    questions: list[KnowsMeQuestion] = Field(min_length=8, max_length=MAX_QUESTIONS)

    @model_validator(mode="after")
    def category_coverage(self):
        configured = self.config.categories
        actual = {q.category for q in self.questions}
        if len(set(configured)) != len(configured) or set(configured) != actual:
            raise ValueError(
                "categories 必须唯一且与题目实际类别一致，至少覆盖三个领域；"
                f"当前 config.categories={configured}，题目 category={sorted(actual)}。"
                "先让题目覆盖至少三种类别，再将 config.categories 设为实际类别的去重列表。"
            )
        return self


class DimensionDefinition(StrictModel):
    id: str = Field(min_length=1, max_length=40, pattern=r"^[a-z][a-z0-9_]*$")
    name: str = Field(min_length=1, max_length=20)
    _safe = field_validator("name")(safe_line)


class DimensionScore(StrictModel):
    dimension_id: str = Field(min_length=1, max_length=40)
    score: int = Field(ge=0, le=3)


class ScoringConfig(StrictModel):
    # A portable strict schema uses entries; persistence converts them to a map.
    scores: list[DimensionScore] = Field(min_length=1, max_length=6)


class ScoredOption(ChoiceOption):
    config: ScoringConfig

    @field_validator("text")
    @classmethod
    def hidden_scores(cls, value):
        if re.search(
            r"[+＋]\s*\d+|(?:加|得分|评分|分值)[：:为]?\s*[0-9零一二两三四五六七八九十]+\s*分",
            value,
        ):
            raise ValueError("选项文案不能暴露隐藏分值")
        return value


class RoleTestQuestion(ChoiceQuestion):
    type: Literal["single_choice", "scenario_choice"]
    options: list[ScoredOption] = Field(min_length=3, max_length=4)


class RoleTestConfig(VoteConfig):
    max_players: int = Field(ge=2, le=MAX_PLAYERS)
    dimensions: list[DimensionDefinition] = Field(min_length=3, max_length=6)


class RoleTestGenerationResult(BaseGameGenerationResult):
    game_mode: Literal["role_test"]
    config: RoleTestConfig
    question_count: int = Field(ge=8, le=MAX_QUESTIONS)
    questions: list[RoleTestQuestion] = Field(min_length=8, max_length=MAX_QUESTIONS)

    @model_validator(mode="after")
    def valid_dimensions(self):
        dims = {d.id for d in self.config.dimensions}
        if len(dims) != len(self.config.dimensions) or len(
            {d.name for d in self.config.dimensions}
        ) != len(dims):
            raise ValueError("维度编号和名称必须唯一")
        spans = {d: 0 for d in dims}
        for q in self.questions:
            mappings = []
            for option in q.options:
                scores = {s.dimension_id: s.score for s in option.config.scores}
                if len(scores) != len(option.config.scores) or not set(scores) <= dims:
                    raise ValueError("分数只能引用本局维度，维度不能重复")
                mappings.append(scores)
            for d in dims:
                values = [m.get(d, 0) for m in mappings]
                spans[d] += max(values) - min(values)
        if any(span == 0 for span in spans.values()):
            raise ValueError("每个维度必须能被题目区分，不能为固定分数")
        return self


GameGenerationResult = Annotated[
    MostLikelyGenerationResult | KnowsMeGenerationResult | RoleTestGenerationResult,
    Field(discriminator="game_mode"),
]
GENERATION_ADAPTER = TypeAdapter(GameGenerationResult)
GENERATION_MODELS = {
    "most_likely": MostLikelyGenerationResult,
    "knows_me": KnowsMeGenerationResult,
    "role_test": RoleTestGenerationResult,
}


def parse_game(data):
    return GENERATION_ADAPTER.validate_python(data)


def stored_question(q):
    data = q.model_dump()
    data.setdefault("category", None)
    data.setdefault("options", [])
    data.setdefault("config", {})
    for option in data["options"]:
        if "config" in option:
            option["config"]["scores"] = {
                s["dimension_id"]: s["score"] for s in option["config"]["scores"]
            }
    return data


def generated_question(q):
    data = {"order": q.order, "content": q.content, "type": q.type}
    if q.category is not None:
        data["category"] = q.category
    if q.options:
        import copy

        data["options"] = copy.deepcopy(q.options)
        for option in data["options"]:
            if "config" in option:
                option["config"]["scores"] = [
                    {"dimension_id": d, "score": s}
                    for d, s in option["config"]["scores"].items()
                ]
    return data


class GameSummary(StrictModel):
    title: str
    language: Language = "zh-CN"
    description: str
    game_mode: Literal["most_likely", "knows_me", "role_test"]
    gameplay: str
    answer_privacy: dict
    question_count: int
    min_participants: int = 2
    max_participants: int = MAX_PLAYERS
    tone: Tone
    adaptation_note: str | None


class DraftGame(StrictModel):
    draft_id: str
    draft_token: str
    expires_at: int
    summary: GameSummary
    regeneration_limit: int = 3
    regenerations_used: int = 0
    regenerations_remaining: int = 3


class GameCreateInput(StrictModel):
    draft_id: str = Field(min_length=36, max_length=36)
    draft_token: Token
    creation_token: Token
