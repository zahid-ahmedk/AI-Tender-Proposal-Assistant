import uuid
from dataclasses import dataclass

from fastapi import Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.db.session import get_db
from app.models import Organization


@dataclass
class Ctx:
    org_id: uuid.UUID
    user_id: uuid.UUID | None


def _parse_uuid(value: str, header: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError:
        raise AppError("validation_error", f"{header} must be a UUID", 422)


def get_ctx(
    db: Session = Depends(get_db),
    x_org_id: str | None = Header(default=None),
    x_user_id: str | None = Header(default=None),
) -> Ctx:
    """Dev-only auth stub. Replaced by JWT auth before production; every query still filters by ctx.org_id."""
    settings = get_settings()
    if not settings.dev_auth_stub:
        raise AppError("forbidden", "Authentication is required", 403)
    org_id = _parse_uuid(x_org_id, "X-Org-Id") if x_org_id else settings.default_org_id
    if db.get(Organization, org_id) is None:
        db.add(Organization(id=org_id, name="Dev Organization", slug=f"dev-{org_id.hex[:8]}"))
        db.commit()
    return Ctx(org_id=org_id, user_id=_parse_uuid(x_user_id, "X-User-Id") if x_user_id else None)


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
