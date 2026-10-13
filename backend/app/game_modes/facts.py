from pydantic import Field

from ..result_aggregator import EvidenceFact, FactModel


class KnowledgeScore(FactModel):
    correct: int = Field(ge=0)
    total: int = Field(ge=1)
    ratio: float = Field(ge=0, le=1)


class KnowledgePerson(FactModel):
    participant_id: str
    nickname: str
    subject_participant_id: str
    subject_nickname: str
    knowledge_of_other: KnowledgeScore
    categories: dict[str, KnowledgeScore]
    best_categories: list[str]
    weakest_categories: list[str]


class ModeFacts(FactModel):
    room_id: str
    facts_version: str
    game: dict
    game_mode: str
    participant_count: int
    question_count: int
    evidence: list[EvidenceFact]


class KnowsMeFacts(ModeFacts):
    participants: list[KnowledgePerson]
    categories: list[dict]
    mutual_matches: list[dict]
    mutual_misses: list[dict]
    largest_gaps: list[dict]


class ProfilePerson(FactModel):
    participant_id: str
    nickname: str
    raw_dimensions: dict[str, int]
    dimensions: dict[str, float]
    top_dimensions: list[str]
    lowest_dimensions: list[str]
    relative_ranks: dict[str, int]


class RoleTestFacts(ModeFacts):
    participants: list[ProfilePerson]
    dimension_definitions: list[dict]
    dimension_ranges: dict[str, dict[str, int]]
    group_patterns: dict


def game_metadata(game):
    return {
        "title": game.title,
        "theme": game.theme,
        "relationship": game.relationship,
        "tone": game.tone or "friendly",
        "game_mode": game.game_mode,
        "language": game.language,
    }


class EvidenceBuilder:
    def __init__(self):
        self.items = []

    def add(self, kind, text, pid=None, private=False, question_id=None):
        self.items.append(
            EvidenceFact(
                id=f"f{len(self.items) + 1}",
                kind=kind,
                text=text,
                participant_id=pid,
                private=private,
                question_id=question_id,
            )
        )
