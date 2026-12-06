import uuid
from datetime import date

from sqlalchemy import BigInteger, Date, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, IdMixin, JSONType, TimestampMixin, in_check
from app.models import enums


class TenderDocument(IdMixin, TimestampMixin, Base):
    """A logical file in a tender package. Its current version is the highest version_no."""
    __tablename__ = "tender_documents"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    tender_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenders.id", ondelete="CASCADE"), index=True)
    file_name: Mapped[str] = mapped_column(String(300))
    kind: Mapped[str] = mapped_column(String(8))
    deleted_at: Mapped[date | None] = mapped_column(Date)
    __table_args__ = (in_check("kind", enums.DOC_KINDS, "ck_tender_documents_kind"),)


class DocumentVersion(IdMixin, TimestampMixin, Base):
    """The stored original file plus its processing state. Original bytes live in storage, never in the DB."""
    __tablename__ = "document_versions"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    tender_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenders.id", ondelete="CASCADE"), index=True)
    document_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tender_documents.id", ondelete="CASCADE"), index=True)
    version_no: Mapped[int] = mapped_column(Integer, default=1)
    original_name: Mapped[str] = mapped_column(String(300))
    storage_key: Mapped[str] = mapped_column(String(300), unique=True)  # random; never the user-supplied name
    mime_type: Mapped[str] = mapped_column(String(120))
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str] = mapped_column(String(64))
    page_count: Mapped[int | None] = mapped_column(Integer)
    processing_status: Mapped[str] = mapped_column(String(12), default="uploaded")
    error_code: Mapped[str | None] = mapped_column(String(60))
    error_message: Mapped[str | None] = mapped_column(Text)
    warnings: Mapped[list | None] = mapped_column(JSONType)  # things the extractor could not read
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    __table_args__ = (
        in_check("processing_status", enums.PROCESSING_STATUSES, "ck_document_versions_status"),
        # Duplicates are checked in the service against non-deleted documents only, so a deleted file can be re-uploaded.
        Index("ix_document_versions_tender_sha", "tender_id", "sha256"),
    )


class DocumentBlock(IdMixin, TimestampMixin, Base):
    """Extracted text, kept apart from the original file, with its real location."""
    __tablename__ = "document_blocks"
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    document_version_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("document_versions.id", ondelete="CASCADE"), index=True
    )
    block_index: Mapped[int] = mapped_column(Integer)
    block_type: Mapped[str] = mapped_column(String(12))
    page_number: Mapped[int | None] = mapped_column(Integer)  # null for DOCX/XLSX
    section_ref: Mapped[str | None] = mapped_column(String(120))
    sheet_name: Mapped[str | None] = mapped_column(String(120))
    row_number: Mapped[int | None] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    meta: Mapped[dict | None] = mapped_column(JSONType)
    __table_args__ = (
        in_check("block_type", enums.BLOCK_TYPES, "ck_document_blocks_type"),
        UniqueConstraint("document_version_id", "block_index", name="uq_document_blocks_order"),
    )
