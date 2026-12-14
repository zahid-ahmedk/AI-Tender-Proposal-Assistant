import uuid
from dataclasses import dataclass

from fastapi import Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.db.session import get_db
from app.core.security import read_access_token
from app.models import Organization, User


@dataclass
class Ctx:
    org_id: uuid.UUID
    user_id: uuid.UUID | None
    role: str = "admin"  # the dev stub acts as an administrator; real logins carry the user's own role


def _parse_uuid(value: str, header: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError:
        raise AppError("validation_error", f"{header} must be a UUID", 422)


def get_ctx(
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None),
    x_org_id: str | None = Header(default=None),
    x_user_id: str | None = Header(default=None),
) -> Ctx:
    """Who is calling. A bearer token always wins and is never silently replaced by the dev stub: a bad token is a 401.
    Without a token, the dev stub (X-Org-Id / X-User-Id headers) applies only while DEV_AUTH_STUB is on."""
    if authorization:
        scheme, _, token = authorization.partition(" ")
        user_id = read_access_token(token.strip()) if scheme.lower() == "bearer" else None
        user = db.get(User, user_id) if user_id else None
        if user is None or not user.is_active:
            raise AppError("unauthorized", "Your session has expired or is not valid. Please sign in again.", 401)
        return Ctx(org_id=user.organization_id, user_id=user.id, role=user.role)
    settings = get_settings()
    if not settings.dev_auth_stub:
        raise AppError("unauthorized", "Authentication is required", 401)
    org_id = _parse_uuid(x_org_id, "X-Org-Id") if x_org_id else settings.default_org_id
    if db.get(Organization, org_id) is None:
        db.add(Organization(id=org_id, name="Dev Organization", slug=f"dev-{org_id.hex[:8]}"))
        db.commit()
    return Ctx(org_id=org_id, user_id=_parse_uuid(x_user_id, "X-User-Id") if x_user_id else None)


def _require(*roles: str):
    def check(ctx: Ctx = Depends(get_ctx)) -> Ctx:
        if ctx.role not in roles:
            raise AppError("forbidden", "Your role does not allow this action.", 403)
        return ctx
    return check


# Viewers read. Reviewers also edit review work (requirements, checklist, clarifications). Bid managers also
# create and delete tenders, upload documents, run analysis, manage deadlines and sign off. Admins also manage users.
require_editor = _require("admin", "bid_manager", "reviewer")
require_manager = _require("admin", "bid_manager")
require_admin = _require("admin")


def get_storage():
    from app.services.storage_service import LocalStorage
    return LocalStorage(get_settings().storage_dir)


def get_session_factory():
    """Background tasks open their own session; tests override this."""
    from app.db.session import SessionLocal
    return SessionLocal


def get_llm_client():
    from app.services.llm.factory import build_llm_client
    return build_llm_client(get_settings())
