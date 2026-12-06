import io
import uuid
import zipfile

from app.core.config import get_settings
from app.models import Requirement
from tests.conftest import ORG_A, ORG_B
from tests.samples import generate_samples as gen

PDF, DOCX, XLSX = "application/pdf", "application/octet-stream", "application/octet-stream"


def upload(client, tender_id, files, headers=ORG_A):
    payload = [("files", (name, data, "application/octet-stream")) for name, data in files]
    return client.post(f"/api/tenders/{tender_id}/documents", files=payload, headers=headers)


def read(p):
    return p.read_bytes()


def test_upload_pdf_then_extraction_completes_in_background(client, tender_id, tmp_path):
    r = upload(client, tender_id, [("RFP.pdf", read(gen.make_rfp_pdf(tmp_path / "a.pdf")))])
    assert r.status_code == 200
    res = r.json()["results"][0]
    assert res["status"] == "accepted" and res["document"]["processingStatus"] == "uploaded"
    assert res["document"]["kind"] == "pdf" and res["document"]["name"] == "RFP.pdf"

    docs = client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()
    d = docs["items"][0]
    assert docs["total"] == 1 and d["processingStatus"] == "extracted"
    assert d["pages"] == 3 and d["blockCount"] > 0 and d["warnings"] == [] and len(d["sha256"]) == 64

    blocks = client.get(f"/api/tenders/{tender_id}/documents/{d['id']}/blocks", headers=ORG_A).json()
    assert blocks["total"] == d["blockCount"]
    page2 = client.get(f"/api/tenders/{tender_id}/documents/{d['id']}/blocks?pageNumber=2", headers=ORG_A).json()
    assert page2["items"] and all(b["pageNumber"] == 2 for b in page2["items"])
    assert any(b["blockType"] == "table_row" for b in page2["items"])

    tender = client.get(f"/api/tenders/{tender_id}", headers=ORG_A).json()
    assert tender["pageCount"] == 3 and tender["counts"]["documents"] == 1


def test_upload_multiple_mixed_files_in_one_request(client, tender_id, tmp_path):
    r = upload(client, tender_id, [
        ("RFP.pdf", read(gen.make_rfp_pdf(tmp_path / "a.pdf"))),
        ("Spec.docx", read(gen.make_rfp_docx(tmp_path / "b.docx"))),
        ("BOQ.xlsx", read(gen.make_boq_xlsx(tmp_path / "c.xlsx"))),
    ])
    assert [x["status"] for x in r.json()["results"]] == ["accepted"] * 3
    items = client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()["items"]
    assert {i["kind"]: i["processingStatus"] for i in items} == {"pdf": "extracted", "docx": "extracted", "xlsx": "extracted"}
    xlsx = next(i for i in items if i["kind"] == "xlsx")
    rows = client.get(f"/api/tenders/{tender_id}/documents/{xlsx['id']}/blocks", headers=ORG_A).json()["items"]
    assert {b["sheetName"] for b in rows} == {"BOQ", "Schedule"}


def test_one_bad_file_does_not_block_the_others(client, tender_id, tmp_path):
    r = upload(client, tender_id, [("notes.txt", b"hello"), ("BOQ.xlsx", read(gen.make_boq_xlsx(tmp_path / "c.xlsx")))])
    res = r.json()["results"]
    assert res[0]["status"] == "rejected" and res[0]["error"]["code"] == "unsupported_file_type"
    assert res[1]["status"] == "accepted"


def test_fake_pdf_content_is_rejected(client, tender_id):
    res = upload(client, tender_id, [("fake.pdf", b"just some text, not a pdf")]).json()["results"][0]
    assert res["status"] == "rejected" and res["error"]["code"] == "unsupported_file_type"


def test_docx_that_is_not_a_word_file_is_rejected(client, tender_id):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("hello.txt", "x")
    res = upload(client, tender_id, [("x.docx", buf.getvalue())]).json()["results"][0]
    assert res["status"] == "rejected"


def test_empty_file_is_rejected(client, tender_id):
    res = upload(client, tender_id, [("empty.pdf", b"")]).json()["results"][0]
    assert res["status"] == "rejected" and res["error"]["code"] == "validation_error"


def test_file_over_size_limit_is_rejected_and_leaves_nothing_on_disk(client, tender_id, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "max_upload_mb", 0)
    res = upload(client, tender_id, [("RFP.pdf", read(gen.make_rfp_pdf(tmp_path / "a.pdf")))]).json()["results"][0]
    assert res["error"]["code"] == "file_too_large"
    assert list((client.storage.root / ".tmp").iterdir()) == []
    assert client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()["total"] == 0


def test_oversized_request_rejected_early(client, tender_id, monkeypatch):
    monkeypatch.setattr(get_settings(), "max_request_mb", 0)
    r = upload(client, tender_id, [("a.pdf", b"%PDF-1.4 x")])
    assert r.status_code == 413 and r.json()["error"]["code"] == "file_too_large"


def test_duplicate_file_rejected_within_tender_but_allowed_in_another(client, tender_id, tmp_path):
    data = read(gen.make_boq_xlsx(tmp_path / "c.xlsx"))
    assert upload(client, tender_id, [("BOQ.xlsx", data)]).json()["results"][0]["status"] == "accepted"
    dup = upload(client, tender_id, [("Copy of BOQ.xlsx", data)]).json()["results"][0]
    assert dup["status"] == "rejected" and dup["error"]["code"] == "conflict" and "BOQ.xlsx" in dup["error"]["message"]
    other = client.post("/api/tenders", json={"title": "T2", "issuingAuthority": "A", "sector": "S"}, headers=ORG_A).json()["id"]
    assert upload(client, other, [("BOQ.xlsx", data)]).json()["results"][0]["status"] == "accepted"


