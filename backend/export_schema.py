"""Export current PostgreSQL DDL and the strict AI content schema."""

import json
from pathlib import Path

from app import models  # noqa: F401
from app.ai.analysis_schemas import AIResultAnalysis
from app.ai.schemas import GENERATION_ADAPTER, GENERATION_MODELS
from app.database import Base
from app.game_modes.facts import KnowsMeFacts, RoleTestFacts
from app.result_aggregator import ResultFacts
from sqlalchemy import create_mock_engine

statements = []
engine = create_mock_engine(
    "postgresql+psycopg://",
    lambda sql, *args, **kwargs: statements.append(
        str(sql.compile(dialect=engine.dialect)).strip() + ";"
    ),
)
Base.metadata.create_all(engine)
Path(__file__).resolve().parents[1].joinpath("docs/schema.sql").write_text(
    "-- Generated from backend/app/models.py\n\n" + "\n\n".join(statements) + "\n",
    encoding="utf-8",
)
Path(__file__).resolve().parents[1].joinpath(
    "docs/game-generation.schema.json"
).write_text(
    json.dumps(GENERATION_ADAPTER.json_schema(), ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8",
)

for name, schema in [
    ("result-facts.schema.json", ResultFacts),
    ("result-analysis.schema.json", AIResultAnalysis),
    ("knows-me-facts.schema.json", KnowsMeFacts),
    ("role-test-facts.schema.json", RoleTestFacts),
    *[
        (f"{mode}-generation.schema.json", schema)
        for mode, schema in GENERATION_MODELS.items()
    ],
]:
    Path(__file__).resolve().parents[1].joinpath("docs", name).write_text(
        json.dumps(schema.model_json_schema(), ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
