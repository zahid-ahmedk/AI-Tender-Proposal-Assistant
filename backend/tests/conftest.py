import os

os.environ["DATABASE_URL"] = "sqlite://"  # set before app imports; tests never touch PostgreSQL
os.environ["DEV_AUTH_STUB"] = "true"
os.environ["LLM_PROVIDER"] = "fake"  # tests must never depend on a developer's .env or call a real provider

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.db.base import Base
from app.api.deps import get_llm_client, get_session_factory, get_storage
from app.services.llm.fake import FakeLLM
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
    holder = type("Holder", (), {"client": FakeLLM()})()
    app.dependency_overrides[get_llm_client] = lambda: holder.client
    get_settings().llm_retry_backoff_s = 0
    with TestClient(app, raise_server_exceptions=False) as c:
        c.session_factory, c.storage, c.llm = Session, storage, holder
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


class ScriptedLLM:
    """Returns canned answers in order (the last one repeats). An Exception instance is raised instead."""

    name, model = "scripted", "scripted-1"

    def __init__(self, *responses, external: bool = False):
        self.responses, self.external, self.calls = list(responses), external, []

    def complete_json(self, *, system: str, user: str) -> str:
        self.calls.append({"system": system, "user": user})
        r = self.responses[min(len(self.calls), len(self.responses)) - 1]
        r = r(user) if callable(r) else r
        if isinstance(r, Exception):
            raise r
        return r
