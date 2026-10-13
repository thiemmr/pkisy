"""Isolated browser QA server; uses fake providers and a separate test database."""

import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root / "backend"), str(root / "backend" / "tests")]

from app.ai.analyst import ResultAnalyst
from app.ai.designer import GameDesigner
from app.ai.drafts import DraftStore
from app.database import make_engine
from app.main import create_app
from sqlalchemy.orm import sessionmaker
from test_analysis import FakeAnalystProvider
from test_designer import FakeProvider, valid_game

(root / "artifacts").mkdir(parents=True, exist_ok=True)
engine = make_engine(f"sqlite:///{root / 'artifacts' / 'privacy-browser.db'}")
factory = sessionmaker(engine, expire_on_commit=False)
app = create_app(
    engine,
    factory,
    designer=GameDesigner(FakeProvider([valid_game()]), DraftStore(factory)),
    analyst=ResultAnalyst(FakeAnalystProvider(delay=0.01), timeout=5),
)
