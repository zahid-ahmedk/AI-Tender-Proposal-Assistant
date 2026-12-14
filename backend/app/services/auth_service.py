import re
import time
import uuid
from collections import defaultdict, deque

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import Ctx
from app.core.errors import AppError, Conflict, NotFound
from app.core.security import (DUMMY_HASH, create_access_token, hash_password, password_problem, verify_password)
from app.models import User, enums
from app.schemas.auth import (ChangePasswordRequest, LoginRequest, LoginResponse, UserCreate, UserList, UserOut,
                              UserUpdate)
from app.services.activity_service import log_activity

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# ---- throttle: failed sign-ins per email and per address inside a window. In memory, per process: it slows guessing
# on one server; a deployment with several workers would move this to the database or a cache.
WINDOW_S = 15 * 60
MAX_FAILURES_PER_EMAIL = 8
MAX_FAILURES_PER_ADDRESS = 40
_failures: dict[str, deque[float]] = defaultdict(deque)


def _recent(key: str, now: float) -> deque[float]:
    q = _failures[key]
    while q and now - q[0] > WINDOW_S:
        q.popleft()
    return q


def reset_throttle() -> None:
    _failures.clear()


def _check_throttle(email: str, address: str, now: float) -> None:
    if len(_recent(f"e:{email}", now)) >= MAX_FAILURES_PER_EMAIL or len(_recent(f"a:{address}", now)) >= MAX_FAILURES_PER_ADDRESS:
        raise AppError("too_many_attempts", "Too many failed sign-in attempts. Wait 15 minutes and try again.", 429)


def normalize_email(email: str) -> str:
    value = email.strip().lower()
    if not _EMAIL.match(value):
        raise AppError("validation_error", "Request validation failed", 422, [{"field": "email", "message": "is not a valid email address"}])
    return value


def to_user_out(u: User) -> UserOut:
    return UserOut(id=u.id, email=u.email, full_name=u.full_name, role=u.role, is_active=u.is_active, created_at=u.created_at)


def login(db: Session, data: LoginRequest, address: str) -> LoginResponse:
    email = data.email.strip().lower()
    now = time.monotonic()
    _check_throttle(email, address, now)
    user = db.scalar(select(User).where(User.email == email))
    # Same work and same message whether the email exists, the password is wrong, or the account is switched off.
    ok = verify_password(data.password, user.password_hash if user else DUMMY_HASH)
    if user is None or not ok or not user.is_active:
        _failures[f"e:{email}"].append(now)
        _failures[f"a:{address}"].append(now)
        raise AppError("invalid_credentials", "Email or password is incorrect.", 401)
    _failures.pop(f"e:{email}", None)
    token, expires_in = create_access_token(user.id)
    log_activity(db, org_id=user.organization_id, actor_id=user.id, action="auth.login", entity_type="user", entity_id=user.id)
    db.commit()
    return LoginResponse(access_token=token, expires_in=expires_in, user=to_user_out(user))


def _acting_user(db: Session, ctx: Ctx) -> User:
    user = db.get(User, ctx.user_id) if ctx.user_id else None
    if user is None:
        raise AppError("unauthorized", "No signed-in user", 401)
    return user


def me(db: Session, ctx: Ctx) -> UserOut:
    return to_user_out(_acting_user(db, ctx))


def change_password(db: Session, ctx: Ctx, data: ChangePasswordRequest) -> None:
    user = _acting_user(db, ctx)
    if not verify_password(data.current_password, user.password_hash):
        raise AppError("invalid_credentials", "Current password is incorrect.", 401)
    problem = password_problem(data.new_password, user.email)
    if problem:
        raise AppError("validation_error", "Request validation failed", 422, [{"field": "newPassword", "message": problem}])
    user.password_hash = hash_password(data.new_password)
    log_activity(db, org_id=ctx.org_id, actor_id=user.id, action="user.password_changed", entity_type="user", entity_id=user.id)
    db.commit()


# ---------------------------------------------------------------- user management (administrators)


def list_users(db: Session, ctx: Ctx) -> UserList:
    rows = db.scalars(select(User).where(User.organization_id == ctx.org_id).order_by(User.full_name, User.email)).all()
    return UserList(items=[to_user_out(u) for u in rows], total=len(rows))


def _get_user(db: Session, ctx: Ctx, user_id: uuid.UUID) -> User:
    user = db.scalar(select(User).where(User.id == user_id, User.organization_id == ctx.org_id))
    if user is None:
        raise NotFound("User")
    return user


def _active_admins(db: Session, ctx: Ctx) -> int:
    return db.scalar(select(func.count()).select_from(User).where(
        User.organization_id == ctx.org_id, User.role == "admin", User.is_active.is_(True))) or 0


def create_user(db: Session, ctx: Ctx, data: UserCreate) -> UserOut:
    email = normalize_email(data.email)
    problems = []
    if data.role not in enums.USER_ROLES:
        problems.append({"field": "role", "message": "must be admin, bid_manager, reviewer or viewer"})
    problem = password_problem(data.password, email)
    if problem:
        problems.append({"field": "password", "message": problem})
    if not data.full_name.strip():
        problems.append({"field": "fullName", "message": "cannot be empty"})
    if problems:
        raise AppError("validation_error", "Request validation failed", 422, problems)
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise Conflict("A user with this email address already exists.")
    user = User(organization_id=ctx.org_id, email=email, full_name=data.full_name.strip(), role=data.role,
                password_hash=hash_password(data.password), is_active=True)
    db.add(user)
    db.flush()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="user.created", entity_type="user", entity_id=user.id,
                 details={"role": user.role})
    db.commit()
    return to_user_out(user)


def update_user(db: Session, ctx: Ctx, user_id: uuid.UUID, data: UserUpdate) -> UserOut:
    user = _get_user(db, ctx, user_id)
    changes = data.model_dump(exclude_unset=True)
    problems = [{"field": k, "message": "cannot be null"} for k in ("full_name", "role", "is_active") if k in changes and changes[k] is None]
    if changes.get("role") is not None and changes["role"] not in enums.USER_ROLES:
        problems.append({"field": "role", "message": "must be admin, bid_manager, reviewer or viewer"})
    if changes.get("password") is not None:
        problem = password_problem(changes["password"], user.email)
        if problem:
            problems.append({"field": "password", "message": problem})
    if "full_name" in changes and changes["full_name"] is not None and not changes["full_name"].strip():
        problems.append({"field": "fullName", "message": "cannot be empty"})
    if problems:
        raise AppError("validation_error", "Request validation failed", 422, problems)

    losing_admin = user.role == "admin" and user.is_active and (
        changes.get("is_active") is False or (changes.get("role") is not None and changes["role"] != "admin"))
    if losing_admin and _active_admins(db, ctx) <= 1:
        raise Conflict("This is the only active administrator. Make someone else an administrator first.")
    if changes.get("is_active") is False and user.id == ctx.user_id:
        raise Conflict("You cannot deactivate your own account.")

    if changes.get("full_name") is not None:
        user.full_name = changes["full_name"].strip()
    if changes.get("role") is not None:
        user.role = changes["role"]
    if changes.get("is_active") is not None:
        user.is_active = changes["is_active"]
    if changes.get("password") is not None:
        user.password_hash = hash_password(changes["password"])
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="user.updated", entity_type="user", entity_id=user.id,
                 details={"fields": sorted(k for k in changes if k != "password") + (["password"] if "password" in changes else [])})
    db.commit()
    return to_user_out(user)
