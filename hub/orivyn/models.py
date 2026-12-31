"""Relational model.

`SYNCED` tables mirror the tables on each device. They share the columns in
`Synced`: `clock` holds one hybrid-logical-clock stamp per field (last writer
wins, field by field) and `seq` is the per-user change counter used as the pull
cursor. Instants are epoch milliseconds, calendar dates are ISO strings: the
same representation the device uses, so nothing is lost in translation.
"""
import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, declared_attr, mapped_column


class Base(DeclarativeBase):
    pass


def _pk():
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _user_fk():
    return mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = _pk()
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    seq: Mapped[int] = mapped_column("sync_seq", BigInteger, server_default="0", default=0)  # the name in the database keeps an older worker out, see 0004
    allow_external_ai: Mapped[bool] = mapped_column(Boolean, server_default=text("false"), default=False)
    # Sealed, see ids.py. Once they are there, no id that is calculated without a key is taken any more.
    id_keys: Mapped[bytes | None] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Device(Base):
    __tablename__ = "devices"
    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = _user_fk()
    name: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[datetime] = mapped_column("seen_at", DateTime(timezone=True), server_default=func.now())  # as above, for an older server
    __table_args__ = (Index("ix_devices_user", "user_id"),)


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"
    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = _user_fk()
    device_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("devices.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (Index("ix_refresh_device", "device_id"),)


class SyncOp(Base):
    __tablename__ = "sync_ops"
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    op_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    result: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


class Job(Base):
    __tablename__ = "ai_jobs"
    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = _user_fk()
    item_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("items.id", ondelete="CASCADE"))
    # "read" turns files into searchable text; "understand" runs the language model over that text.
    kind: Mapped[str] = mapped_column(String(12), server_default="read", default="read")
    status: Mapped[str] = mapped_column(String(10), server_default="queued", default="queued")
    attempts: Mapped[int] = mapped_column(Integer, server_default="0", default=0)
    run_after: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(String(300))
    metrics: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        Index("ix_jobs_ready", "run_after", postgresql_where=text("status in ('queued','running')")),
        Index("uq_jobs_active_item", "item_id", "kind", unique=True, postgresql_where=text("status in ('queued','running')")),
        Index("ix_jobs_user", "user_id"),
    )


class AuditEvent(Base):
    """Security-relevant actions. Never holds user content. Survives account deletion with user_id nulled."""
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[dict | None] = mapped_column(JSONB)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (Index("ix_audit_user", "user_id", "at"),)


class Synced:
    id: Mapped[uuid.UUID] = _pk()

    @declared_attr
    def user_id(cls) -> Mapped[uuid.UUID]:
        return _user_fk()

    seq: Mapped[int] = mapped_column(BigInteger)
    clock: Mapped[dict] = mapped_column(JSONB)
    deleted: Mapped[bool] = mapped_column(Boolean, server_default=text("false"), default=False)
    created_at: Mapped[int] = mapped_column(BigInteger, server_default="0", default=0)

    @declared_attr.directive
    def __table_args__(cls):
        return (Index(f"ix_{cls.__tablename__}_pull", "user_id", "seq"),)


def _item_fk(nullable=False, index=True):
    return mapped_column(UUID(as_uuid=True), ForeignKey("items.id", ondelete="CASCADE" if not nullable else "SET NULL"),
                         nullable=nullable, index=index)


class Item(Synced, Base):
    __tablename__ = "items"
    kind: Mapped[str] = mapped_column(String(12), server_default="note")
    title: Mapped[str] = mapped_column(String(300), server_default="")
    body: Mapped[str] = mapped_column(Text, server_default="")
    summary: Mapped[str] = mapped_column(Text, server_default="")
    category: Mapped[str] = mapped_column(String(40), server_default="")
    status: Mapped[str] = mapped_column(String(12), server_default="ready")
    error: Mapped[str | None] = mapped_column(String(300))
    source_url: Mapped[str | None] = mapped_column(String(2048))
    occurred_at: Mapped[int | None] = mapped_column(BigInteger)
    lang: Mapped[str | None] = mapped_column(String(12))
    engine: Mapped[str | None] = mapped_column(String(60))
    # Raw, unvalidated model output. The device grounds it before showing it.
    extraction: Mapped[dict | None] = mapped_column(JSONB)
    reviewed: Mapped[bool | None] = mapped_column(Boolean)


class Attachment(Synced, Base):
    __tablename__ = "attachments"
    item_id: Mapped[uuid.UUID] = _item_fk()
    name: Mapped[str] = mapped_column(String(255), server_default="")
    mime: Mapped[str] = mapped_column(String(120), server_default="application/octet-stream")
    size: Mapped[int] = mapped_column(BigInteger, server_default="0")
    sha256: Mapped[str] = mapped_column(String(64), server_default="")
    pages: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    ord: Mapped[int] = mapped_column(Integer, server_default="0")
    uploaded: Mapped[bool | None] = mapped_column(Boolean)


class Chunk(Synced, Base):
    __tablename__ = "chunks"
    item_id: Mapped[uuid.UUID] = _item_fk()
    ord: Mapped[int] = mapped_column(Integer, server_default="0")
    page: Mapped[int | None] = mapped_column(Integer)
    section: Mapped[str | None] = mapped_column(String(300))
    text: Mapped[str] = mapped_column(Text, server_default="")
    source: Mapped[str] = mapped_column(String(12), server_default="text")
    confidence: Mapped[float | None] = mapped_column(Float)
    t0: Mapped[int | None] = mapped_column(Integer)
    t1: Mapped[int | None] = mapped_column(Integer)
    embedding: Mapped[str | None] = mapped_column(Text)
    embed_model: Mapped[str | None] = mapped_column(String(60))


