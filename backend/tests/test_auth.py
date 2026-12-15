import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import (create_access_token, hash_password, password_problem, read_access_token, verify_password)
from app.models import ActivityLog, Organization, User
from app.services import auth_service
from tests.conftest import ORG_A, ORG_B

ORG_A_ID = uuid.UUID(ORG_A["X-Org-Id"])
ORG_B_ID = uuid.UUID(ORG_B["X-Org-Id"])
PASSWORD = "correct horse battery"


@pytest.fixture(autouse=True)
def _fresh_throttle():
    auth_service.reset_throttle()
    yield
    auth_service.reset_throttle()


def add_user(client, role="viewer", org=ORG_A_ID, email=None, password=PASSWORD, active=True, name="Test User") -> User:
    with client.session_factory() as db:
        if db.get(Organization, org) is None:
            db.add(Organization(id=org, name="Org", slug=f"org-{org.hex[:8]}"))
            db.flush()
        u = User(organization_id=org, email=email or f"{uuid.uuid4().hex[:8]}@example.com", full_name=name, role=role,
                 password_hash=hash_password(password) if password else None, is_active=active)
        db.add(u)
        db.commit()
        return u


def login(client, user: User, password=PASSWORD):
    return client.post("/api/auth/login", json={"email": user.email, "password": password})


def bearer(client, user: User) -> dict:
    r = login(client, user)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['accessToken']}"}


# ---------------------------------------------------------------- primitives


def test_passwords_are_salted_and_verified():
    a, b = hash_password(PASSWORD), hash_password(PASSWORD)
    assert a != b and a.startswith("scrypt$") and PASSWORD not in a
    assert verify_password(PASSWORD, a) and not verify_password("wrong password!", a)
    assert not verify_password(PASSWORD, None) and not verify_password(PASSWORD, "garbage")


@pytest.mark.parametrize("password,email,bad", [
    ("short", "", True), ("a" * 129, "", True), ("aaaaaaaaaaaa", "", True),
    ("me@example.com", "me@example.com", True), (PASSWORD, "me@example.com", False), ("x" * 8 + "wxyz", "", False),
])
def test_password_rules(password, email, bad):
    assert (password_problem(password, email) is not None) is bad


def test_tokens_round_trip_and_reject_forgeries():
    uid = uuid.uuid4()
    token, expires_in = create_access_token(uid)
    assert read_access_token(token) == uid and expires_in == get_settings().access_token_minutes * 60
    assert read_access_token(token + "x") is None
    assert read_access_token("not a token") is None
    forged = jwt.encode({"sub": str(uid), "iss": "tenderiq", "exp": datetime.now(timezone.utc) + timedelta(hours=1)}, "another-secret-entirely-0123456789", algorithm="HS256")
    assert read_access_token(forged) is None
    none_alg = jwt.encode({"sub": str(uid), "iss": "tenderiq", "exp": datetime.now(timezone.utc) + timedelta(hours=1)}, None, algorithm="none")
    assert read_access_token(none_alg) is None
    expired, _ = create_access_token(uid, now=datetime.now(timezone.utc) - timedelta(days=2))
    assert read_access_token(expired) is None


# ---------------------------------------------------------------- login


def test_login_returns_token_and_user_without_secrets(client):
    u = add_user(client, "reviewer", name="Rita Reviewer")
    r = login(client, u)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["tokenType"] == "bearer" and body["expiresIn"] > 0
    assert body["user"] == {"id": str(u.id), "email": u.email, "fullName": "Rita Reviewer", "role": "reviewer",
                            "isActive": True, "createdAt": body["user"]["createdAt"]}
    assert "password" not in r.text.lower() and "scrypt" not in r.text
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['accessToken']}"}).json()["id"] == str(u.id)


def test_email_is_case_insensitive_on_login(client):
    u = add_user(client, email="rita@example.com")
    assert client.post("/api/auth/login", json={"email": "  Rita@Example.COM ", "password": PASSWORD}).status_code == 200


