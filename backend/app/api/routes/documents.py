import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, Query, Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, get_session_factory, get_storage, require_manager
from app.core.config import get_settings
from app.core.errors import AppError, NotFound
from app.db.session import get_db
from app.models import DocumentBlock
from app.schemas.document import BlockList, BlockOut, DocumentList, UploadResponse
from app.services import document_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["documents"])


@router.post("/tenders/{tender_id}/documents", response_model=UploadResponse)
def upload_documents(
    tender_id: uuid.UUID,
    background: BackgroundTasks,
    files: list[UploadFile] = File(...),
    ctx: Ctx = Depends(require_manager),
    db: Session = Depends(get_db),
    storage=Depends(get_storage),
    session_factory=Depends(get_session_factory),
):
    """Always 200 with a per-file outcome. Extraction runs in the background; poll GET documents for status."""
    tender = get_tender(db, ctx, tender_id)
    limit = get_settings().max_files_per_tender
    if len(files) > limit:
        raise AppError("validation_error", f"At most {limit} files per request", 422)
    results, version_ids = svc.ingest_files(db, ctx, tender, files, storage)
    for version_id in version_ids:
        background.add_task(svc.process_version, session_factory, storage, version_id)
    return UploadResponse(results=results)


@router.get("/tenders/{tender_id}/documents", response_model=DocumentList)
def list_documents(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    items = svc.list_documents(db, ctx, get_tender(db, ctx, tender_id))
    return DocumentList(items=items, total=len(items))


@router.delete("/documents/{document_id}", status_code=204)
def delete_document(document_id: uuid.UUID, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db),
                    storage=Depends(get_storage)):
    svc.delete_document(db, ctx, storage, document_id)
    return Response(status_code=204)


@router.get("/tenders/{tender_id}/documents/{document_id}/blocks", response_model=BlockList)
def list_blocks(
    tender_id: uuid.UUID,
    document_id: uuid.UUID,
    page_number: int | None = Query(default=None, alias="pageNumber", ge=1),
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    ctx: Ctx = Depends(get_ctx),
    db: Session = Depends(get_db),
):
    """The extracted text with its page/section/sheet position: how to check what was read from a file."""
    get_tender(db, ctx, tender_id)
    doc = svc.get_document(db, ctx, document_id)
    if doc.tender_id != tender_id:
        raise NotFound("Document")
    version = svc.latest_version(db, doc.id)
    cond = [DocumentBlock.document_version_id == version.id, DocumentBlock.organization_id == ctx.org_id]
    if page_number is not None:
        cond.append(DocumentBlock.page_number == page_number)
    total = db.scalar(select(func.count()).select_from(DocumentBlock).where(*cond)) or 0
    rows = db.scalars(select(DocumentBlock).where(*cond).order_by(DocumentBlock.block_index)
                      .limit(limit).offset(offset)).all()
    return BlockList(items=[BlockOut.model_validate(r) for r in rows], total=total)