class Suggestion(Synced, Base):
    __tablename__ = "suggestions"
    item_id: Mapped[uuid.UUID | None] = _item_fk(nullable=True)
    type: Mapped[str] = mapped_column(String(16), server_default="task")
    payload: Mapped[dict | None] = mapped_column(JSONB)
    quote: Mapped[str] = mapped_column(Text, server_default="")
    confidence: Mapped[float | None] = mapped_column(Float)
    origin: Mapped[str] = mapped_column(String(8), server_default="rules")
    state: Mapped[str] = mapped_column(String(12), server_default="pending")


class Fact(Synced, Base):
    __tablename__ = "facts"
    item_id: Mapped[uuid.UUID] = _item_fk()
    label: Mapped[str] = mapped_column(String(120), server_default="")
    value: Mapped[str] = mapped_column(Text, server_default="")
    vtype: Mapped[str] = mapped_column(String(10), server_default="text")
    norm: Mapped[str | None] = mapped_column(String(120))
    quote: Mapped[str] = mapped_column(Text, server_default="")
    origin: Mapped[str] = mapped_column(String(8), server_default="rules")
    state: Mapped[str] = mapped_column(String(12), server_default="unverified")


class Entity(Synced, Base):
    __tablename__ = "entities"
    # Phones calculate the id from the name, so two accounts may have the same one: only here the account is part of the key.
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), server_default="")
    type: Mapped[str] = mapped_column(String(12), server_default="topic")


class Mention(Synced, Base):
    __tablename__ = "mentions"
    item_id: Mapped[uuid.UUID] = _item_fk()
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), index=True)
    origin: Mapped[str] = mapped_column(String(8), server_default="llm")
    __table_args__ = (
        ForeignKeyConstraint(["entity_id", "user_id"], ["entities.id", "entities.user_id"], name="mentions_entity_id_fkey", ondelete="CASCADE"),
        Index("ix_mentions_pull", "user_id", "seq"),
    )


class Task(Synced, Base):
    __tablename__ = "tasks"
    item_id: Mapped[uuid.UUID | None] = _item_fk(nullable=True)
    title: Mapped[str] = mapped_column(String(500), server_default="")
    notes: Mapped[str] = mapped_column(Text, server_default="")
    priority: Mapped[int] = mapped_column(Integer, server_default="0")
    category: Mapped[str] = mapped_column(String(40), server_default="")
    due_date: Mapped[str | None] = mapped_column(String(10))
    due_time: Mapped[str | None] = mapped_column(String(5))
    remind_at: Mapped[int | None] = mapped_column(BigInteger)
    recurrence: Mapped[str | None] = mapped_column(String(20))
    done_at: Mapped[int | None] = mapped_column(BigInteger)
    series_id: Mapped[str | None] = mapped_column(String(36))


class Expense(Synced, Base):
    __tablename__ = "expenses"
    item_id: Mapped[uuid.UUID | None] = _item_fk(nullable=True)
    merchant: Mapped[str] = mapped_column(String(200), server_default="")
    amount_minor: Mapped[int] = mapped_column(BigInteger, server_default="0")
    currency: Mapped[str] = mapped_column(String(3), server_default="USD")
    category: Mapped[str] = mapped_column(String(40), server_default="")
    spent_on: Mapped[str | None] = mapped_column(String(10))
    note: Mapped[str] = mapped_column(Text, server_default="")


class Subscription(Synced, Base):
    __tablename__ = "subscriptions"
    item_id: Mapped[uuid.UUID | None] = _item_fk(nullable=True)
    name: Mapped[str] = mapped_column(String(200), server_default="")
    amount_minor: Mapped[int] = mapped_column(BigInteger, server_default="0")
    currency: Mapped[str] = mapped_column(String(3), server_default="USD")
    period: Mapped[str] = mapped_column(String(10), server_default="monthly")
    next_renewal: Mapped[str | None] = mapped_column(String(10))
    remind_days: Mapped[int | None] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))


class Conversation(Synced, Base):
    __tablename__ = "conversations"
    title: Mapped[str] = mapped_column(String(300), server_default="")
    updated_at: Mapped[int | None] = mapped_column(BigInteger)


class Message(Synced, Base):
    __tablename__ = "messages"
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(10), server_default="user")
    content: Mapped[str] = mapped_column(Text, server_default="")
    citations: Mapped[list | None] = mapped_column(JSONB)
    engine: Mapped[str | None] = mapped_column(String(60))
    state: Mapped[str | None] = mapped_column(String(16))


# Order matters: parents before children.
SYNCED: dict[str, type] = {
    "item": Item, "entity": Entity, "conversation": Conversation, "attachment": Attachment, "chunk": Chunk,
    "suggestion": Suggestion, "fact": Fact, "mention": Mention, "task": Task, "expense": Expense,
    "subscription": Subscription, "message": Message,
}
PARENTS = {"item_id": "item", "entity_id": "entity", "conversation_id": "conversation"}
# Rows that only exist as part of a parent and go with it.
CHILDREN = {"item": ["attachment", "chunk", "suggestion", "fact", "mention"], "entity": ["mention"], "conversation": ["message"]}
_META = {"id", "user_id", "seq", "clock", "deleted"}


def fields_of(kind: str) -> dict:
    return {c.name: c for c in SYNCED[kind].__table__.columns if c.name not in _META}