def test_failures_look_identical_whatever_the_reason(client):
    u = add_user(client, email="a@example.com")
    off = add_user(client, email="off@example.com", active=False)
    nopw = add_user(client, email="nopw@example.com", password=None)
    answers = {
        (r.status_code, r.json()["error"]["code"], r.json()["error"]["message"])
        for r in (
            client.post("/api/auth/login", json={"email": "ghost@example.com", "password": PASSWORD}),
            login(client, u, "wrong password"),
            login(client, off),
            login(client, nopw),
        )
    }
    assert answers == {(401, "invalid_credentials", "Email or password is incorrect.")}


def test_repeated_failures_lock_the_email_then_clear_on_success_elsewhere(client):
    u = add_user(client, email="lock@example.com")
    for _ in range(auth_service.MAX_FAILURES_PER_EMAIL):
        assert login(client, u, "wrong password").status_code == 401
    r = login(client, u)  # even the right password is refused while locked
    assert r.status_code == 429 and r.json()["error"]["code"] == "too_many_attempts"
    other = add_user(client, email="free@example.com")
    assert login(client, other).status_code == 200


def test_login_is_written_to_the_activity_log(client):
    u = add_user(client)
    login(client, u)
    with client.session_factory() as db:
        assert "auth.login" in set(db.scalars(select(ActivityLog.action)))


# ---------------------------------------------------------------- tokens on requests


def test_token_scopes_requests_to_the_users_organisation(client):
    a = add_user(client, "admin", org=ORG_A_ID)
    b = add_user(client, "admin", org=ORG_B_ID)
    ta, tb = bearer(client, a), bearer(client, b)
    made = client.post("/api/tenders", headers=ta, json={"title": "Mine", "issuingAuthority": "X", "sector": "Construction"})
    assert made.status_code == 201, made.text
    assert [t["title"] for t in client.get("/api/tenders", headers=ta).json()["items"]] == ["Mine"]
    assert client.get("/api/tenders", headers=tb).json()["items"] == []
    assert client.get(f"/api/tenders/{made.json()['id']}", headers=tb).status_code == 404


def test_token_wins_over_the_stub_headers(client):
    a = add_user(client, "admin", org=ORG_A_ID)
    client.post("/api/tenders", headers=ORG_B, json={"title": "Theirs", "issuingAuthority": "X", "sector": "S"})
    headers = {**bearer(client, a), **ORG_B}  # a spoofed org header must not move a signed-in user
    assert client.get("/api/tenders", headers=headers).json()["items"] == []


@pytest.mark.parametrize("header", ["Bearer nonsense", "Bearer ", "Basic abc", "Token abc", "bearer"])
def test_bad_tokens_are_401_and_never_fall_back_to_the_stub(client, header):
    r = client.get("/api/tenders", headers={"Authorization": header, **ORG_A})
    assert r.status_code == 401 and r.json()["error"]["code"] == "unauthorized"


def test_deactivating_a_user_cuts_off_their_existing_token(client):
    admin = add_user(client, "admin")
    worker = add_user(client, "reviewer")
    token = bearer(client, worker)
    assert client.get("/api/tenders", headers=token).status_code == 200
    r = client.patch(f"/api/users/{worker.id}", headers=bearer(client, admin), json={"isActive": False})
    assert r.status_code == 200
    assert client.get("/api/tenders", headers=token).status_code == 401


def test_a_role_change_applies_to_the_next_request(client):
    admin = add_user(client, "admin")
    worker = add_user(client, "bid_manager")
    token = bearer(client, worker)
    body = {"title": "T", "issuingAuthority": "X", "sector": "S"}
    assert client.post("/api/tenders", headers=token, json=body).status_code == 201
    client.patch(f"/api/users/{worker.id}", headers=bearer(client, admin), json={"role": "viewer"})
    assert client.post("/api/tenders", headers=token, json=body).status_code == 403


