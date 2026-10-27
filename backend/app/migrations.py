"""Additive, idempotent migration from the stage-one database, without data loss."""

from sqlalchemy import inspect, text
from sqlalchemy.schema import CreateTable

from .database import Base
from .models import Answer, BlogPost, Room, User

REVISION = "020_admin_payment_test"
ADDITIONS = {
    "language": "VARCHAR(8) NOT NULL DEFAULT 'zh-CN'",
    "config": "JSON NOT NULL DEFAULT '{}'",
    "description": "VARCHAR(280) NOT NULL DEFAULT ''",
    "source_type": "VARCHAR(16) NOT NULL DEFAULT 'system'",
    "original_prompt": "VARCHAR(2000)",
    "theme": "VARCHAR(80)",
    "relationship": "VARCHAR(40)",
    "tone": "VARCHAR(16)",
    "ai_model": "VARCHAR(120)",
    "generation_version": "VARCHAR(40)",
    "creation_token_hash": "VARCHAR(64)",
    "draft_fingerprint": "VARCHAR(64)",
}


def migrate(engine):
    # SQLite cannot ALTER a CHECK constraint. Rebuild only the rooms table in
    # one explicit transaction with foreign keys temporarily disabled; all
    # other tables retain their references to the same room IDs.
    with engine.connect() as connection:
        sqlite = engine.dialect.name == "sqlite"
        if sqlite:
            connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
            connection.commit()
        try:
            with connection.begin():
                _migrate(connection, engine)
                if (
                    sqlite
                    and connection.exec_driver_sql(
                        "PRAGMA foreign_key_check"
                    ).fetchall()
                ):
                    raise RuntimeError("迁移后外键检查失败，已回滚")
        finally:
            if sqlite:
                connection.exec_driver_sql("PRAGMA foreign_keys=ON")
                connection.commit()


