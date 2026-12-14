import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, require_editor, require_manager
from app.db.session import get_db
from app.schemas.workflow import DeadlineCreate, DeadlineResponse, DeadlineUpdate, MilestoneOut
from app.services import workflow_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["deadlines"])


@router.get("/tenders/{tender_id}/deadlines", response_model=DeadlineResponse)
def deadlines(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.get_deadlines(db, ctx, get_tender(db, ctx, tender_id))


@router.post("/tenders/{tender_id}/deadlines", response_model=MilestoneOut, response_model_by_alias=True, status_code=201)
def create_deadline(tender_id: uuid.UUID, body: DeadlineCreate, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db)):
    return svc.create_deadline(db, ctx, get_tender(db, ctx, tender_id), body)


@router.patch("/deadlines/{deadline_id}", response_model=MilestoneOut, response_model_by_alias=True)
def update_deadline(deadline_id: uuid.UUID, body: DeadlineUpdate, ctx: Ctx = Depends(require_editor), db: Session = Depends(get_db)):
    return svc.update_deadline(db, ctx, deadline_id, body)


@router.delete("/deadlines/{deadline_id}", status_code=204)
def delete_deadline(deadline_id: uuid.UUID, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db)):
    svc.delete_deadline(db, ctx, deadline_id)
    return Response(status_code=204)
