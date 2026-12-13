import uuid

import pytest
from sqlalchemy import select

from app.models import ActivityLog, User
from tests.conftest import ORG_A, ORG_B
from tests.samples import generate_samples as gen

SAMPLE = gen.SAMPLES_DIR / "sample_tender_for_analysis.pdf"
ORG_A_ID = uuid.UUID(ORG_A["X-Org-Id"])


def run_analysis(client, tender_id):
    r = client.post(f"/api/tenders/{tender_id}/analyze", json={}, headers=ORG_A)
    assert r.status_code == 202, r.text


@pytest.fixture()
def analysed(client, tender_id):
    client.post(f"/api/tenders/{tender_id}/documents",
                files=[("files", ("RFP.pdf", SAMPLE.read_bytes(), "application/octet-stream"))], headers=ORG_A)
    run_analysis(client, tender_id)
    return tender_id


def checklist(client, tid):
    return client.get(f"/api/tenders/{tid}/checklist", headers=ORG_A).json()


def make_user(client) -> uuid.UUID:
    with client.session_factory() as db:
        u = User(organization_id=ORG_A_ID, email=f"{uuid.uuid4().hex[:8]}@example.com", full_name="Reviewer", role="admin")
        db.add(u)
        db.commit()
        return u.id


def test_edit_checklist_item_status_owner_note(client, analysed):
    items = checklist(client, analysed)["items"]
    assert items, "the sample tender should produce checklist items"
    item = items[0]
    owner = make_user(client)

    r = client.patch(f"/api/checklist-items/{item['id']}",
                     json={"status": "in_progress", "ownerId": str(owner), "note": "Waiting for finance"}, headers=ORG_A)
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["status"], body["ownerId"], body["note"]) == ("in_progress", str(owner), "Waiting for finance")
    assert body["name"] == item["name"] and body["group"] == item["group"]  # untouched fields stay

    again = next(i for i in checklist(client, analysed)["items"] if i["id"] == item["id"])
    assert again["status"] == "in_progress" and again["note"] == "Waiting for finance"

    # clearing the owner is allowed (explicit null); leaving it out changes nothing
    assert client.patch(f"/api/checklist-items/{item['id']}", json={"note": "x"}, headers=ORG_A).json()["ownerId"] == str(owner)
    assert client.patch(f"/api/checklist-items/{item['id']}", json={"ownerId": None}, headers=ORG_A).json()["ownerId"] is None
    with client.session_factory() as db:
        assert "checklist.updated" in [a.action for a in db.scalars(select(ActivityLog))]


def test_checklist_edit_validation_and_isolation(client, analysed):
    item = checklist(client, analysed)["items"][0]
    url = f"/api/checklist-items/{item['id']}"
    bad_status = client.patch(url, json={"status": "done"}, headers=ORG_A)
    assert bad_status.status_code == 422 and bad_status.json()["error"]["details"][0]["field"] == "status"
    stranger = client.patch(url, json={"ownerId": str(uuid.uuid4())}, headers=ORG_A)
    assert stranger.status_code == 422 and stranger.json()["error"]["details"][0]["field"] == "ownerId"
    assert client.patch(url, json={"note": None}, headers=ORG_A).status_code == 422
    assert client.patch(url, json={"status": "ready"}, headers=ORG_B).status_code == 404  # other organisation
    assert client.patch(f"/api/checklist-items/{uuid.uuid4()}", json={"status": "ready"}, headers=ORG_A).status_code == 404
    assert next(i for i in checklist(client, analysed)["items"] if i["id"] == item["id"])["status"] == item["status"]


def test_add_and_remove_manual_item(client, analysed):
    r = client.post(f"/api/tenders/{analysed}/checklist", json={"name": "  Board resolution ", "group": "Company & Qualification"},
                    headers=ORG_A)
    assert r.status_code == 201, r.text
    created = r.json()
    assert (created["name"], created["source"], created["status"], created["group"]) == (
        "Board resolution", "manual", "missing", "Company & Qualification")
    assert any(i["id"] == created["id"] for i in checklist(client, analysed)["items"])

    bad = client.post(f"/api/tenders/{analysed}/checklist", json={"name": "x", "group": "Nonsense"}, headers=ORG_A)
    assert bad.status_code == 422 and bad.json()["error"]["details"][0]["field"] == "group"
    assert client.post(f"/api/tenders/{analysed}/checklist", json={"name": "x", "group": "Technical"}, headers=ORG_B).status_code == 404

    assert client.delete(f"/api/checklist-items/{created['id']}", headers=ORG_B).status_code == 404
    assert client.delete(f"/api/checklist-items/{created['id']}", headers=ORG_A).status_code == 204
    assert all(i["id"] != created["id"] for i in checklist(client, analysed)["items"])
    assert client.delete(f"/api/checklist-items/{created['id']}", headers=ORG_A).status_code == 404


def test_only_manual_items_can_be_removed(client, analysed):
    detected = next(i for i in checklist(client, analysed)["items"] if i["source"] != "manual")
    r = client.delete(f"/api/checklist-items/{detected['id']}", headers=ORG_A)
    assert r.status_code == 409 and r.json()["error"]["code"] == "conflict"
    assert any(i["id"] == detected["id"] for i in checklist(client, analysed)["items"])


def test_resolve_and_reopen_referenced_document(client, analysed):
    refs = checklist(client, analysed)["referencedDocuments"]
    if not refs:
        pytest.skip("the sample tender refers to no other documents")
    ref = refs[0]
    url = f"/api/missing-documents/{ref['id']}"
    r = client.patch(url, json={"resolved": True}, headers=ORG_A)
    assert r.status_code == 200 and r.json()["resolved"] is True and r.json()["reviewStatus"] == "resolved"
    assert client.patch(url, json={"resolved": True}, headers=ORG_B).status_code == 404
    assert client.patch(url, json={"resolved": False}, headers=ORG_A).json()["resolved"] is False
    assert client.patch(url, json={}, headers=ORG_A).json()["resolved"] is False  # nothing sent, nothing changes


def test_rerun_keeps_what_a_person_edited(client, analysed):
    items = checklist(client, analysed)["items"]
    edited = next(i for i in items if i["source"] != "manual")
    client.patch(f"/api/checklist-items/{edited['id']}", json={"status": "ready", "note": "Signed copy on file"}, headers=ORG_A)
    manual = client.post(f"/api/tenders/{analysed}/checklist", json={"name": "Extra form", "group": "Technical"}, headers=ORG_A).json()
    refs = checklist(client, analysed)["referencedDocuments"]
    if refs:
        client.patch(f"/api/missing-documents/{refs[0]['id']}", json={"resolved": True}, headers=ORG_A)

    run_analysis(client, analysed)

    after = {i["id"]: i for i in checklist(client, analysed)["items"]}
    assert after[edited["id"]]["status"] == "ready" and after[edited["id"]]["note"] == "Signed copy on file"
    assert manual["id"] in after
    if refs:
        assert any(r["id"] == refs[0]["id"] and r["resolved"] for r in checklist(client, analysed)["referencedDocuments"])


def test_edits_to_a_deleted_tenders_items_are_refused(client, analysed):
    item = checklist(client, analysed)["items"][0]
    assert client.delete(f"/api/tenders/{analysed}", headers=ORG_A).status_code == 204
    assert client.patch(f"/api/checklist-items/{item['id']}", json={"status": "ready"}, headers=ORG_A).status_code == 404
