import uuid
from datetime import date

import pytest
from sqlalchemy import select

from app.models import ActivityLog, Deadline, User
from tests.conftest import ORG_A, ORG_B
from tests.samples import generate_samples as gen

SAMPLE = gen.SAMPLES_DIR / "sample_tender_for_analysis.pdf"
ORG_A_ID = uuid.UUID(ORG_A["X-Org-Id"])


@pytest.fixture()
def analysed(client, tender_id):
    client.post(f"/api/tenders/{tender_id}/documents",
                files=[("files", ("RFP.pdf", SAMPLE.read_bytes(), "application/octet-stream"))], headers=ORG_A)
    assert client.post(f"/api/tenders/{tender_id}/analyze", json={}, headers=ORG_A).status_code == 202
    return tender_id


def make_user(client) -> uuid.UUID:
    with client.session_factory() as db:
        u = User(organization_id=ORG_A_ID, email=f"{uuid.uuid4().hex[:8]}@example.com", full_name="Reviewer", role="admin")
        db.add(u)
        db.commit()
        return u.id


def new_clarification(client, tid, question="Which form applies?"):
    r = client.post(f"/api/tenders/{tid}/clarifications", json={"question": question}, headers=ORG_A)
    assert r.status_code == 201, r.text
    return r.json()


def clarifications(client, tid):
    return client.get(f"/api/tenders/{tid}/clarifications", headers=ORG_A).json()["items"]


# ---------------------------------------------------------------- clarifications


def test_edit_clarification_fields(client, tender_id):
    c = new_clarification(client, tender_id)
    owner = make_user(client)
    r = client.patch(f"/api/clarifications/{c['id']}", headers=ORG_A, json={
        "question": "  Which form applies to JV bidders? ", "category": "Legal", "priority": "high",
        "ownerId": str(owner), "response": "Use form 7."})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["question"] == "Which form applies to JV bidders?"
    assert (body["category"], body["priority"], body["ownerId"], body["response"]) == ("Legal", "High", str(owner), "Use form 7.")
    assert body["status"] == "draft"  # editing text never moves the status
    r = client.patch(f"/api/clarifications/{c['id']}", headers=ORG_A, json={"ownerId": None})
    assert r.json()["ownerId"] is None


def test_clarification_status_stamps_dates_like_the_screen(client, tender_id):
    c = new_clarification(client, tender_id)
    cid = c["id"]
    sub = client.patch(f"/api/clarifications/{cid}", headers=ORG_A, json={"status": "submitted"}).json()
    assert sub["submittedAt"] and sub["answeredAt"] is None
    ans = client.patch(f"/api/clarifications/{cid}", headers=ORG_A, json={"status": "answered", "response": "Yes"}).json()
    assert ans["answeredAt"] and ans["submittedAt"].rstrip("Z") == sub["submittedAt"].rstrip("Z")  # SQLite drops the zone on re-read
    closed = client.patch(f"/api/clarifications/{cid}", headers=ORG_A, json={"status": "closed"}).json()
    assert closed["answeredAt"].rstrip("Z") == ans["answeredAt"].rstrip("Z")
    back = client.patch(f"/api/clarifications/{cid}", headers=ORG_A, json={"status": "draft"}).json()
    assert back["submittedAt"] is None and back["answeredAt"] is None


@pytest.mark.parametrize("body", [
    {"status": "sent"}, {"category": "Finance"}, {"priority": "urgent"}, {"question": "   "}, {"question": None},
    {"status": None}, {"ownerId": "00000000-0000-0000-0000-000000000001"}, {"response": "x" * 8001},
])
def test_clarification_edit_validation(client, tender_id, body):
    c = new_clarification(client, tender_id)
    r = client.patch(f"/api/clarifications/{c['id']}", headers=ORG_A, json=body)
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "validation_error"
    assert clarifications(client, tender_id)[0]["question"] == c["question"]  # nothing half-applied


