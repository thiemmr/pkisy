"""Export only the public registry catalog, without app startup or external I/O."""

import json
import os
from pathlib import Path
import sys


def export_catalog():
    # Registry imports models/config, but must never read deployment credentials
    # or connect to a user database. Fail closed if future imports try I/O.
    os.environ["PYTHON_DOTENV_DISABLED"] = "1"
    os.environ["DATABASE_URL"] = "sqlite://"

    def audit(event, args):
        if event in {"socket.connect", "socket.getaddrinfo"}:
            raise RuntimeError("Catalog export must not access the network")

    sys.addaudithook(audit)
    from sqlalchemy import event
    from sqlalchemy.engine import Engine

    @event.listens_for(Engine, "do_connect")
    def no_database(dialect, connection_record, args, kwargs):
        raise RuntimeError("Catalog export must not access a database")

    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
    from app.catalog import game_modes

    return game_modes()


if __name__ == "__main__":
    print(json.dumps(export_catalog(), ensure_ascii=True))
