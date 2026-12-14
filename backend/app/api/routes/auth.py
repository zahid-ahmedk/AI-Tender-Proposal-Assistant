from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx
from app.db.session import get_db
from app.schemas.auth import ChangePasswordRequest, LoginRequest, LoginResponse, UserOut
from app.services import auth_service as svc

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse, response_model_by_alias=True)
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    return svc.login(db, body, request.client.host if request.client else "unknown")


@router.get("/me", response_model=UserOut, response_model_by_alias=True)
def me(ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.me(db, ctx)


@router.post("/change-password", status_code=204)
def change_password(body: ChangePasswordRequest, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    svc.change_password(db, ctx, body)
    return Response(status_code=204)