def _migrate(connection, engine):
    if engine.dialect.name == "postgresql":
        connection.execute(text("SELECT pg_advisory_xact_lock(74192601)"))
    elif engine.dialect.name == "sqlite":
        connection.execute(text("BEGIN IMMEDIATE"))
    inspector = inspect(connection)
    # Create referenced identity tables before adding nullable foreign keys.
    for name in (
        "users",
        "guest_identities",
        "auth_sessions",
        "oauth_attempts",
        "auth_rate_limits",
    ):
        Base.metadata.tables[name].create(connection, checkfirst=True)
    if not next(
        c
        for c in inspect(connection).get_columns("users")
        if c["name"] == "google_subject"
    )["nullable"]:
        if engine.dialect.name == "sqlite":
            ddl = str(
                CreateTable(User.__table__).compile(dialect=engine.dialect)
            ).replace("CREATE TABLE users", "CREATE TABLE users_upgrade", 1)
            connection.exec_driver_sql(ddl)
            names = ",".join(
                '"' + c["name"] + '"' for c in inspect(connection).get_columns("users")
            )
            connection.exec_driver_sql(
                f"INSERT INTO users_upgrade ({names}) SELECT {names} FROM users"
            )
            connection.exec_driver_sql("DROP TABLE users")
            connection.exec_driver_sql("ALTER TABLE users_upgrade RENAME TO users")
        else:
            connection.exec_driver_sql(
                "ALTER TABLE users ALTER COLUMN google_subject DROP NOT NULL"
            )
    for table, additions in {
        "billing_purchases": {
            "completed_at": "TIMESTAMP WITH TIME ZONE"
            if engine.dialect.name == "postgresql"
            else "TIMESTAMP",
            "completed_environment": "VARCHAR(16)",
            "provider": "VARCHAR(16) NOT NULL DEFAULT 'paddle'",
            "checkout_url": "VARCHAR(2048)",
            "is_admin_test": "BOOLEAN NOT NULL DEFAULT FALSE",
        },
        "billing_subscriptions": {
            "provider": "VARCHAR(16) NOT NULL DEFAULT 'paddle'",
            "customer_id": "VARCHAR(64)",
        },
        "games": {
            "creator_user_id": "VARCHAR(36) REFERENCES users(id)",
            "creator_guest_id": "VARCHAR(36) REFERENCES guest_identities(id)",
        },
        "rooms": {
            "creator_user_id": "VARCHAR(36) REFERENCES users(id)",
            "creator_guest_id": "VARCHAR(36) REFERENCES guest_identities(id)",
        },
        "participants": {
            "user_id": "VARCHAR(36) REFERENCES users(id)",
            "guest_identity_id": "VARCHAR(36) REFERENCES guest_identities(id)",
            "avatar_url": "VARCHAR(2048)",
        },
        "hidden_history_records": {
            "deleted_at": "TIMESTAMP WITH TIME ZONE"
            if engine.dialect.name == "postgresql"
            else "TIMESTAMP",
        },
    }.items():
        if table not in inspector.get_table_names():
            continue
        columns = {c["name"] for c in inspector.get_columns(table)}
        for name, definition in additions.items():
            if name not in columns:
                connection.exec_driver_sql(
                    f'ALTER TABLE {table} ADD COLUMN "{name}" {definition}'
                )
    if "games" in inspector.get_table_names():
        columns = {column["name"] for column in inspector.get_columns("games")}
        for name, definition in ADDITIONS.items():
            if name not in columns:
                connection.execute(
                    text(f'ALTER TABLE games ADD COLUMN "{name}" {definition}')
                )
    if "rooms" in inspector.get_table_names():
        if "mode_phase" not in {c["name"] for c in inspector.get_columns("rooms")}:
            connection.exec_driver_sql(
                "ALTER TABLE rooms ADD COLUMN mode_phase VARCHAR(24)"
            )
        checks = inspector.get_check_constraints("rooms")
        status_checks = [c for c in checks if "status" in c["sqltext"]]
        if not any(
            "ANALYZING" in c["sqltext"] and "CANCELLED" in c["sqltext"]
            for c in status_checks
        ):
            if engine.dialect.name == "sqlite":
                ddl = str(
                    CreateTable(Room.__table__).compile(dialect=engine.dialect)
                ).replace("CREATE TABLE rooms", "CREATE TABLE rooms_upgrade", 1)
                connection.exec_driver_sql(ddl)
                names = ",".join(
                    '"' + c["name"] + '"' for c in inspector.get_columns("rooms")
                )
                connection.exec_driver_sql(
                    f"INSERT INTO rooms_upgrade ({names}) SELECT {names} FROM rooms"
                )
                connection.exec_driver_sql("DROP TABLE rooms")
                connection.exec_driver_sql("ALTER TABLE rooms_upgrade RENAME TO rooms")
            else:
                quote = engine.dialect.identifier_preparer.quote
                for constraint in status_checks:
                    connection.exec_driver_sql(
                        f"ALTER TABLE rooms DROP CONSTRAINT {quote(constraint['name'])}"
                    )
                connection.exec_driver_sql(
                    "ALTER TABLE rooms ADD CONSTRAINT ck_room_status CHECK (status IN ('WAITING','PLAYING','CALCULATING','ANALYZING','FINISHED','CANCELLED'))"
                )
        connection.exec_driver_sql(
            "UPDATE rooms SET mode_phase = 'ANSWERING' WHERE status <> 'WAITING' AND mode_phase IS NULL"
        )
    if "questions" in inspector.get_table_names():
        columns = {c["name"] for c in inspector.get_columns("questions")}
        additions = {
            "type": "VARCHAR(24) NOT NULL DEFAULT 'player_vote'",
            "category": "VARCHAR(40)",
            "options": "JSON NOT NULL DEFAULT '[]'",
            "config": "JSON NOT NULL DEFAULT '{}'",
            "created_at": "TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP"
            if engine.dialect.name == "postgresql"
            else "TIMESTAMP NOT NULL DEFAULT '1970-01-01 00:00:00'",
        }
        for name, definition in additions.items():
            if name not in columns:
                connection.exec_driver_sql(
                    f'ALTER TABLE questions ADD COLUMN "{name}" {definition}'
                )
        if "created_at" not in columns:
            connection.exec_driver_sql(
                "UPDATE questions SET created_at = (SELECT created_at FROM games WHERE games.id = questions.game_id)"
            )
    if "answers" in inspector.get_table_names():
        columns = {c["name"] for c in inspector.get_columns("answers")}
        if "participant_id" not in columns:
            if engine.dialect.name == "sqlite":
                ddl = str(
                    CreateTable(Answer.__table__).compile(dialect=engine.dialect)
                ).replace("CREATE TABLE answers", "CREATE TABLE answers_upgrade", 1)
                connection.exec_driver_sql(ddl)
                connection.exec_driver_sql(
                    "INSERT INTO answers_upgrade (id,room_id,question_id,participant_id,target_participant_id,answer_type,created_at) SELECT id,room_id,question_id,voter_participant_id,target_participant_id,'player_vote',created_at FROM answers"
                )
                connection.exec_driver_sql("DROP TABLE answers")
                connection.exec_driver_sql(
                    "ALTER TABLE answers_upgrade RENAME TO answers"
                )
                connection.exec_driver_sql(
                    "CREATE INDEX ix_answers_room_id ON answers(room_id)"
                )
            else:
                connection.exec_driver_sql(
                    "ALTER TABLE answers DROP CONSTRAINT uq_answer_vote"
                )
                connection.exec_driver_sql(
                    "ALTER TABLE answers RENAME COLUMN voter_participant_id TO participant_id"
                )
                connection.exec_driver_sql(
                    "ALTER TABLE answers ALTER COLUMN target_participant_id DROP NOT NULL"
                )
                connection.exec_driver_sql(
                    "ALTER TABLE answers ADD COLUMN subject_participant_id VARCHAR(36) REFERENCES participants(id)"
                )
                connection.exec_driver_sql(
                    "ALTER TABLE answers ADD COLUMN selected_option_id VARCHAR(16)"
                )
                connection.exec_driver_sql(
                    "ALTER TABLE answers ADD COLUMN value_json JSON"
                )
                connection.exec_driver_sql(
                    "ALTER TABLE answers ADD COLUMN answer_type VARCHAR(24) NOT NULL DEFAULT 'player_vote'"
                )
                connection.exec_driver_sql(
                    "ALTER TABLE answers ADD CONSTRAINT uq_answer_submission UNIQUE(room_id,question_id,participant_id,answer_type)"
                )
    # Seed only when the table is first introduced; deleted posts stay deleted.
    seed_blog = "blog_posts" not in inspect(connection).get_table_names()
    Base.metadata.create_all(connection)
    # Coverage starts at deployment; old orders have no reliable monetary history.
    connection.execute(
        text(
            "INSERT INTO analytics_state (id, started_at) SELECT 'financial_capture', CURRENT_TIMESTAMP WHERE NOT EXISTS (SELECT 1 FROM analytics_state WHERE id = 'financial_capture')"
        )
    )
    for table in ("users", "games"):
        connection.exec_driver_sql(
            f"CREATE INDEX IF NOT EXISTS ix_{table}_created_at ON {table} (created_at)"
        )
    connection.exec_driver_sql(
        "CREATE INDEX IF NOT EXISTS ix_billing_purchases_completed_at ON billing_purchases (completed_at)"
    )
    if seed_blog:
        import json
        from pathlib import Path
        from datetime import datetime, timezone, timedelta

        posts = json.loads(
            Path(__file__).with_name("blog_seed.json").read_text(encoding="utf-8")
        )
        for index, post in enumerate(posts):
            connection.execute(
                BlogPost.__table__.insert().values(
                    slug=post["slug"],
                    content=post,
                    author_user_id=None,
                    created_at=datetime(2026, 10, 1, tzinfo=timezone.utc)
                    - timedelta(seconds=index),
                )
            )
    if "password_hash" not in {
        column["name"] for column in inspect(connection).get_columns("email_identities")
    }:
        connection.exec_driver_sql(
            "ALTER TABLE email_identities ADD COLUMN password_hash VARCHAR(255)"
        )
    if "intent" not in {
        column["name"] for column in inspect(connection).get_columns("email_challenges")
    }:
        connection.exec_driver_sql(
            "ALTER TABLE email_challenges ADD COLUMN intent VARCHAR(20) NOT NULL DEFAULT 'continue'"
        )
    reset_columns = {
        c["name"] for c in inspect(connection).get_columns("email_challenges")
    }
    for name, ddl in {
        "reset_user_id": "VARCHAR(36) REFERENCES users(id)",
        "reset_token_hash": "VARCHAR(64)",
        "reset_expires_at": "INTEGER",
    }.items():
        if name not in reset_columns:
            connection.exec_driver_sql(
                f"ALTER TABLE email_challenges ADD COLUMN {name} {ddl}"
            )
    from sqlalchemy.orm import Session

    from .billing import backfill_usage

    with Session(bind=connection) as db:
        backfill_usage(db)
        db.flush()
    for table, columns in {
        "games": ("creator_user_id", "creator_guest_id"),
        "rooms": ("creator_user_id", "creator_guest_id"),
        "participants": ("user_id", "guest_identity_id"),
    }.items():
        for column in columns:
            connection.exec_driver_sql(
                f"CREATE INDEX IF NOT EXISTS ix_{table}_{column} ON {table} ({column})"
            )
    connection.execute(
        text(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_games_creation_token_hash ON games (creation_token_hash)"
        )
    )
