import hashlib
import logging
import uuid
from datetime import date
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.api.deps import Ctx
from app.core.config import get_settings
from app.core.errors import NotFound
from app.models import DocumentBlock, DocumentVersion, Requirement, Tender, TenderDocument
from app.schemas.document import DocumentOut, ErrorInfo, UploadResult
from app.services.activity_service import log_activity
from app.services.extraction_service import extract_document
from app.services.extraction_types import ExtractionError
from app.services.storage_service import LocalStorage
from app.utils.files import MIME_TYPES, FileRejected, kind_for, sanitize_filename, validate_content

log = logging.getLogger("tenderiq.documents")
CHUNK = 1024 * 1024


# ---------- reading ----------

def build_outputs(db: Session, docs: list[TenderDocument]) -> list[DocumentOut]:
    if not docs:
        return []
    versions: dict[uuid.UUID, DocumentVersion] = {}
    for v in db.scalars(select(DocumentVersion).where(
            DocumentVersion.document_id.in_([d.id for d in docs])).order_by(DocumentVersion.version_no)):
        versions[v.document_id] = v  # highest version_no wins
    counts = dict(db.execute(
        select(DocumentBlock.document_version_id, func.count())
        .where(DocumentBlock.document_version_id.in_([v.id for v in versions.values()]))
        .group_by(DocumentBlock.document_version_id)
    ).all())
    out = []
    for d in docs:
        v = versions[d.id]
        out.append(DocumentOut(
            id=d.id, tender_id=d.tender_id, name=d.file_name, kind=d.kind, size=v.size_bytes, pages=v.page_count,
            sha256=v.sha256, processing_status=v.processing_status, error_code=v.error_code,
            error_message=v.error_message, warnings=v.warnings or [], block_count=counts.get(v.id, 0),
            uploaded_at=d.created_at,
        ))
    return out


def list_documents(db: Session, ctx: Ctx, tender: Tender) -> list[DocumentOut]:
    docs = db.scalars(select(TenderDocument).where(
        TenderDocument.tender_id == tender.id, TenderDocument.organization_id == ctx.org_id,
        TenderDocument.deleted_at.is_(None)).order_by(TenderDocument.created_at)).all()
    return build_outputs(db, list(docs))


def get_document(db: Session, ctx: Ctx, document_id: uuid.UUID) -> TenderDocument:
    doc = db.scalar(select(TenderDocument).where(
        TenderDocument.id == document_id, TenderDocument.organization_id == ctx.org_id,
        TenderDocument.deleted_at.is_(None)))
    if doc is None:
        raise NotFound("Document")
    return doc


def latest_version(db: Session, document_id: uuid.UUID) -> DocumentVersion:
    return db.scalars(select(DocumentVersion).where(DocumentVersion.document_id == document_id)
                      .order_by(DocumentVersion.version_no.desc())).first()


# ---------- upload ----------

def _stream_to_tmp(upload: UploadFile, tmp: Path, max_bytes: int) -> tuple[int, str]:
    digest, size = hashlib.sha256(), 0
    with open(tmp, "wb") as out:
        while chunk := upload.file.read(CHUNK):
            size += len(chunk)
            if size > max_bytes:  # enforced while streaming; never trust Content-Length alone
                raise FileRejected("file_too_large", f"File is larger than {max_bytes // (1024 * 1024)} MB")
            digest.update(chunk)
            out.write(chunk)
    if size == 0:
        raise FileRejected("validation_error", "File is empty")
    return size, digest.hexdigest()


def _active_count(db: Session, tender_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(TenderDocument).where(
        TenderDocument.tender_id == tender_id, TenderDocument.deleted_at.is_(None))) or 0


def _duplicate_of(db: Session, tender_id: uuid.UUID, sha: str) -> str | None:
    row = db.execute(select(TenderDocument.file_name).join(
        DocumentVersion, DocumentVersion.document_id == TenderDocument.id).where(
        TenderDocument.tender_id == tender_id, TenderDocument.deleted_at.is_(None),
        DocumentVersion.sha256 == sha).limit(1)).first()
    return row[0] if row else None


