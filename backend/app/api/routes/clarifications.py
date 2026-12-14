import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, require_editor, require_manager
from app.db.session import get_db
from app.schemas.workflow import ClarificationCreate, ClarificationList, ClarificationOut, ClarificationUpdate
from app.services import workflow_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["clarifications"])


@router.get("/tenders/{tender_id}/clarifications", response_model=ClarificationList)
def list_clarifications(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.list_clarifications(db, ctx, get_tender(db, ctx, tender_id))


@router.post("/tenders/{tender_id}/clarifications", response_model=ClarificationOut, status_code=201)
def create_clarification(tender_id: uuid.UUID, body: ClarificationCreate, ctx: Ctx = Depends(require_editor),
                         db: Session = Depends(get_db)):
    return svc.create_clarification(db, ctx, get_tender(db, ctx, tender_id), body)


@router.patch("/clarifications/{clarification_id}", response_model=ClarificationOut, response_model_by_alias=True)
def update_clarification(clarification_id: uuid.UUID, body: ClarificationUpdate, ctx: Ctx = Depends(require_editor),
                         db: Session = Depends(get_db)):
    return svc.update_clarification(db, ctx, clarification_id, body)


@router.delete("/clarifications/{clarification_id}", status_code=204)
def delete_clarification(clarification_id: uuid.UUID, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db)):
    svc.delete_clarification(db, ctx, clarification_id)
    return Response(status_code=204)