def test_without_a_token_the_stub_applies_only_while_enabled(client, monkeypatch):
    assert client.get("/api/tenders", headers=ORG_A).status_code == 200
    monkeypatch.setattr(get_settings(), "dev_auth_stub", False)
    r = client.get("/api/tenders", headers=ORG_A)
    assert r.status_code == 401 and r.json()["error"]["code"] == "unauthorized"
    assert client.get("/health").status_code == 200
    u = add_user(client)
    assert client.get("/api/tenders", headers=bearer(client, u)).status_code == 200  # real logins still work


def test_production_needs_a_real_secret():
    from app.core.config import Settings
    with pytest.raises(ValueError):
        Settings(app_env="production", dev_auth_stub=False)
    with pytest.raises(ValueError):
        Settings(app_env="production", dev_auth_stub=False, auth_secret="too-short")
    Settings(app_env="production", dev_auth_stub=False, auth_secret="x" * 40)


# ---------------------------------------------------------------- roles

ANY = uuid.UUID(int=7)
T = f"/api/tenders/{ANY}"
# (method, url, lowest role that may do it). Unknown ids: an allowed role gets 404 or 422, a refused role gets 403.
MATRIX = [
    ("GET", "/api/tenders", "viewer"), ("GET", f"{T}/requirements", "viewer"), ("GET", f"{T}/checklist", "viewer"),
    ("GET", f"{T}/clarifications", "viewer"), ("GET", f"{T}/deadlines", "viewer"), ("GET", f"{T}/reviews", "viewer"),
    ("GET", "/api/users", "viewer"), ("GET", "/api/evidence", "viewer"), ("GET", f"{T}/assessment", "viewer"),
    ("PATCH", f"/api/requirements/{ANY}", "reviewer"), ("POST", f"{T}/checklist", "reviewer"),
    ("PATCH", f"/api/checklist-items/{ANY}", "reviewer"), ("DELETE", f"/api/checklist-items/{ANY}", "reviewer"),
    ("PATCH", f"/api/missing-documents/{ANY}", "reviewer"), ("POST", f"{T}/clarifications", "reviewer"),
    ("PATCH", f"/api/clarifications/{ANY}", "reviewer"), ("PATCH", f"/api/deadlines/{ANY}", "reviewer"),
    ("POST", "/api/tenders", "bid_manager"), ("PATCH", T, "bid_manager"), ("DELETE", T, "bid_manager"),
    ("POST", f"{T}/documents", "bid_manager"), ("DELETE", f"/api/documents/{ANY}", "bid_manager"),
    ("POST", f"{T}/analyze", "bid_manager"), ("DELETE", f"/api/clarifications/{ANY}", "bid_manager"),
    ("POST", f"{T}/deadlines", "bid_manager"), ("DELETE", f"/api/deadlines/{ANY}", "bid_manager"),
    ("POST", f"{T}/reviews/sign-off", "bid_manager"), ("DELETE", f"{T}/reviews/sign-off", "bid_manager"),
    ("POST", "/api/evidence", "bid_manager"), ("PATCH", f"/api/evidence/{ANY}", "bid_manager"),
    ("DELETE", f"/api/evidence/{ANY}", "bid_manager"), ("POST", f"{T}/assess", "bid_manager"),
    ("POST", "/api/users", "admin"), ("PATCH", f"/api/users/{ANY}", "admin"),
]
RANK = {"viewer": 0, "reviewer": 1, "bid_manager": 2, "admin": 3}


@pytest.mark.parametrize("method,url,lowest", MATRIX)
def test_role_matrix(client, method, url, lowest):
    for role in RANK:
        headers = bearer(client, add_user(client, role))
        r = client.request(method, url, headers=headers, json={})
        refused = r.status_code == 403
        assert refused == (RANK[role] < RANK[lowest]), f"{role} {method} {url} -> {r.status_code}"
        if refused:
            assert r.json()["error"]["code"] == "forbidden"


