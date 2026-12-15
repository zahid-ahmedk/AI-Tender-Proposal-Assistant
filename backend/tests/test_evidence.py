import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.models import EvidenceBlock, EvidenceDocument
from tests.conftest import ORG_A, ORG_B
from tests.samples import generate_samples as gen


@pytest.fixture()
def pdf_bytes(tmp_path):
    def make(*lines):
        return gen.make_text_pdf(tmp_path / f"{uuid.uuid4().hex}.pdf", [list(lines)]).read_bytes()
    return make


def upload(client, data, name="iso.pdf", headers=ORG_A, **form):
    return client.post("/api/evidence", files={"file": (name, data, "application/octet-stream")}, data=form, headers=headers)


def test_upload_extracts_text_and_lists_it(client, pdf_bytes):
    r = upload(client, pdf_bytes("ISO 27001 certificate", "Scope: information security management"),
               title="ISO 27001", evidenceType="certificate", validUntil="2099-06-30", notes="Issued by BSI")
    assert r.status_code == 201, r.text
    item = client.get("/api/evidence", headers=ORG_A).json()["items"][0]  # background extraction has finished
    assert item["title"] == "ISO 27001" and item["evidenceType"] == "certificate" and item["notes"] == "Issued by BSI"
    assert item["processingStatus"] == "extracted" and item["blockCount"] >= 1 and item["pages"] == 1
    assert item["validUntil"] == "2099-06-30" and item["expired"] is False
    assert "storageKey" not in item and "sha256" not in item


def test_title_defaults_to_the_file_name_and_expiry_is_flagged(client, pdf_bytes):
    past = (date.today() - timedelta(days=3)).isoformat()
    upload(client, pdf_bytes("Old certificate"), name="Fire safety.pdf", validUntil=past)
    item = client.get("/api/evidence", headers=ORG_A).json()["items"][0]
    assert item["title"] == "Fire safety" and item["expired"] is True


@pytest.mark.parametrize("name,data,form,status,code", [
    ("notes.txt", b"hello", {}, 415, "unsupported_file_type"),
    ("fake.pdf", b"this is not a pdf", {}, 415, "unsupported_file_type"),
    ("empty.pdf", b"", {}, 422, "validation_error"),
    ("a.pdf", None, {"evidenceType": "banana"}, 422, "validation_error"),
    ("a.pdf", None, {"validUntil": "next year"}, 422, "validation_error"),
])
def test_bad_uploads_are_refused_and_nothing_is_stored(client, pdf_bytes, name, data, form, status, code):
    r = upload(client, data if data is not None else pdf_bytes("x certificate"), name=name, **form)
    assert r.status_code == status and r.json()["error"]["code"] == code, r.text
    assert client.get("/api/evidence", headers=ORG_A).json()["total"] == 0


def test_duplicate_file_is_refused(client, pdf_bytes):
    data = pdf_bytes("Same certificate")
    assert upload(client, data).status_code == 201
    r = upload(client, data, name="copy.pdf")
    assert r.status_code == 409 and r.json()["error"]["code"] == "conflict"


def test_update_and_delete(client, pdf_bytes):
    ev = upload(client, pdf_bytes("Policy text about quality")).json()
    r = client.patch(f"/api/evidence/{ev['id']}", json={"title": "Quality policy", "evidenceType": "policy",
                                                       "validUntil": "2099-01-01", "notes": "v3"}, headers=ORG_A)
    assert r.status_code == 200 and r.json()["title"] == "Quality policy" and r.json()["evidenceType"] == "policy"
    assert client.patch(f"/api/evidence/{ev['id']}", json={"validUntil": None}, headers=ORG_A).json()["validUntil"] is None
    assert client.patch(f"/api/evidence/{ev['id']}", json={"title": ""}, headers=ORG_A).status_code == 422

    with client.session_factory() as db:
        key = db.get(EvidenceDocument, uuid.UUID(ev["id"])).storage_key
    assert client.storage.path(key).exists()
    assert client.delete(f"/api/evidence/{ev['id']}", headers=ORG_A).status_code == 204
    assert not client.storage.path(key).exists()  # the confidential file does not linger
    with client.session_factory() as db:
        assert db.scalars(select(EvidenceBlock)).first() is None
    assert client.get("/api/evidence", headers=ORG_A).json()["total"] == 0
    assert client.delete(f"/api/evidence/{ev['id']}", headers=ORG_A).status_code == 404
    # the same file can be uploaded again after deletion
    assert upload(client, pdf_bytes("Policy text about quality")).status_code == 201


def test_organisations_cannot_see_or_change_each_others_evidence(client, pdf_bytes):
    ev = upload(client, pdf_bytes("Secret certificate")).json()
    assert client.get("/api/evidence", headers=ORG_B).json()["total"] == 0
    assert client.patch(f"/api/evidence/{ev['id']}", json={"title": "x"}, headers=ORG_B).status_code == 404
    assert client.delete(f"/api/evidence/{ev['id']}", headers=ORG_B).status_code == 404
    assert upload(client, pdf_bytes("Secret certificate"), headers=ORG_B).status_code == 201  # same bytes, other org


def test_unreadable_file_is_marked_failed(client, tmp_path):
    blank = gen.make_blank_pdf(tmp_path / "blank.pdf").read_bytes()
    assert upload(client, blank, name="scan.pdf").status_code == 201
    item = client.get("/api/evidence", headers=ORG_A).json()["items"][0]
    assert item["processingStatus"] == "failed" and item["errorCode"]