def test_clarification_edits_are_org_scoped(client, tender_id):
    c = new_clarification(client, tender_id)
    assert client.patch(f"/api/clarifications/{c['id']}", headers=ORG_B, json={"response": "x"}).status_code == 404
    assert client.delete(f"/api/clarifications/{c['id']}", headers=ORG_B).status_code == 404
    assert client.patch(f"/api/clarifications/{uuid.uuid4()}", headers=ORG_A, json={"response": "x"}).status_code == 404


def test_only_drafts_can_be_deleted(client, tender_id):
    draft = new_clarification(client, tender_id, "Draft question")
    sent = new_clarification(client, tender_id, "Sent question")
    client.patch(f"/api/clarifications/{sent['id']}", headers=ORG_A, json={"status": "submitted"})
    assert client.delete(f"/api/clarifications/{draft['id']}", headers=ORG_A).status_code == 204
    r = client.delete(f"/api/clarifications/{sent['id']}", headers=ORG_A)
    assert r.status_code == 409 and r.json()["error"]["code"] == "conflict"
    assert [c["id"] for c in clarifications(client, tender_id)] == [sent["id"]]
    with client.session_factory() as db:
        actions = set(db.scalars(select(ActivityLog.action)))
    assert {"clarification.updated", "clarification.deleted"} <= actions


def test_rerun_keeps_edited_and_sent_clarifications(client, analysed):
    mine = new_clarification(client, analysed, "A question I wrote")
    client.patch(f"/api/clarifications/{mine['id']}", headers=ORG_A, json={"status": "submitted", "response": "pending"})
    ai_draft = next(c for c in clarifications(client, analysed) if c["createdByAi"])
    owner = make_user(client)
    client.patch(f"/api/clarifications/{ai_draft['id']}", headers=ORG_A, json={"ownerId": str(owner)})
    assert client.post(f"/api/tenders/{analysed}/analyze", json={}, headers=ORG_A).status_code == 202
    after = {c["id"]: c for c in clarifications(client, analysed)}
    assert after[mine["id"]]["status"] == "submitted" and after[mine["id"]]["response"] == "pending"
    assert after[ai_draft["id"]]["ownerId"] == str(owner)


# ---------------------------------------------------------------- deadlines


def milestones(client, tid):
    return client.get(f"/api/tenders/{tid}/deadlines", headers=ORG_A).json()["items"]


def test_add_edit_tick_and_remove_milestone(client, tender_id):
    r = client.post(f"/api/tenders/{tender_id}/deadlines", headers=ORG_A,
                    json={"kind": "site_visit", "label": " Site visit ", "date": "2027-02-10"})
    assert r.status_code == 201, r.text
    m = r.json()
    assert (m["kind"], m["label"], m["date"], m["done"], m["source"]) == ("site_visit", "Site visit", "2027-02-10", False, "manual")
    r = client.patch(f"/api/deadlines/{m['id']}", headers=ORG_A, json={"done": True, "date": "2027-02-12", "label": "Site visit (moved)"})
    assert r.status_code == 200 and r.json()["done"] is True and r.json()["date"] == "2027-02-12"
    assert milestones(client, tender_id)[0]["label"] == "Site visit (moved)"
    assert client.delete(f"/api/deadlines/{m['id']}", headers=ORG_A).status_code == 204
    assert milestones(client, tender_id) == []


@pytest.mark.parametrize("body", [
    {"kind": "submission", "label": "x", "date": "2027-02-10"},
    {"kind": "party", "label": "x", "date": "2027-02-10"},
    {"label": "", "date": "2027-02-10"},
    {"label": "x", "date": "10/02/2027"},
    {"label": "x"},
])
def test_milestone_create_validation(client, tender_id, body):
    r = client.post(f"/api/tenders/{tender_id}/deadlines", headers=ORG_A, json=body)
    assert r.status_code == 422, r.text
    assert milestones(client, tender_id) == []


