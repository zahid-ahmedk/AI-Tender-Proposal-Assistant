import uuid

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, get_storage, require_manager
from app.db.session import get_db
from app.schemas.tender import Stage, TenderCreate, TenderList, TenderOut, TenderUpdate
from app.services import tender_service as svc

router = APIRouter(prefix="/tenders", tags=["tenders"])


@router.post("", response_model=TenderOut, response_model_by_alias=True, status_code=201)
def create_tender(body: TenderCreate, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db)):
    return svc.to_out(db, svc.create_tender(db, ctx, body))


@router.get("", response_model=TenderList, response_model_by_alias=True)
def list_tenders(
    stage: Stage | None = None,
    q: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    ctx: Ctx = Depends(get_ctx),
    db: Session = Depends(get_db),
):
    rows, total = svc.list_tenders(db, ctx, stage=stage, q=q, limit=limit, offset=offset)
    return TenderList(items=[svc.to_out(db, t) for t in rows], total=total)


@router.get("/{tender_id}", response_model=TenderOut, response_model_by_alias=True)
def get_tender(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.to_out(db, svc.get_tender(db, ctx, tender_id))


@router.patch("/{tender_id}", response_model=TenderOut, response_model_by_alias=True)
def patch_tender(tender_id: uuid.UUID, body: TenderUpdate, ctx: Ctx = Depends(require_manager),
                 db: Session = Depends(get_db)):
    return svc.to_out(db, svc.update_tender(db, ctx, tender_id, body))


@router.delete("/{tender_id}", status_code=204)
def delete_tender(tender_id: uuid.UUID, ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db),
                  storage=Depends(get_storage)):
    svc.delete_tender(db, ctx, storage, tender_id)
    return Response(status_code=204)
