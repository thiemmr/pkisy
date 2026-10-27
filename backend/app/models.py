from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, synonym

from .database import Base


def uid():
    return str(uuid4())


def now():
    return datetime.now(timezone.utc)


def as_utc(value: datetime) -> datetime:
    """Restore UTC lost by SQLite, or convert an aware timestamp to UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    google_subject: Mapped[str | None] = mapped_column(
        String(255), unique=True, nullable=True
    )
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    nickname: Mapped[str] = mapped_column(String(20))
    avatar_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="ACTIVE")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, onupdate=now
    )
    last_login_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now
    )


class BlogPost(Base):
    __tablename__ = "blog_posts"
    slug: Mapped[str] = mapped_column(String(100), primary_key=True)
    content: Mapped[dict] = mapped_column(JSON)
    author_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class EmailIdentity(Base):
    __tablename__ = "email_identities"
    email: Mapped[str] = mapped_column(String(254), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)


class EmailChallenge(Base):
    __tablename__ = "email_challenges"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    email: Mapped[str] = mapped_column(String(254), index=True)
    guest_identity_id: Mapped[str] = mapped_column(
        ForeignKey("guest_identities.id"), index=True
    )
    code_hash: Mapped[str] = mapped_column(String(64))
    return_to: Mapped[str] = mapped_column(String(512))
    intent: Mapped[str] = mapped_column(String(20), default="continue")
    reset_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    reset_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reset_expires_at: Mapped[int | None] = mapped_column(Integer, nullable=True)
    expires_at: Mapped[int] = mapped_column(Integer)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    consumed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class GuestIdentity(Base):
    __tablename__ = "guest_identities"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    claimed_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    claimed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[int] = mapped_column(Integer, index=True)
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class OAuthAttempt(Base):
    __tablename__ = "oauth_attempts"
    state_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    browser_hash: Mapped[str] = mapped_column(String(64))
    guest_identity_id: Mapped[str] = mapped_column(ForeignKey("guest_identities.id"))
    nonce: Mapped[str] = mapped_column(String(128))
    code_verifier: Mapped[str] = mapped_column(String(128))
    return_to: Mapped[str] = mapped_column(String(512))
    expires_at: Mapped[int] = mapped_column(Integer)
    consumed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class AuthRateLimit(Base):
    __tablename__ = "auth_rate_limits"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    window_start: Mapped[int] = mapped_column(Integer)
    count: Mapped[int] = mapped_column(Integer, default=0)


class Feedback(Base):
    __tablename__ = "feedback"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    guest_identity_id: Mapped[str] = mapped_column(ForeignKey("guest_identities.id"))
    message: Mapped[str] = mapped_column(String(3000))
    contact_email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    page_path: Mapped[str] = mapped_column(String(512))
    language: Mapped[str] = mapped_column(String(8))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    email_status: Mapped[str] = mapped_column(String(16), default="PENDING")
    email_attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[int] = mapped_column(Integer, default=0, index=True)
    email_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class Game(Base):
    __tablename__ = "games"
    __table_args__ = (
        Index("uq_games_creation_token_hash", "creation_token_hash", unique=True),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    creator_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, index=True
    )
    creator_guest_id: Mapped[str | None] = mapped_column(
        ForeignKey("guest_identities.id"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(60))
    game_mode: Mapped[str] = mapped_column(String(40), default="most_likely")
    language: Mapped[str] = mapped_column(
        String(8), default="zh-CN", server_default="zh-CN"
    )
    config: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")
    description: Mapped[str] = mapped_column(String(280), default="", server_default="")
    source_type: Mapped[str] = mapped_column(
        String(16), default="system", server_default="system"
    )
    original_prompt: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    theme: Mapped[str | None] = mapped_column(String(80), nullable=True)
    relationship: Mapped[str | None] = mapped_column(String(40), nullable=True)
    tone: Mapped[str | None] = mapped_column(String(16), nullable=True)
    ai_model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    generation_version: Mapped[str | None] = mapped_column(String(40), nullable=True)
    creation_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    draft_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class BillingWallet(Base):
    __tablename__ = "billing_wallets"
    __table_args__ = (
        CheckConstraint("free_used >= 0 AND paid_balance >= 0"),
        CheckConstraint("(user_id IS NULL) <> (guest_id IS NULL)"),
    )
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, unique=True
    )
    guest_id: Mapped[str | None] = mapped_column(
        ForeignKey("guest_identities.id"), nullable=True, unique=True
    )
    free_used: Mapped[int] = mapped_column(Integer, default=0)
    paid_balance: Mapped[int] = mapped_column(Integer, default=0)


class RoomCharge(Base):
    __tablename__ = "room_charges"
    __table_args__ = (CheckConstraint("source IN ('free', 'pack', 'plus')"),)
    room_id: Mapped[str] = mapped_column(ForeignKey("rooms.id"), primary_key=True)
    wallet_id: Mapped[str] = mapped_column(ForeignKey("billing_wallets.id"), index=True)
    source: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class BillingPurchase(Base):
    __tablename__ = "billing_purchases"
    __table_args__ = (CheckConstraint("kind IN ('pack', 'plus')"),)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(16))
    provider: Mapped[str] = mapped_column(
        String(16), default="paddle", server_default="paddle"
    )
    checkout_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    is_admin_test: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false()
    )
    price_id: Mapped[str] = mapped_column(String(64))
    transaction_id: Mapped[str | None] = mapped_column(
        String(64), nullable=True, unique=True
    )
    subscription_id: Mapped[str | None] = mapped_column(
        ForeignKey("billing_subscriptions.id"), nullable=True, unique=True
    )
    status: Mapped[str] = mapped_column(String(16), default="CREATING")
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), index=True
    )
    completed_environment: Mapped[str | None] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class BillingSubscription(Base):
    __tablename__ = "billing_subscriptions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    provider: Mapped[str] = mapped_column(
        String(16), default="paddle", server_default="paddle"
    )
    customer_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(24))
    period_end: Mapped[int] = mapped_column(Integer, default=0)
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False)
    last_event_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class BillingGiftMembership(Base):
    __tablename__ = "billing_gift_memberships"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    expires_at: Mapped[int] = mapped_column(Integer, default=0)


class BillingGrant(Base):
    """Immutable receipts for administrator gifts, separate from paid orders."""

    __tablename__ = "billing_grants"
    __table_args__ = (
        CheckConstraint("kind IN ('games', 'plus')"),
        CheckConstraint("amount > 0"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    admin_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(16))
    amount: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(300))
    before_balance: Mapped[dict] = mapped_column(JSON)
    after_balance: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class BillingEvent(Base):
    __tablename__ = "billing_events"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    event_type: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class BillingLedger(Base):
    """Verified financial facts; no customer payloads or inferred list prices."""

    __tablename__ = "billing_ledger"
    __table_args__ = (
        CheckConstraint("kind IN ('payment', 'refund')"),
        CheckConstraint("environment IN ('production', 'test')"),
        CheckConstraint("amount_minor IS NULL OR amount_minor >= 0"),
        Index(
            "ix_billing_ledger_environment_occurred_at", "environment", "occurred_at"
        ),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    provider: Mapped[str] = mapped_column(String(16))
    environment: Mapped[str] = mapped_column(String(16))
    kind: Mapped[str] = mapped_column(String(16))
    reference: Mapped[str] = mapped_column(String(128))
    payment_reference: Mapped[str | None] = mapped_column(String(128), index=True)
    purchase_id: Mapped[str | None] = mapped_column(
        ForeignKey("billing_purchases.id"), index=True
    )
    amount_minor: Mapped[int | None] = mapped_column(BigInteger)
    currency: Mapped[str | None] = mapped_column(String(3))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class AnalyticsDaily(Base):
    __tablename__ = "analytics_daily"
    day: Mapped[str] = mapped_column(String(10), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)


class AnalyticsState(Base):
    __tablename__ = "analytics_state"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class HiddenHistoryRecord(Base):
    """Per-account trash and deletion markers; shared game data stays intact."""

    __tablename__ = "hidden_history_records"
    __table_args__ = (CheckConstraint("section IN ('created','joined','results')"),)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    section: Mapped[str] = mapped_column(String(16), primary_key=True)
    record_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (UniqueConstraint("game_id", "order"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    game_id: Mapped[str] = mapped_column(ForeignKey("games.id"), index=True)
    content: Mapped[str] = mapped_column(String(240))
    order: Mapped[int] = mapped_column(Integer)
    type: Mapped[str] = mapped_column(
        String(24), default="player_vote", server_default="player_vote"
    )
    category: Mapped[str | None] = mapped_column(String(40), nullable=True)
    options: Mapped[list] = mapped_column(JSON, default=list, server_default="[]")
    config: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, server_default=func.now()
    )


class GameDraft(Base):
    """Temporary server-only content; never exposed through a game snapshot."""

    __tablename__ = "game_drafts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    token_hash: Mapped[str] = mapped_column(String(64))
    data: Mapped[dict] = mapped_column(JSON)
    avoid_questions: Mapped[list] = mapped_column(JSON, default=list)
    expires_at: Mapped[int] = mapped_column(Integer, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Room(Base):
    __tablename__ = "rooms"
    __table_args__ = (
        CheckConstraint(
            "status IN ('WAITING','PLAYING','CALCULATING','ANALYZING','FINISHED','CANCELLED')",
            name="ck_room_status",
        ),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    creator_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, index=True
    )
    creator_guest_id: Mapped[str | None] = mapped_column(
        ForeignKey("guest_identities.id"), nullable=True, index=True
    )
    game_id: Mapped[str] = mapped_column(ForeignKey("games.id"))
    room_code: Mapped[str] = mapped_column(String(8), unique=True)
    host_participant_id: Mapped[str | None] = mapped_column(
        ForeignKey("participants.id", use_alter=True, name="fk_room_host"),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(String(16), default="WAITING")
    mode_phase: Mapped[str | None] = mapped_column(String(24), nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Participant(Base):
    __tablename__ = "participants"
    __table_args__ = (CheckConstraint("status IN ('ACTIVE','FINISHED','LEFT')"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, index=True
    )
    guest_identity_id: Mapped[str | None] = mapped_column(
        ForeignKey("guest_identities.id"), nullable=True, index=True
    )
    avatar_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    room_id: Mapped[str] = mapped_column(ForeignKey("rooms.id"), index=True)
    nickname: Mapped[str] = mapped_column(String(20))
    is_host: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(16), default="ACTIVE")
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Answer(Base):
    __tablename__ = "answers"
    __table_args__ = (
        UniqueConstraint(
            "room_id",
            "question_id",
            "participant_id",
            "answer_type",
            name="uq_answer_submission",
        ),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    room_id: Mapped[str] = mapped_column(ForeignKey("rooms.id"), index=True)
    question_id: Mapped[str] = mapped_column(ForeignKey("questions.id"))
    participant_id: Mapped[str] = mapped_column(ForeignKey("participants.id"))
    voter_participant_id = synonym("participant_id")
    target_participant_id: Mapped[str | None] = mapped_column(
        ForeignKey("participants.id"), nullable=True
    )
    subject_participant_id: Mapped[str | None] = mapped_column(
        ForeignKey("participants.id"), nullable=True
    )
    selected_option_id: Mapped[str | None] = mapped_column(String(16), nullable=True)
    value_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    answer_type: Mapped[str] = mapped_column(
        String(24), default="player_vote", server_default="player_vote"
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Result(Base):
    __tablename__ = "results"
    room_id: Mapped[str] = mapped_column(ForeignKey("rooms.id"), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class ResultFactsRecord(Base):
    __tablename__ = "result_facts"
    room_id: Mapped[str] = mapped_column(ForeignKey("rooms.id"), primary_key=True)
    facts_version: Mapped[str] = mapped_column(String(40), default="result-facts-v1")
    data: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class ResultAnalysis(Base):
    __tablename__ = "result_analyses"
    __table_args__ = (
        UniqueConstraint("room_id", "analysis_version"),
        CheckConstraint("status IN ('pending','processing','completed','failed')"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uid)
    room_id: Mapped[str] = mapped_column(ForeignKey("rooms.id"), index=True)
    analysis_version: Mapped[str] = mapped_column(String(40))
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    group_summary: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    participant_results: Mapped[list | None] = mapped_column(JSON, nullable=True)
    interesting_findings: Mapped[list | None] = mapped_column(JSON, nullable=True)
    share_text: Mapped[str | None] = mapped_column(String(240), nullable=True)
    share_evidence_ids: Mapped[list | None] = mapped_column(JSON, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(40), nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)
    lease_token: Mapped[str | None] = mapped_column(String(36), nullable=True)
    lease_expires_at: Mapped[int | None] = mapped_column(Integer, nullable=True)
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=now, onupdate=now
    )


class ResultEvent(Base):
    __tablename__ = "result_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    room_id: Mapped[str] = mapped_column(ForeignKey("rooms.id"), index=True)
    event_type: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
