import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx
from app.db.session import get_db
from app.schemas.workflow import ClarificationCreate, ClarificationList, ClarificationOut
from app.services import workflow_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["clarifications"])


@router.get("/tenders/{tender_id}/clarifications", response_model=ClarificationList)
def list_clarifications(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.list_clarifications(db, ctx, get_tender(db, ctx, tender_id))


@router.post("/tenders/{tender_id}/clarifications", response_model=ClarificationOut, status_code=201)
def create_clarification(tender_id: uuid.UUID, body: ClarificationCreate, ctx: Ctx = Depends(get_ctx),
                         db: Session = Depends(get_db)):
    return svc.create_clarification(db, ctx, get_tender(db, ctx, tender_id), body)