def test_duplicate_inside_one_request_is_caught(client, tender_id, tmp_path):
    data = read(gen.make_boq_xlsx(tmp_path / "c.xlsx"))
    res = upload(client, tender_id, [("a.xlsx", data), ("b.xlsx", data)]).json()["results"]
    assert [r["status"] for r in res] == ["accepted", "rejected"]


def test_document_count_limit_per_tender(client, tender_id, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "max_files_per_tender", 1)
    a = read(gen.make_boq_xlsx(tmp_path / "a.xlsx"))
    b = read(gen.make_rfp_docx(tmp_path / "b.docx"))
    assert upload(client, tender_id, [("a.xlsx", a)]).json()["results"][0]["status"] == "accepted"
    res = upload(client, tender_id, [("b.docx", b)]).json()["results"][0]
    assert res["error"]["code"] == "file_limit_exceeded"


def test_extraction_failure_is_recorded_not_raised(client, tender_id, tmp_path):
    upload(client, tender_id, [("scan.pdf", read(gen.make_blank_pdf(tmp_path / "blank.pdf")))])
    d = client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()["items"][0]
    assert d["processingStatus"] == "failed" and d["errorCode"] == "no_text_extracted"
    assert "OCR" in d["errorMessage"]


def test_encrypted_pdf_reports_password_protected(client, tender_id, tmp_path):
    upload(client, tender_id, [("locked.pdf", read(gen.make_encrypted_pdf(tmp_path / "e.pdf")))])
    d = client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()["items"][0]
    assert d["processingStatus"] == "failed" and d["errorCode"] == "pdf_encrypted"


def test_pdf_with_blank_page_is_extracted_with_warning(client, tender_id, tmp_path):
    upload(client, tender_id, [("RFP.pdf", read(gen.make_rfp_pdf(tmp_path / "a.pdf", with_blank_page=True)))])
    d = client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()["items"][0]
    assert d["processingStatus"] == "extracted" and any("Page 3" in w for w in d["warnings"])


def test_user_supplied_filename_never_reaches_disk(client, tender_id, tmp_path):
    data = read(gen.make_boq_xlsx(tmp_path / "a.xlsx"))
    res = upload(client, tender_id, [("../../evil.xlsx", data)]).json()["results"][0]
    assert res["document"]["name"] == "evil.xlsx"
    stored = [p for p in client.storage.root.rglob("*") if p.is_file()]
    assert len(stored) == 1 and "evil" not in stored[0].name and stored[0].suffix == ".xlsx"


def test_upload_requires_existing_tender_and_isolates_organisations(client, tender_id, tmp_path):
    data = read(gen.make_boq_xlsx(tmp_path / "a.xlsx"))
    assert upload(client, tender_id, [("a.xlsx", data)], headers=ORG_B).status_code == 404
    assert upload(client, "00000000-0000-0000-0000-0000000000aa", [("a.xlsx", data)]).status_code == 404
    assert client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_B).status_code == 404


def test_upload_without_files_is_validation_error(client, tender_id):
    r = client.post(f"/api/tenders/{tender_id}/documents", headers=ORG_A)
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"


def test_delete_removes_file_text_and_flags_requirements(client, tender_id, tmp_path):
    upload(client, tender_id, [("RFP.pdf", read(gen.make_rfp_pdf(tmp_path / "a.pdf")))])
    doc = client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()["items"][0]

    with client.session_factory() as db:  # a requirement that cites this document
        from sqlalchemy import select
        from app.models import Tender
        t = db.scalar(select(Tender))
        db.add(Requirement(organization_id=t.organization_id, tender_id=t.id, req_code="REQ-001", title="x",
                           category="technical", source_document_id=uuid.UUID(doc["id"]), source_text="The Contractor shall..."))
        db.commit()

    assert client.delete(f"/api/documents/{doc['id']}", headers=ORG_B).status_code == 404
    assert client.delete(f"/api/documents/{doc['id']}", headers=ORG_A).status_code == 204
    assert client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()["total"] == 0
    assert [p for p in client.storage.root.rglob("*") if p.is_file()] == []
    assert client.delete(f"/api/documents/{doc['id']}", headers=ORG_A).status_code == 404
    assert client.get(f"/api/tenders/{tender_id}", headers=ORG_A).json()["pageCount"] is None

    with client.session_factory() as db:
        req = db.scalar(select(Requirement))
        assert req.source_removed is True and req.source_text == "The Contractor shall..."  # evidence text survives


def test_deleted_file_can_be_uploaded_again(client, tender_id, tmp_path):
    data = read(gen.make_boq_xlsx(tmp_path / "a.xlsx"))
    first = upload(client, tender_id, [("a.xlsx", data)]).json()["results"][0]["document"]
    client.delete(f"/api/documents/{first['id']}", headers=ORG_A)
    assert upload(client, tender_id, [("a.xlsx", data)]).json()["results"][0]["status"] == "accepted"


def test_blocks_endpoint_is_scoped_to_its_tender(client, tender_id, tmp_path):
    data = read(gen.make_boq_xlsx(tmp_path / "a.xlsx"))
    doc = upload(client, tender_id, [("a.xlsx", data)]).json()["results"][0]["document"]
    other = client.post("/api/tenders", json={"title": "T2", "issuingAuthority": "A", "sector": "S"}, headers=ORG_A).json()["id"]
    assert client.get(f"/api/tenders/{other}/documents/{doc['id']}/blocks", headers=ORG_A).status_code == 404
