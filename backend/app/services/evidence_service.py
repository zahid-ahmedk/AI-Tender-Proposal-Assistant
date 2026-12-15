"""The company evidence library: documents a bid team keeps to prove it meets requirements."""
import hashlib
import logging
import uuid
from datetime import date
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import Ctx
from app.core.config import get_settings
from app.core.errors import AppError, NotFound
from app.models import EvidenceBlock, EvidenceDocument
from app.models.enums import EVIDENCE_TYPES
from app.schemas.evidence import EvidenceOut, EvidenceUpdate
from app.services.activity_service import log_activity
from app.services.document_service import CHUNK
from app.services.extraction_service import extract_document
from app.services.extraction_types import ExtractionError
from app.services.storage_service import LocalStorage
from app.utils.files import MIME_TYPES, FileRejected, kind_for, sanitize_filename, validate_content

log = logging.getLogger("tenderiq.evidence")
MAX_EVIDENCE_DOCUMENTS = 300
_REJECT_STATUS = {"file_too_large": 413, "unsupported_file_type": 415}


def to_out(db: Session, docs: list[EvidenceDocument]) -> list[EvidenceOut]:
    if not docs:
        return []
    counts = dict(db.execute(select(EvidenceBlock.evidence_document_id, func.count()).where(
        EvidenceBlock.evidence_document_id.in_([d.id for d in docs])).group_by(EvidenceBlock.evidence_document_id)).all())
    today = date.today()
    return [EvidenceOut(
        id=d.id, title=d.title, evidence_type=d.evidence_type, file_name=d.file_name, kind=d.kind, size=d.size_bytes,
        pages=d.page_count, processing_status=d.processing_status, error_code=d.error_code,
        error_message=d.error_message, warnings=d.warnings or [], block_count=counts.get(d.id, 0),
        valid_until=d.valid_until, expired=bool(d.valid_until and d.valid_until < today), notes=d.notes,
        uploaded_at=d.created_at) for d in docs]


def _active(ctx: Ctx):
    return (EvidenceDocument.organization_id == ctx.org_id, EvidenceDocument.deleted_at.is_(None))


def list_evidence(db: Session, ctx: Ctx) -> list[EvidenceOut]:
    docs = db.scalars(select(EvidenceDocument).where(*_active(ctx)).order_by(EvidenceDocument.created_at)).all()
    return to_out(db, list(docs))


def get_evidence(db: Session, ctx: Ctx, evidence_id: uuid.UUID) -> EvidenceDocument:
    doc = db.scalar(select(EvidenceDocument).where(EvidenceDocument.id == evidence_id, *_active(ctx)))
    if doc is None:
        raise NotFound("Evidence document")
    return doc


def _parse_valid_until(value: str | None) -> date | None:
    if value is None or not value.strip():
        return None
    try:
        return date.fromisoformat(value.strip())
    except ValueError:
        raise AppError("validation_error", "validUntil must be a date like 2027-06-30", 422,
                       [{"field": "validUntil", "message": "invalid date"}])


