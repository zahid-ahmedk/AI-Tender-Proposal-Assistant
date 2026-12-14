import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, require_editor
from app.db.session import get_db
from app.schemas.requirement import RequirementList, RequirementOut, RequirementUpdate, Status
from app.services import requirement_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["requirements"])


@router.get("/tenders/{tender_id}/requirements", response_model=RequirementList)
def list_requirements(
    tender_id: uuid.UUID,
    category: str | None = Query(default=None, description="Technical, Security, Legal or Commercial"),
    status: Status | None = None,
    mandatory: bool | None = None,
    q: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=500, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    ctx: Ctx = Depends(get_ctx),
    db: Session = Depends(get_db),
):
    return svc.list_requirements(db, ctx, get_tender(db, ctx, tender_id), category=category, status=status,
                                 mandatory=mandatory, q=q, limit=limit, offset=offset)


@router.patch("/requirements/{requirement_id}", response_model=RequirementOut)
def patch_requirement(requirement_id: uuid.UUID, body: RequirementUpdate, ctx: Ctx = Depends(require_editor),
                      db: Session = Depends(get_db)):
    return svc.update_requirement(db, ctx, requirement_id, body)
