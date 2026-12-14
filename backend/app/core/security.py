"""Password hashing and access tokens. Nothing here touches the database or FastAPI.

Passwords use scrypt from the standard library (memory-hard, salted). Tokens are standard signed JWTs (PyJWT).
"""
import base64
import hashlib
import hmac
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app.core.config import get_settings

_N, _R, _P = 2**14, 8, 1  # scrypt cost: ~16 MiB, tens of milliseconds
MIN_PASSWORD_LENGTH = 10
MAX_PASSWORD_LENGTH = 128
ISSUER = "tenderiq"


def password_problem(password: str, email: str = "") -> str | None:
    """Why a password is not acceptable, or None. Length matters more than character rules."""
    if len(password) < MIN_PASSWORD_LENGTH:
        return f"must be at least {MIN_PASSWORD_LENGTH} characters"
    if len(password) > MAX_PASSWORD_LENGTH:
        return f"must be at most {MAX_PASSWORD_LENGTH} characters"
    if email and password.strip().lower() == email.strip().lower():
        return "must not be the same as the email address"
    if len(set(password)) < 4:
        return "is too repetitive"
    return None


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    return f"scrypt${_N}${_R}${_P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        scheme, n, r, p, salt, digest = stored.split("$")
        if scheme != "scrypt":
            return False
        expected = base64.b64decode(digest)
        actual = hashlib.scrypt(password.encode("utf-8"), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p),
                                dklen=len(expected))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(actual, expected)


# Checked when the email is unknown, so that "no such user" takes as long as "wrong password".
DUMMY_HASH = hash_password("not-a-real-password")


def _secret() -> str:
    secret = get_settings().auth_secret
    return secret.get_secret_value() if secret else "dev-only-insecure-secret-do-not-use-in-production"


def create_access_token(user_id: uuid.UUID, now: datetime | None = None) -> tuple[str, int]:
    """Returns (token, seconds until it expires). The token carries only who the user is: role and organisation are
    read from the database on every request, so a deactivation or role change takes effect immediately."""
    minutes = get_settings().access_token_minutes
    issued = now or datetime.now(timezone.utc)
    claims = {"sub": str(user_id), "iss": ISSUER, "iat": issued, "exp": issued + timedelta(minutes=minutes)}
    return jwt.encode(claims, _secret(), algorithm="HS256"), minutes * 60


def read_access_token(token: str) -> uuid.UUID | None:
    """The user id inside a valid, unexpired token; None for anything else (forged, expired, malformed)."""
    try:
        claims = jwt.decode(token, _secret(), algorithms=["HS256"], issuer=ISSUER, options={"require": ["exp", "sub", "iss"]})
        return uuid.UUID(str(claims["sub"]))
    except (jwt.PyJWTError, ValueError):
        return None