def test_every_write_route_is_in_the_matrix(client):
    """A new endpoint without a role decision should fail here rather than ship open to viewers."""
    import re
    from app.main import app

    def shape(path: str) -> str:  # "/api/tenders/{tender_id}/x" and "/api/tenders/<uuid>/x" both become ".../ID/x"
        return re.sub(r"\{[^}]+\}", "ID", path).replace(str(ANY), "ID")

    in_matrix = {(m, shape(u)) for m, u, _ in MATRIX}
    paths = app.openapi()["paths"]
    writes = {(m.upper(), shape(path)) for path, ops in paths.items() for m in ops
              if m.upper() in {"POST", "PATCH", "PUT", "DELETE"} and not path.startswith("/api/auth")}
    assert len(writes) >= 20, "the route listing came back empty; this test would prove nothing"
    assert sorted(writes - in_matrix) == []
    assert sorted(in_matrix - writes - {(m, shape(u)) for m, u, _ in MATRIX if m == "GET"}) == []  # no stale entries


# ---------------------------------------------------------------- user management


def test_admin_creates_users_who_can_sign_in(client):
    admin = add_user(client, "admin")
    r = client.post("/api/users", headers=bearer(client, admin), json={
        "email": " New.Person@Example.com ", "fullName": " New Person ", "role": "reviewer", "password": "a long password"})
    assert r.status_code == 201, r.text
    assert r.json()["email"] == "new.person@example.com" and r.json()["fullName"] == "New Person"
    assert "password" not in r.text.lower() or "passwordHash" not in r.text
    assert client.post("/api/auth/login", json={"email": "new.person@example.com", "password": "a long password"}).status_code == 200
    with client.session_factory() as db:
        assert "user.created" in set(db.scalars(select(ActivityLog.action)))


@pytest.mark.parametrize("body,field", [
    ({"email": "nope", "fullName": "A", "password": PASSWORD}, "email"),
    ({"email": "a@b.co", "fullName": "A", "password": "short"}, "password"),
    ({"email": "a@b.co", "fullName": "A", "role": "boss", "password": PASSWORD}, "role"),
    ({"email": "a@b.co", "fullName": "   ", "password": PASSWORD}, "fullName"),
])
def test_user_creation_validation(client, body, field):
    admin = add_user(client, "admin")
    r = client.post("/api/users", headers=bearer(client, admin), json=body)
    assert r.status_code == 422 and field in {d["field"] for d in r.json()["error"]["details"]}


def test_duplicate_email_is_a_conflict_even_across_organisations(client):
    admin = add_user(client, "admin")
    other = add_user(client, "viewer", org=ORG_B_ID, email="taken@example.com")
    r = client.post("/api/users", headers=bearer(client, admin), json={"email": "TAKEN@example.com", "fullName": "X", "password": PASSWORD})
    assert r.status_code == 409 and r.json()["error"]["code"] == "conflict"


def test_users_list_is_the_own_organisation_only_and_never_includes_hashes(client):
    mine = add_user(client, "viewer", name="Mine")
    add_user(client, "viewer", org=ORG_B_ID, name="Theirs")
    r = client.get("/api/users", headers=bearer(client, mine))
    assert [u["fullName"] for u in r.json()["items"]] == ["Mine"]
    assert "scrypt" not in r.text and "passwordHash" not in r.text