def test_milestone_edit_validation_and_isolation(client, tender_id):
    m = client.post(f"/api/tenders/{tender_id}/deadlines", headers=ORG_A, json={"label": "x", "date": "2027-02-10"}).json()
    for body in ({"date": None}, {"done": None}, {"label": ""}):
        assert client.patch(f"/api/deadlines/{m['id']}", headers=ORG_A, json=body).status_code == 422
    assert client.patch(f"/api/deadlines/{m['id']}", headers=ORG_B, json={"done": True}).status_code == 404
    assert client.delete(f"/api/deadlines/{m['id']}", headers=ORG_B).status_code == 404
    assert client.post(f"/api/tenders/{tender_id}/deadlines", headers=ORG_B, json={"label": "x", "date": "2027-02-10"}).status_code == 404


def test_submission_row_is_not_editable_as_a_milestone(client, tender_id):
    with client.session_factory() as db:
        d = Deadline(organization_id=ORG_A_ID, tender_id=uuid.UUID(tender_id), kind="submission", label="Submission",
                     due_date=date(2027, 3, 1), source="detected")
        db.add(d)
        db.commit()
        did = d.id
    assert client.patch(f"/api/deadlines/{did}", headers=ORG_A, json={"done": True}).status_code == 404
    assert client.delete(f"/api/deadlines/{did}", headers=ORG_A).status_code == 404


def test_rerun_keeps_a_detected_milestone_a_person_edited(client, analysed):
    with client.session_factory() as db:
        keep = Deadline(organization_id=ORG_A_ID, tender_id=uuid.UUID(analysed), kind="site_visit", label="Detected visit",
                        due_date=date(2027, 2, 1), source="detected", done=False)
        untouched = Deadline(organization_id=ORG_A_ID, tender_id=uuid.UUID(analysed), kind="addendum", label="Detected addendum",
                             due_date=date(2027, 2, 2), source="detected", done=False)
        db.add_all([keep, untouched])
        db.commit()
        keep_id, untouched_id = str(keep.id), str(untouched.id)
    r = client.patch(f"/api/deadlines/{keep_id}", headers=ORG_A, json={"date": "2027-02-05"})
    assert r.json()["source"] == "manual"
    assert client.post(f"/api/tenders/{analysed}/analyze", json={}, headers=ORG_A).status_code == 202
    ids = {m["id"]: m for m in milestones(client, analysed)}
    assert ids[keep_id]["date"] == "2027-02-05"
    assert untouched_id not in ids  # untouched AI output is replaced by the rerun


# ---------------------------------------------------------------- sign-off


def reviews(client, tid):
    return client.get(f"/api/tenders/{tid}/reviews", headers=ORG_A).json()["items"]


def test_sign_off_needs_a_note_when_items_are_open(client, tender_id):
    r = client.post(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A, json={"openItems": 3, "note": "  "})
    assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == "note"
    assert reviews(client, tender_id) == []
    r = client.post(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A, json={"openItems": 3, "note": "Client allowed late forms"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert (body["kind"], body["status"], body["openItems"], body["note"]) == ("sign_off", "done", 3, "Client allowed late forms")


def test_sign_off_with_nothing_open_needs_no_note_and_replaces_the_old_one(client, tender_id):
    first = client.post(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A, json={"openItems": 0}).json()
    second = client.post(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A, json={"openItems": 1, "note": "ok"}).json()
    items = [r for r in reviews(client, tender_id) if r["kind"] == "sign_off"]
    assert [r["id"] for r in items] == [second["id"]] and first["id"] != second["id"]


def test_revoke_sign_off(client, tender_id):
    assert client.delete(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A).status_code == 404
    client.post(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A, json={"openItems": 0})
    assert client.delete(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A).status_code == 204
    assert reviews(client, tender_id) == []
    with client.session_factory() as db:
        assert {"tender.signed_off", "tender.sign_off_revoked"} <= set(db.scalars(select(ActivityLog.action)))


def test_sign_off_is_org_scoped_and_validated(client, tender_id):
    assert client.post(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_B, json={"openItems": 0}).status_code == 404
    assert client.post(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A, json={"openItems": -1}).status_code == 422
    client.post(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_A, json={"openItems": 0})
    assert client.delete(f"/api/tenders/{tender_id}/reviews/sign-off", headers=ORG_B).status_code == 404
    assert len(reviews(client, tender_id)) == 1