def ingest_evidence(db: Session, ctx: Ctx, upload: UploadFile, storage: LocalStorage, *, title: str,
                    evidence_type: str, valid_until: str | None, notes: str) -> EvidenceDocument:
    settings = get_settings()
    if evidence_type not in EVIDENCE_TYPES:
        raise AppError("validation_error", "Unknown evidence type", 422, [{"field": "evidenceType", "message": "unknown"}])
    expires = _parse_valid_until(valid_until)
    name = sanitize_filename(upload.filename)
    tmp = storage.tmp_path()
    try:
        kind = kind_for(name)
        count = db.scalar(select(func.count()).select_from(EvidenceDocument).where(*_active(ctx))) or 0
        if count >= MAX_EVIDENCE_DOCUMENTS:
            raise FileRejected("file_limit_exceeded", f"The library can hold at most {MAX_EVIDENCE_DOCUMENTS} documents")
        digest, size = hashlib.sha256(), 0
        max_bytes = settings.max_upload_mb * 1024 * 1024
        with open(tmp, "wb") as out:
            while chunk := upload.file.read(CHUNK):
                size += len(chunk)
                if size > max_bytes:
                    raise FileRejected("file_too_large", f"File is larger than {settings.max_upload_mb} MB")
                digest.update(chunk)
                out.write(chunk)
        if size == 0:
            raise FileRejected("validation_error", "File is empty")
        validate_content(kind, tmp)
        sha = digest.hexdigest()
        dup = db.scalar(select(EvidenceDocument.title).where(*_active(ctx), EvidenceDocument.sha256 == sha).limit(1))
        if dup:
            raise FileRejected("conflict", f"Duplicate of '{dup}' already in the library")
        key = storage.new_key(ctx.org_id, "evidence", "." + kind)
        storage.commit(tmp, key)
    except FileRejected as rej:
        raise AppError(rej.code, rej.message, _REJECT_STATUS.get(rej.code, 409 if rej.code == "conflict" else 422))
    finally:
        tmp.unlink(missing_ok=True)

    doc = EvidenceDocument(
        organization_id=ctx.org_id, title=(title or "").strip()[:300] or Path(name).stem[:300], evidence_type=evidence_type,
        file_name=name, kind=kind, storage_key=key, mime_type=MIME_TYPES[kind], size_bytes=size, sha256=sha,
        processing_status="uploaded", valid_until=expires, notes=(notes or "").strip()[:5000], uploaded_by=ctx.user_id)
    db.add(doc)
    db.flush()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="evidence.uploaded", entity_type="evidence",
                 entity_id=doc.id, details={"name": name, "type": evidence_type})
    db.commit()
    return doc


def process_evidence(session_factory, storage: LocalStorage, evidence_id: uuid.UUID) -> None:
    """Background text extraction. Never raises: failures are recorded on the document."""
    with session_factory() as db:
        doc = db.get(EvidenceDocument, evidence_id)
        if doc is None or doc.deleted_at is not None:
            return
        doc.processing_status = "extracting"
        db.commit()
        try:
            result = extract_document(doc.kind, storage.path(doc.storage_key))
            db.execute(delete(EvidenceBlock).where(EvidenceBlock.evidence_document_id == doc.id))
            db.add_all([EvidenceBlock(
                organization_id=doc.organization_id, evidence_document_id=doc.id, block_index=i,
                block_type=b.block_type, page_number=b.page_number, section_ref=b.section_ref,
                sheet_name=b.sheet_name, row_number=b.row_number, text=b.text, meta=b.meta)
                for i, b in enumerate(result.blocks)])
            doc.page_count, doc.warnings = result.page_count, result.warnings or None
            doc.processing_status, doc.error_code, doc.error_message = "extracted", None, None
        except ExtractionError as exc:
            db.rollback()
            doc = db.get(EvidenceDocument, evidence_id)
            doc.processing_status, doc.error_code, doc.error_message = "failed", exc.code, exc.message
        except Exception:
            log.exception("Evidence extraction crashed for %s", evidence_id)
            db.rollback()
            doc = db.get(EvidenceDocument, evidence_id)
            doc.processing_status, doc.error_code = "failed", "extraction_failed"
            doc.error_message = "Unexpected error while reading the file"
        db.commit()


def update_evidence(db: Session, ctx: Ctx, evidence_id: uuid.UUID, data: EvidenceUpdate) -> EvidenceOut:
    doc = get_evidence(db, ctx, evidence_id)
    changes = data.model_dump(exclude_unset=True)
    if "title" in changes and changes["title"] is not None:
        doc.title = changes["title"].strip()
    if changes.get("evidence_type"):
        doc.evidence_type = changes["evidence_type"]
    if "valid_until" in changes:
        doc.valid_until = changes["valid_until"]
    if "notes" in changes and changes["notes"] is not None:
        doc.notes = changes["notes"].strip()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="evidence.updated", entity_type="evidence",
                 entity_id=doc.id, details={"fields": sorted(changes)})
    db.commit()
    return to_out(db, [doc])[0]


def delete_evidence(db: Session, ctx: Ctx, storage: LocalStorage, evidence_id: uuid.UUID) -> None:
    """Soft delete. The file and its extracted text are removed. Past assessments keep the short quotes they stored."""
    doc = get_evidence(db, ctx, evidence_id)
    storage.delete(doc.storage_key)
    db.execute(delete(EvidenceBlock).where(EvidenceBlock.evidence_document_id == doc.id))
    doc.deleted_at = date.today()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="evidence.deleted", entity_type="evidence",
                 entity_id=doc.id, details={"name": doc.file_name})
    db.commit()