def test_admin_edits_and_resets_passwords(client):
    admin, worker = add_user(client, "admin"), add_user(client, "viewer", email="w@example.com")
    h = bearer(client, admin)
    r = client.patch(f"/api/users/{worker.id}", headers=h, json={"fullName": "Wanda", "role": "reviewer", "password": "brand new secret"})
    assert r.status_code == 200 and (r.json()["fullName"], r.json()["role"]) == ("Wanda", "reviewer")
    assert login(client, worker).status_code == 401
    assert client.post("/api/auth/login", json={"email": "w@example.com", "password": "brand new secret"}).status_code == 200
    for bad in ({"role": "boss"}, {"password": "short"}, {"fullName": " "}, {"isActive": None}):
        assert client.patch(f"/api/users/{worker.id}", headers=h, json=bad).status_code == 422
    assert client.patch(f"/api/users/{uuid.uuid4()}", headers=h, json={"fullName": "x"}).status_code == 404
    foreign = add_user(client, "viewer", org=ORG_B_ID)
    assert client.patch(f"/api/users/{foreign.id}", headers=h, json={"fullName": "x"}).status_code == 404


def test_the_last_administrator_cannot_be_removed(client):
    only = add_user(client, "admin")
    h = bearer(client, only)
    for body in ({"role": "viewer"}, {"isActive": False}):
        r = client.patch(f"/api/users/{only.id}", headers=h, json=body)
        assert r.status_code == 409, body
    second = add_user(client, "admin")
    assert client.patch(f"/api/users/{second.id}", headers=h, json={"role": "reviewer"}).status_code == 200
    assert client.patch(f"/api/users/{only.id}", headers=h, json={"role": "viewer"}).status_code == 409


def test_an_admin_cannot_deactivate_themselves(client):
    a, b = add_user(client, "admin"), add_user(client, "admin")
    r = client.patch(f"/api/users/{a.id}", headers=bearer(client, a), json={"isActive": False})
    assert r.status_code == 409 and "own account" in r.json()["error"]["message"]


# ---------------------------------------------------------------- own password


def test_change_password(client):
    u = add_user(client, email="me@example.com")
    h = bearer(client, u)
    assert client.post("/api/auth/change-password", headers=h, json={"currentPassword": "wrong one", "newPassword": "another long one"}).status_code == 401
    r = client.post("/api/auth/change-password", headers=h, json={"currentPassword": PASSWORD, "newPassword": "short"})
    assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == "newPassword"
    assert client.post("/api/auth/change-password", headers=h, json={"currentPassword": PASSWORD, "newPassword": "another long one"}).status_code == 204
    assert login(client, u).status_code == 401
    assert client.post("/api/auth/login", json={"email": "me@example.com", "password": "another long one"}).status_code == 200


def test_me_needs_a_real_user(client):
    assert client.get("/api/auth/me", headers=ORG_A).status_code == 401  # the dev stub has no user behind it


# ---------------------------------------------------------------- sign-off records the real person


def test_sign_off_is_recorded_against_the_signed_in_user(client):
    manager = add_user(client, "bid_manager")
    h = bearer(client, manager)
    t = client.post("/api/tenders", headers=h, json={"title": "T", "issuingAuthority": "X", "sector": "S"}).json()
    r = client.post(f"/api/tenders/{t['id']}/reviews/sign-off", headers=h, json={"openItems": 0})
    assert r.status_code == 201 and r.json()["assigneeId"] == str(manager.id)


# ---------------------------------------------------------------- command line


def test_cli_creates_the_first_admin_once(client, monkeypatch):
    from app import cli
    monkeypatch.setattr(cli, "SessionLocal", client.session_factory)
    assert "created" in cli.create_admin("Boss@Example.com", "The Boss", password=PASSWORD)
    assert "already exists" in cli.create_admin("boss@example.com", "Again", password=PASSWORD)
    r = client.post("/api/auth/login", json={"email": "boss@example.com", "password": PASSWORD})
    assert r.status_code == 200 and r.json()["user"]["role"] == "admin"
    assert "changed" in cli.reset_password("boss@example.com", password="a different secret")
    assert client.post("/api/auth/login", json={"email": "boss@example.com", "password": "a different secret"}).status_code == 200
    assert "No user" in cli.reset_password("ghost@example.com", password=PASSWORD)
