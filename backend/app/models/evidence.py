import uuid
from datetime import date

from sqlalchemy import BigInteger, Date, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, JSONType, TimestampMixin, in_check
from app.models import enums


class EvidenceDocument(IdMixin, TimestampMixin, Base):
    """A company document (certificate, policy, past project...) that requirements are checked against.

    It belongs to the organisation, not to one tender, so it is uploaded once and reused. There is one version:
    to replace a file, delete it and upload the new one.
    """
    __tablename__ = "evidence_documents"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    evidence_type: Mapped[str] = mapped_column(String(16), default="other")
    file_name: Mapped[str] = mapped_column(String(300))
    kind: Mapped[str] = mapped_column(String(8))
    storage_key: Mapped[str] = mapped_column(String(300), unique=True)
    mime_type: Mapped[str] = mapped_column(String(120))
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str] = mapped_column(String(64))
    page_count: Mapped[int | None] = mapped_column(Integer)
    processing_status: Mapped[str] = mapped_column(String(12), default="uploaded")
    error_code: Mapped[str | None] = mapped_column(String(60))
    error_message: Mapped[str | None] = mapped_column(Text)
    warnings: Mapped[list | None] = mapped_column(JSONType)
    valid_until: Mapped[date | None] = mapped_column(Date)  # certificates and insurance expire
    notes: Mapped[str] = mapped_column(Text, default="")
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    deleted_at: Mapped[date | None] = mapped_column(Date)
    __table_args__ = (
        in_check("kind", enums.DOC_KINDS, "ck_evidence_documents_kind"),
        in_check("evidence_type", enums.EVIDENCE_TYPES, "ck_evidence_documents_type"),
        in_check("processing_status", enums.PROCESSING_STATUSES, "ck_evidence_documents_status"),
        Index("ix_evidence_documents_org_sha", "organization_id", "sha256"),
    )


class EvidenceBlock(IdMixin, TimestampMixin, Base):
    """Extracted text of an evidence document, with its real page, sheet or section."""
    __tablename__ = "evidence_blocks"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    evidence_document_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("evidence_documents.id", ondelete="CASCADE"), index=True)
    block_index: Mapped[int] = mapped_column(Integer)
    block_type: Mapped[str] = mapped_column(String(12))
    page_number: Mapped[int | None] = mapped_column(Integer)
    section_ref: Mapped[str | None] = mapped_column(String(120))
    sheet_name: Mapped[str | None] = mapped_column(String(120))
    row_number: Mapped[int | None] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    meta: Mapped[dict | None] = mapped_column(JSONType)
    __table_args__ = (
        in_check("block_type", enums.BLOCK_TYPES, "ck_evidence_blocks_type"),
        UniqueConstraint("evidence_document_id", "block_index", name="uq_evidence_blocks_order"),
    )
