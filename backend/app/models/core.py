import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import Boolean, Date, ForeignKey, Index, Integer, Numeric, SmallInteger, String, Text, Uuid, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, JSONType, TimestampMixin, in_check
from app.models import enums


class Organization(IdMixin, TimestampMixin, Base):
    __tablename__ = "organizations"
    name: Mapped[str] = mapped_column(String(200))
    slug: Mapped[str] = mapped_column(String(100), unique=True)
    # Gate for sending tender text to an external AI provider. Off until data-processing terms are approved.
    llm_external_allowed: Mapped[bool] = mapped_column(Boolean, default=False)


class User(IdMixin, TimestampMixin, Base):
    __tablename__ = "users"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    full_name: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(20), default="viewer")
    password_hash: Mapped[str | None] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    __table_args__ = (in_check("role", enums.USER_ROLES, "ck_users_role"),)


class Tender(IdMixin, TimestampMixin, Base):
    __tablename__ = "tenders"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    ref_number: Mapped[str | None] = mapped_column(String(120))
    title: Mapped[str] = mapped_column(String(500))
    issuing_authority: Mapped[str] = mapped_column(String(300))
    sector: Mapped[str] = mapped_column(String(120))
    contract_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 2))
    currency: Mapped[str] = mapped_column(String(8), default="SAR")
    deadline_date: Mapped[date | None] = mapped_column(Date)
    submission_method: Mapped[str | None] = mapped_column(String(300))
    contact_details: Mapped[dict | None] = mapped_column(JSONType)
    executive_summary: Mapped[str] = mapped_column(Text, default="")
    stage: Mapped[str] = mapped_column(String(20), default="in_review")
    win_probability: Mapped[int | None] = mapped_column(SmallInteger)  # null = not estimated; never invented
    lead_owner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    page_count: Mapped[int | None] = mapped_column(Integer)
    deleted_at: Mapped[date | None] = mapped_column(Date)  # soft delete

    __table_args__ = (
        in_check("stage", enums.TENDER_STAGES, "ck_tenders_stage"),
        Index(
            "uq_tenders_org_ref",
            "organization_id",
            "ref_number",
            unique=True,
            postgresql_where=text("ref_number IS NOT NULL AND deleted_at IS NULL"),
            sqlite_where=text("ref_number IS NOT NULL AND deleted_at IS NULL"),
        ),
    )
