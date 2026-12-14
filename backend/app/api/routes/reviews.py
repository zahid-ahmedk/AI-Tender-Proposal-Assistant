import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, require_manager
from app.db.session import get_db
from app.schemas.workflow import ReviewAssignmentOut, ReviewList, SignOffCreate
from app.services import workflow_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["reviews"])


@router.get("/tenders/{tender_id}/reviews", response_model=ReviewList)
def reviews(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.list_reviews(db, ctx, get_tender(db, ctx, tender_id))


@router.post("/tenders/{tender_id}/reviews/sign-off", response_model=ReviewAssignmentOut, response_model_by_alias=True,
             status_code=201)
def sign_off(tender_id: uuid.UUID, body: SignOffCreate, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db)):
    return svc.sign_off_tender(db, ctx, get_tender(db, ctx, tender_id), body)


@router.delete("/tenders/{tender_id}/reviews/sign-off", status_code=204)
def revoke_sign_off(tender_id: uuid.UUID, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db)):
    svc.revoke_sign_off(db, ctx, get_tender(db, ctx, tender_id))
    return Response(status_code=204)