def ingest_files(db: Session, ctx: Ctx, tender: Tender, uploads: list[UploadFile],
                 storage: LocalStorage) -> tuple[list[UploadResult], list[uuid.UUID]]:
    """Validate and store each file independently, so one bad file never blocks the others."""
    settings = get_settings()
    results: list[UploadResult] = []
    to_process: list[uuid.UUID] = []

    for upload in uploads:
        name = sanitize_filename(upload.filename)
        tmp = storage.tmp_path()
        try:
            kind = kind_for(name)
            if _active_count(db, tender.id) >= settings.max_files_per_tender:
                raise FileRejected("file_limit_exceeded",
                                   f"A tender can hold at most {settings.max_files_per_tender} documents")
            size, sha = _stream_to_tmp(upload, tmp, settings.max_upload_mb * 1024 * 1024)
            validate_content(kind, tmp)
            existing = _duplicate_of(db, tender.id, sha)
            if existing:
                raise FileRejected("conflict", f"Duplicate of '{existing}' already in this tender")

            key = storage.new_key(ctx.org_id, tender.id, "." + kind)
            storage.commit(tmp, key)
            doc = TenderDocument(organization_id=ctx.org_id, tender_id=tender.id, file_name=name, kind=kind)
            db.add(doc)
            db.flush()
            version = DocumentVersion(
                organization_id=ctx.org_id, tender_id=tender.id, document_id=doc.id, version_no=1,
                original_name=name, storage_key=key, mime_type=MIME_TYPES[kind], size_bytes=size, sha256=sha,
                processing_status="uploaded", uploaded_by=ctx.user_id)
            db.add(version)
            db.flush()
            log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="document.uploaded",
                         entity_type="document", entity_id=doc.id, tender_id=tender.id,
                         details={"name": name, "kind": kind, "size": size})
            db.commit()
            to_process.append(version.id)
            results.append(UploadResult(file_name=name, status="accepted", document=build_outputs(db, [doc])[0]))
        except FileRejected as rej:
            db.rollback()
            results.append(UploadResult(file_name=name, status="rejected",
                                        error=ErrorInfo(code=rej.code, message=rej.message)))
        finally:
            tmp.unlink(missing_ok=True)
    return results, to_process


# ---------- background extraction ----------

def _refresh_page_count(db: Session, tender_id: uuid.UUID) -> None:
    total = db.scalar(select(func.sum(DocumentVersion.page_count)).join(
        TenderDocument, TenderDocument.id == DocumentVersion.document_id).where(
        DocumentVersion.tender_id == tender_id, TenderDocument.deleted_at.is_(None),
        DocumentVersion.processing_status == "extracted"))
    db.execute(update(Tender).where(Tender.id == tender_id).values(page_count=total or None))


def process_version(session_factory, storage: LocalStorage, version_id: uuid.UUID) -> None:
    """Runs after the upload response is sent. Never raises: failures are recorded on the version."""
    with session_factory() as db:
        version = db.get(DocumentVersion, version_id)
        if version is None:
            return
        doc = db.get(TenderDocument, version.document_id)
        if doc is None or doc.deleted_at is not None:
            return
        version.processing_status = "extracting"
        db.commit()
        try:
            result = extract_document(doc.kind, storage.path(version.storage_key))
            db.execute(delete(DocumentBlock).where(DocumentBlock.document_version_id == version.id))
            db.add_all([
                DocumentBlock(
                    organization_id=version.organization_id, document_version_id=version.id, block_index=i,
                    block_type=b.block_type, page_number=b.page_number, section_ref=b.section_ref,
                    sheet_name=b.sheet_name, row_number=b.row_number, text=b.text, meta=b.meta)
                for i, b in enumerate(result.blocks)])
            version.page_count = result.page_count
            version.warnings = result.warnings or None
            version.processing_status, version.error_code, version.error_message = "extracted", None, None
            action = "document.extracted"
        except ExtractionError as exc:
            db.rollback()
            version = db.get(DocumentVersion, version_id)
            version.processing_status, version.error_code, version.error_message = "failed", exc.code, exc.message
            action = "document.extraction_failed"
        except Exception:
            log.exception("Extraction crashed for version %s", version_id)
            db.rollback()
            version = db.get(DocumentVersion, version_id)
            version.processing_status = "failed"
            version.error_code, version.error_message = "extraction_failed", "Unexpected error while reading the file"
            action = "document.extraction_failed"
        _refresh_page_count(db, version.tender_id)
        log_activity(db, org_id=version.organization_id, actor_id=None, action=action, entity_type="document",
                     entity_id=version.document_id, tender_id=version.tender_id,
                     details={"errorCode": version.error_code})
        db.commit()


# ---------- delete ----------

def delete_document(db: Session, ctx: Ctx, storage: LocalStorage, document_id: uuid.UUID) -> None:
    """Soft delete. The file bytes and extracted text are removed (confidential data should not linger);
    requirements that cited this document keep their stored source text and are flagged source_removed."""
    doc = get_document(db, ctx, document_id)
    for v in db.scalars(select(DocumentVersion).where(DocumentVersion.document_id == doc.id)):
        storage.delete(v.storage_key)
        db.execute(delete(DocumentBlock).where(DocumentBlock.document_version_id == v.id))
    db.execute(update(Requirement).where(Requirement.source_document_id == doc.id).values(source_removed=True))
    doc.deleted_at = date.today()
    db.flush()
    _refresh_page_count(db, doc.tender_id)
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="document.deleted", entity_type="document",
                 entity_id=doc.id, tender_id=doc.tender_id, details={"name": doc.file_name})
    db.commit()
