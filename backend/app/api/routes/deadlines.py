import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx
from app.db.session import get_db
from app.schemas.workflow import DeadlineResponse
from app.services import workflow_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["deadlines"])


@router.get("/tenders/{tender_id}/deadlines", response_model=DeadlineResponse)
def deadlines(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.get_deadlines(db, ctx, get_tender(db, ctx, tender_id))
