import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, JSONType, TimestampMixin, in_check
from app.models import enums


def _org() -> Mapped[uuid.UUID]:
    return mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)


def _tender() -> Mapped[uuid.UUID]:
    return mapped_column(ForeignKey("tenders.id", ondelete="CASCADE"), index=True)


def _user() -> Mapped[uuid.UUID | None]:
    return mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class ChecklistItem(IdMixin, TimestampMixin, Base):
    __tablename__ = "checklist_items"
    organization_id: Mapped[uuid.UUID] = _org()
    tender_id: Mapped[uuid.UUID] = _tender()
    catalog_id: Mapped[str | None] = mapped_column(String(80))
    name: Mapped[str] = mapped_column(String(300))
    group_name: Mapped[str] = mapped_column(String(24))
    source: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(14), default="missing")
    mandatory: Mapped[bool | None] = mapped_column(Boolean)
    owner_id: Mapped[uuid.UUID | None] = _user()
    note: Mapped[str] = mapped_column(Text, default="")
    evidence_clause_ref: Mapped[str | None] = mapped_column(String(120))
    evidence_page: Mapped[int | None] = mapped_column(Integer)
    evidence_quote: Mapped[str | None] = mapped_column(Text)
    evidence_requirement_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("requirements.id", ondelete="SET NULL"))
    evidence_mentions: Mapped[int | None] = mapped_column(Integer)
    __table_args__ = (
        in_check("group_name", enums.CHECKLIST_GROUPS, "ck_checklist_items_group"),
        in_check("source", enums.CHECKLIST_SOURCES, "ck_checklist_items_source"),
        in_check("status", enums.CHECKLIST_STATUSES, "ck_checklist_items_status"),
    )


class MissingDocument(IdMixin, TimestampMixin, Base):
    """An appendix/schedule/addendum the tender refers to."""
    __tablename__ = "missing_documents"
    organization_id: Mapped[uuid.UUID] = _org()
    tender_id: Mapped[uuid.UUID] = _tender()
    label: Mapped[str] = mapped_column(String(300))
    evidence_text: Mapped[str] = mapped_column(Text, default="")
    clause_ref: Mapped[str | None] = mapped_column(String(120))
    page_number: Mapped[int | None] = mapped_column(Integer)
    requirement_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("requirements.id", ondelete="SET NULL"))
    availability: Mapped[str] = mapped_column(String(24), default="unknown")
    review_status: Mapped[str] = mapped_column(String(10), default="open")
    resolved_by: Mapped[uuid.UUID | None] = _user()
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        in_check("availability", enums.AVAILABILITY, "ck_missing_documents_availability"),
        in_check("review_status", enums.REVIEW_STATUSES, "ck_missing_documents_review"),
    )


class Clarification(IdMixin, TimestampMixin, Base):
    """A question to the client (pre-tender clarification, PTC)."""
    __tablename__ = "clarifications"
    organization_id: Mapped[uuid.UUID] = _org()
    tender_id: Mapped[uuid.UUID] = _tender()
    ref: Mapped[str] = mapped_column(String(20))  # CL-001
    question: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(12), default="general")
    priority: Mapped[str] = mapped_column(String(8), default="medium")
    status: Mapped[str] = mapped_column(String(10), default="draft")
    kind: Mapped[str] = mapped_column(String(14), default="other")
    owner_id: Mapped[uuid.UUID | None] = _user()
    clause_ref: Mapped[str | None] = mapped_column(String(120))
    page_number: Mapped[int | None] = mapped_column(Integer)
    requirement_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("requirements.id", ondelete="SET NULL"))
    response: Mapped[str] = mapped_column(Text, default="")
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by_ai: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (
        UniqueConstraint("tender_id", "ref", name="uq_clarifications_tender_ref"),
        in_check("category", enums.CLARIFICATION_CATEGORIES, "ck_clarifications_category"),
        in_check("priority", enums.SEVERITIES, "ck_clarifications_priority"),
        in_check("status", enums.CLARIFICATION_STATUSES, "ck_clarifications_status"),
        in_check("kind", enums.CLARIFICATION_KINDS, "ck_clarifications_kind"),
    )


class Deadline(IdMixin, TimestampMixin, Base):
    __tablename__ = "deadlines"
    organization_id: Mapped[uuid.UUID] = _org()
    tender_id: Mapped[uuid.UUID] = _tender()
    kind: Mapped[str] = mapped_column(String(24))
    label: Mapped[str] = mapped_column(String(300))
    due_date: Mapped[date] = mapped_column(Date)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    source: Mapped[str] = mapped_column(String(10), default="manual")
    clause_ref: Mapped[str | None] = mapped_column(String(120))
    page_number: Mapped[int | None] = mapped_column(Integer)
    __table_args__ = (
        in_check("kind", enums.DEADLINE_KINDS, "ck_deadlines_kind"),
        in_check("source", enums.DETECTION_SOURCES, "ck_deadlines_source"),
    )


class ReviewAssignment(IdMixin, TimestampMixin, Base):
    """Who reviews what; also stores the final tender sign-off (kind = sign_off)."""
    __tablename__ = "review_assignments"
    organization_id: Mapped[uuid.UUID] = _org()
    tender_id: Mapped[uuid.UUID] = _tender()
    kind: Mapped[str] = mapped_column(String(10), default="review")
    requirement_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("requirements.id", ondelete="CASCADE"))
    checklist_item_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("checklist_items.id", ondelete="CASCADE"))
    assignee_id: Mapped[uuid.UUID | None] = _user()
    assigned_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(10), default="open")
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str] = mapped_column(Text, default="")
    open_items: Mapped[int | None] = mapped_column(Integer)  # sign-off only
    __table_args__ = (
        in_check("kind", enums.ASSIGNMENT_KINDS, "ck_review_assignments_kind"),
        in_check("status", enums.ASSIGNMENT_STATUSES, "ck_review_assignments_status"),
    )


class ActivityLog(IdMixin, Base):
    """Append-only audit trail."""
    __tablename__ = "activity_logs"
    organization_id: Mapped[uuid.UUID] = _org()
    tender_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("tenders.id", ondelete="SET NULL"), index=True)
    actor_id: Mapped[uuid.UUID | None] = _user()
    action: Mapped[str] = mapped_column(String(80))
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[uuid.UUID | None] = mapped_column()
    details: Mapped[dict | None] = mapped_column(JSONType)
    ip_address: Mapped[str | None] = mapped_column(String(45))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
