import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx
from app.db.session import get_db
from app.schemas.workflow import ChecklistResponse, MissingDocumentList
from app.services import workflow_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["checklist"])


@router.get("/tenders/{tender_id}/checklist", response_model=ChecklistResponse)
def checklist(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.get_checklist(db, ctx, get_tender(db, ctx, tender_id))


@router.get("/tenders/{tender_id}/missing-documents", response_model=MissingDocumentList)
def missing_documents(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.list_missing(db, ctx, get_tender(db, ctx, tender_id))
