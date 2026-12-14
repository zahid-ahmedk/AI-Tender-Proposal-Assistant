import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, require_admin
from app.db.session import get_db
from app.schemas.auth import UserCreate, UserList, UserOut, UserUpdate
from app.services import auth_service as svc

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", response_model=UserList, response_model_by_alias=True)
def list_users(ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    """Everyone in the organisation can see the team (owners and reviewers are picked from it)."""
    return svc.list_users(db, ctx)


@router.post("", response_model=UserOut, response_model_by_alias=True, status_code=201)
def create_user(body: UserCreate, ctx: Ctx = Depends(require_admin), db: Session = Depends(get_db)):
    return svc.create_user(db, ctx, body)


@router.patch("/{user_id}", response_model=UserOut, response_model_by_alias=True)
def update_user(user_id: uuid.UUID, body: UserUpdate, ctx: Ctx = Depends(require_admin), db: Session = Depends(get_db)):
    return svc.update_user(db, ctx, user_id, body)
