import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx
from app.db.session import get_db
from app.schemas.workflow import ReviewList
from app.services import workflow_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["reviews"])


@router.get("/tenders/{tender_id}/reviews", response_model=ReviewList)
def reviews(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.list_reviews(db, ctx, get_tender(db, ctx, tender_id))
