from tests.conftest import ORG_A, ORG_B, VALID


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_create_tender_returns_camel_case_contract_shape(client):
    r = client.post("/api/tenders", json=VALID, headers=ORG_A)
    assert r.status_code == 201
    body = r.json()
    assert body["title"] == VALID["title"]
    assert body["issuingAuthority"] == "Royal Commission"
    assert body["refNumber"] == "RFP-2026-014"
    assert body["contractValue"] == 1200000
    assert body["currency"] == "SAR"
    assert body["deadlineDate"] == "2027-02-01"
    assert body["stage"] == "extracting"
    assert body["winProbability"] is None  # never invented
    assert "uploadedAt" in body and "id" in body
    assert body["counts"] == {"documents": 0, "requirements": 0, "openChecklist": 0, "openClarifications": 0}


def test_create_requires_mandatory_fields_with_error_envelope(client):
    r = client.post("/api/tenders", json={"title": "  "}, headers=ORG_A)
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error"
    fields = {d["field"] for d in err["details"]}
    assert {"title", "issuingAuthority", "sector"} <= fields


def test_negative_contract_value_rejected(client):
    r = client.post("/api/tenders", json={**VALID, "contractValue": -5}, headers=ORG_A)
    assert r.status_code == 422


def test_duplicate_ref_number_conflicts_within_org_only(client):
    assert client.post("/api/tenders", json=VALID, headers=ORG_A).status_code == 201
    dup = client.post("/api/tenders", json=VALID, headers=ORG_A)
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "conflict"
    assert client.post("/api/tenders", json=VALID, headers=ORG_B).status_code == 201


def test_list_filter_search_and_pagination(client):
    for i in range(3):
        client.post("/api/tenders", json={**VALID, "refNumber": f"R-{i}", "title": f"Tender {i}"}, headers=ORG_A)
    r = client.get("/api/tenders?limit=2", headers=ORG_A).json()
    assert r["total"] == 3 and len(r["items"]) == 2
    assert client.get("/api/tenders?q=Tender 1", headers=ORG_A).json()["total"] == 1
    assert client.get("/api/tenders?stage=high_risk", headers=ORG_A).json()["total"] == 0
    assert client.get("/api/tenders?stage=bogus", headers=ORG_A).status_code == 422


def test_get_unknown_tender_is_404_envelope(client):
    r = client.get("/api/tenders/00000000-0000-0000-0000-0000000000aa", headers=ORG_A)
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"


def test_bad_uuid_is_validation_error(client):
    r = client.get("/api/tenders/not-a-uuid", headers=ORG_A)
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"


def test_organisation_isolation(client):
    tid = client.post("/api/tenders", json=VALID, headers=ORG_A).json()["id"]
    assert client.get(f"/api/tenders/{tid}", headers=ORG_A).status_code == 200
    assert client.get(f"/api/tenders/{tid}", headers=ORG_B).status_code == 404
    assert client.patch(f"/api/tenders/{tid}", json={"title": "x"}, headers=ORG_B).status_code == 404
    assert client.get("/api/tenders", headers=ORG_B).json()["total"] == 0


def test_patch_updates_only_supplied_fields(client):
    tid = client.post("/api/tenders", json=VALID, headers=ORG_A).json()["id"]
    r = client.patch(f"/api/tenders/{tid}", json={"stage": "high_risk", "winProbability": 40,
                                                  "contactDetails": {"email": "bids@example.com"}}, headers=ORG_A)
    assert r.status_code == 200
    body = r.json()
    assert body["stage"] == "high_risk" and body["winProbability"] == 40
    assert body["contactDetails"]["email"] == "bids@example.com"
    assert body["title"] == VALID["title"]  # untouched


def test_patch_can_clear_nullable_but_not_required_fields(client):
    tid = client.post("/api/tenders", json=VALID, headers=ORG_A).json()["id"]
    assert client.patch(f"/api/tenders/{tid}", json={"deadlineDate": None}, headers=ORG_A).json()["deadlineDate"] is None
    r = client.patch(f"/api/tenders/{tid}", json={"title": None}, headers=ORG_A)
    assert r.status_code == 422


def test_patch_invalid_stage_rejected(client):
    tid = client.post("/api/tenders", json=VALID, headers=ORG_A).json()["id"]
    assert client.patch(f"/api/tenders/{tid}", json={"stage": "done"}, headers=ORG_A).status_code == 422


def test_patch_ref_number_conflict(client):
    client.post("/api/tenders", json=VALID, headers=ORG_A)
    other = client.post("/api/tenders", json={**VALID, "refNumber": "OTHER"}, headers=ORG_A).json()["id"]
    r = client.patch(f"/api/tenders/{other}", json={"refNumber": "RFP-2026-014"}, headers=ORG_A)
    assert r.status_code == 409


def test_delete_tender_hides_it_and_wipes_its_files(client, tmp_path):
    from sqlalchemy import select
    from app.models import ActivityLog, Tender
    from tests.samples import generate_samples as gen
    from tests.test_documents import read, upload

    tid = client.post("/api/tenders", json=VALID, headers=ORG_A).json()["id"]
    upload(client, tid, [("RFP.pdf", read(gen.make_rfp_pdf(tmp_path / "a.pdf")))])
    assert [p for p in client.storage.root.rglob("*") if p.is_file()]

    assert client.delete(f"/api/tenders/{tid}", headers=ORG_B).status_code == 404  # other organisation
    assert client.delete(f"/api/tenders/{tid}", headers=ORG_A).status_code == 204

    assert client.get(f"/api/tenders/{tid}", headers=ORG_A).status_code == 404
    assert client.get(f"/api/tenders/{tid}/documents", headers=ORG_A).status_code == 404
    assert client.get("/api/tenders", headers=ORG_A).json()["total"] == 0
    assert [p for p in client.storage.root.rglob("*") if p.is_file()] == []
    assert client.delete(f"/api/tenders/{tid}", headers=ORG_A).status_code == 404
    with client.session_factory() as db:
        assert db.scalar(select(Tender)).deleted_at is not None
        assert "tender.deleted" in [a.action for a in db.scalars(select(ActivityLog))]


def test_deleted_tender_frees_its_reference_number(client):
    tid = client.post("/api/tenders", json=VALID, headers=ORG_A).json()["id"]
    assert client.post("/api/tenders", json=VALID, headers=ORG_A).status_code == 409  # same ref while it exists
    client.delete(f"/api/tenders/{tid}", headers=ORG_A)
    assert client.post("/api/tenders", json=VALID, headers=ORG_A).status_code == 201


def test_cannot_delete_tender_while_analysis_runs(client):
    from app.models import AnalysisJob, Tender
    from sqlalchemy import select

    tid = client.post("/api/tenders", json=VALID, headers=ORG_A).json()["id"]
    with client.session_factory() as db:
        t = db.scalar(select(Tender))
        db.add(AnalysisJob(organization_id=t.organization_id, tender_id=t.id, status="running", stage="requirements", progress=40))
        db.commit()
    r = client.delete(f"/api/tenders/{tid}", headers=ORG_A)
    assert r.status_code == 409 and r.json()["error"]["code"] == "conflict"
    assert client.get(f"/api/tenders/{tid}", headers=ORG_A).status_code == 200
