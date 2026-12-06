import os

os.environ["DATABASE_URL"] = "sqlite://"  # set before app imports; tests never touch PostgreSQL
os.environ["DEV_AUTH_STUB"] = "true"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.api.deps import get_session_factory, get_storage
from app.db.session import get_db
from app.services.storage_service import LocalStorage
from app.main import app
from app import models as _models  # noqa: F401  (register tables)


@pytest.fixture()
def client(tmp_path):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _):
        dbapi_conn.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    Session = sessionmaker(engine, expire_on_commit=False)

    def _get_db():
        with Session() as db:
            yield db

    storage = LocalStorage(tmp_path / "storage")
    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_session_factory] = lambda: Session
    app.dependency_overrides[get_storage] = lambda: storage
    with TestClient(app, raise_server_exceptions=False) as c:
        c.session_factory, c.storage = Session, storage
        yield c
    app.dependency_overrides.clear()


ORG_A = {"X-Org-Id": "11111111-1111-1111-1111-111111111111"}
ORG_B = {"X-Org-Id": "22222222-2222-2222-2222-222222222222"}

VALID = {
    "title": "Riyadh Metro Package 4",
    "issuingAuthority": "Royal Commission",
    "sector": "Infrastructure",
    "refNumber": "RFP-2026-014",
    "contractValue": 1200000,
    "deadlineDate": "2027-02-01",
}


@pytest.fixture()
def tender_id(client):
    return client.post("/api/tenders", json=VALID, headers=ORG_A).json()["id"]
