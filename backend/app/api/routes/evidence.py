import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Response, UploadFile
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, get_session_factory, get_storage, require_manager
from app.db.session import get_db
from app.schemas.evidence import EvidenceList, EvidenceOut, EvidenceUpdate
from app.services import evidence_service as svc

router = APIRouter(tags=["evidence"])


@router.get("/evidence", response_model=EvidenceList)
def list_evidence(ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    items = svc.list_evidence(db, ctx)
    return EvidenceList(items=items, total=len(items))


@router.post("/evidence", response_model=EvidenceOut, status_code=201)
def upload_evidence(
    background: BackgroundTasks,
    file: UploadFile = File(...),
    title: str = Form(default=""),
    evidence_type: str = Form(default="other", alias="evidenceType"),
    valid_until: str | None = Form(default=None, alias="validUntil"),
    notes: str = Form(default=""),
    ctx: Ctx = Depends(require_manager),
    db: Session = Depends(get_db),
    storage=Depends(get_storage),
    session_factory=Depends(get_session_factory),
):
    """One file per request. Text extraction runs in the background; poll GET /evidence for the status."""
    doc = svc.ingest_evidence(db, ctx, file, storage, title=title, evidence_type=evidence_type,
                              valid_until=valid_until, notes=notes)
    background.add_task(svc.process_evidence, session_factory, storage, doc.id)
    return svc.to_out(db, [doc])[0]


@router.patch("/evidence/{evidence_id}", response_model=EvidenceOut)
def update_evidence(evidence_id: uuid.UUID, body: EvidenceUpdate, ctx: Ctx = Depends(require_manager),
                    db: Session = Depends(get_db)):
    return svc.update_evidence(db, ctx, evidence_id, body)


@router.delete("/evidence/{evidence_id}", status_code=204)
def delete_evidence(evidence_id: uuid.UUID, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db),
                    storage=Depends(get_storage)):
    svc.delete_evidence(db, ctx, storage, evidence_id)
    return Response(status_code=204)
