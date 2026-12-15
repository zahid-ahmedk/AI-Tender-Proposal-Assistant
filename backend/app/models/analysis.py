import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, SmallInteger, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, JSONType, TimestampMixin, in_check
from app.models import enums


class AnalysisJob(IdMixin, TimestampMixin, Base):
    __tablename__ = "analysis_jobs"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    tender_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenders.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(12), default="extraction")  # extraction | assessment
    status: Mapped[str] = mapped_column(String(12), default="queued")
    stage: Mapped[str | None] = mapped_column(String(40))
    progress: Mapped[int] = mapped_column(SmallInteger, default=0)
    llm_provider: Mapped[str | None] = mapped_column(String(40))
    llm_model: Mapped[str | None] = mapped_column(String(80))
    prompt_version: Mapped[str | None] = mapped_column(String(40))
    input_hash: Mapped[str | None] = mapped_column(String(64))
    result: Mapped[dict | None] = mapped_column(JSONType)  # validated metadata/scope/submission payload
    error_message: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    requested_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    __table_args__ = (
        in_check("status", enums.JOB_STATUSES, "ck_analysis_jobs_status"),
        in_check("kind", enums.JOB_KINDS, "ck_analysis_jobs_kind"),
    )


class Requirement(IdMixin, TimestampMixin, Base):
    __tablename__ = "requirements"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    tender_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenders.id", ondelete="CASCADE"), index=True)
    analysis_job_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("analysis_jobs.id", ondelete="SET NULL"))
    req_code: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(500))
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(12))
    obligation: Mapped[str] = mapped_column(String(10), default="unclear")
    risk_severity: Mapped[str] = mapped_column(String(8), default="low")
    risk_note: Mapped[str] = mapped_column(Text, default="")
    draft_response: Mapped[str] = mapped_column(Text, default="")
    response_approved: Mapped[bool] = mapped_column(Boolean, default=False)
    owner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    confidence: Mapped[int | None] = mapped_column(SmallInteger)  # 0-100; null = not scored
    # Source traceability: every requirement must say where it came from.
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("tender_documents.id", ondelete="SET NULL"))
    source_version_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("document_versions.id", ondelete="SET NULL"))
    source_block_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("document_blocks.id", ondelete="SET NULL"))
    page_number: Mapped[int | None] = mapped_column(Integer)
    section_ref: Mapped[str | None] = mapped_column(String(120))
    clause_ref: Mapped[str | None] = mapped_column(String(120))
    source_text: Mapped[str] = mapped_column(Text)
    source_removed: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (
        in_check("category", enums.CATEGORIES, "ck_requirements_category"),
        in_check("obligation", enums.OBLIGATIONS, "ck_requirements_obligation"),
        in_check("risk_severity", enums.SEVERITIES, "ck_requirements_severity"),
    )


class ComplianceReview(IdMixin, TimestampMixin, Base):
    """The AI assessment for one requirement. Written once; humans never edit it, they add decisions."""
    __tablename__ = "compliance_reviews"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    requirement_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("requirements.id", ondelete="CASCADE"), unique=True
    )
    ai_status: Mapped[str] = mapped_column(String(24), default="not_assessed")
    ai_confidence: Mapped[int | None] = mapped_column(SmallInteger)
    ai_evidence: Mapped[list | None] = mapped_column(JSONType)  # [{documentId, pageNumber, quote}]
    ai_rationale: Mapped[str] = mapped_column(Text, default="")
    analysis_job_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("analysis_jobs.id", ondelete="SET NULL"))
    effective_status: Mapped[str] = mapped_column(String(24), default="not_assessed")
    status_set_by_human: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (
        in_check("ai_status", enums.COMPLIANCE_STATUSES, "ck_compliance_reviews_ai_status"),
        in_check("effective_status", enums.COMPLIANCE_STATUSES, "ck_compliance_reviews_effective"),
    )


class ComplianceDecision(IdMixin, TimestampMixin, Base):
    """Append-only human decision history."""
    __tablename__ = "compliance_decisions"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    review_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("compliance_reviews.id", ondelete="CASCADE"), index=True)
    decided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    from_status: Mapped[str] = mapped_column(String(24))
    to_status: Mapped[str] = mapped_column(String(24))
    comment: Mapped[str] = mapped_column(Text, default="")
    __table_args__ = (
        in_check("from_status", enums.COMPLIANCE_STATUSES, "ck_compliance_decisions_from"),
        in_check("to_status", enums.COMPLIANCE_STATUSES, "ck_compliance_decisions_to"),
    )
