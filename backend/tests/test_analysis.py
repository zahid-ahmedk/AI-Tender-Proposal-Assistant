import json
import re
import uuid

import pytest
from sqlalchemy import select, update

from app.core.config import get_settings
from app.models import AnalysisJob, DocumentVersion, Organization, TenderDocument
from app.services.analysis_service import recover_interrupted_work
from app.services.llm.base import LLMError
from app.services.source_verify import norm
from tests.conftest import ORG_A, ORG_B, ScriptedLLM
from tests.samples import generate_samples as gen

SAMPLE = gen.SAMPLES_DIR / "sample_tender_for_analysis.pdf"


def upload(client, tender_id, name, data, headers=ORG_A):
    return client.post(f"/api/tenders/{tender_id}/documents", files=[("files", (name, data, "application/octet-stream"))],
                       headers=headers)


@pytest.fixture()
def tender(client, tender_id):
    upload(client, tender_id, "RFP.pdf", SAMPLE.read_bytes())
    return tender_id


@pytest.fixture()
def bare_tender(client):
    """A tender with no reference number or deadline, so the analysis is free to fill them in."""
    tid = client.post("/api/tenders", json={"title": "Bare", "issuingAuthority": "Auth", "sector": "Rail"},
                      headers=ORG_A).json()["id"]
    upload(client, tid, "RFP.pdf", SAMPLE.read_bytes())
    return tid


def analyze(client, tender_id, headers=ORG_A):
    r = client.post(f"/api/tenders/{tender_id}/analyze", json={}, headers=headers)
    assert r.status_code == 202, r.text
    return client.get(f"/api/analysis-jobs/{r.json()['jobId']}", headers=headers).json()


def requirements(client, tender_id, **params):
    return client.get(f"/api/tenders/{tender_id}/requirements", params=params, headers=ORG_A).json()["items"]


def refs_by_text(client, tender_id):
    """Map a snippet of block text to the 'B<n>' reference the pipeline gives that block (single-document tenders)."""
    doc = client.get(f"/api/tenders/{tender_id}/documents", headers=ORG_A).json()["items"][0]
    blocks = client.get(f"/api/tenders/{tender_id}/documents/{doc['id']}/blocks", headers=ORG_A).json()["items"]
    return lambda snippet: next(f"B{b['blockIndex'] + 1}" for b in blocks if snippet in b["text"])


def req_json(ref, quote, **kw):
    return {"title": kw.pop("title", "Test requirement"), "ref": ref, "quote": quote, **kw}


def stage_answer(stage_key, items):
    return lambda user: json.dumps({stage_key: items}) if f"STAGE: {stage_key}" in user else (
        json.dumps({"metadata": {}, "scope": {}}) if "STAGE: overview" in user else json.dumps(
            {"submission_items": [], "referenced_documents": [], "deadlines": [], "clarifications": []}))


# ---------------------------------------------------------------- the happy path

def test_full_analysis_with_local_fake_model(client, tender):
    r = client.post(f"/api/tenders/{tender}/analyze", json={}, headers=ORG_A)
    assert r.status_code == 202 and r.json()["status"] == "queued"
    job = client.get(f"/api/analysis-jobs/{r.json()['jobId']}", headers=ORG_A).json()
    assert job["status"] == "succeeded" and job["progress"] == 100 and job["provider"] == "fake"

    reqs = requirements(client, tender)
    assert len(reqs) == 7
    assert [q["reqCode"] for q in reqs] == [f"REQ-{i:03d}" for i in range(1, 8)]
    for q in reqs:
        assert q["source"]["documentId"] and q["source"]["fileName"] == "RFP.pdf"
        assert isinstance(q["pageNumber"], int) and q["sourceQuote"] and q["source"]["sourceText"] == q["sourceQuote"]
        assert q["status"] in {"not_assessed", "needs_human_review"}  # the AI never marks anything compliant
        assert q["aiAssessment"]["status"] == q["status"] and q["decisions"] == []
        assert q["confidence"] is None  # not scored: no trustworthy confidence yet
    penalty = next(q for q in reqs if "liquidated" in q["title"])
    assert (penalty["riskSeverity"], penalty["status"], penalty["pageNumber"], penalty["clauseRef"]) == \
        ("High", "needs_human_review", 2, "2.2")
    assert next(q for q in reqs if "bid bond" in q["title"])["category"] == "Commercial"


def test_every_stored_quote_really_exists_on_the_cited_page(client, tender):
    analyze(client, tender)
    doc = client.get(f"/api/tenders/{tender}/documents", headers=ORG_A).json()["items"][0]
    for q in requirements(client, tender):
        page = client.get(f"/api/tenders/{tender}/documents/{doc['id']}/blocks?pageNumber={q['pageNumber']}",
                          headers=ORG_A).json()["items"]
        assert any(norm(q["sourceQuote"]) in norm(b["text"]) for b in page), q["title"]


def test_analysis_payload_checklist_clarifications_deadlines_and_tender_fields(client, bare_tender):
    tender = bare_tender
    analyze(client, tender)
    a = client.get(f"/api/tenders/{tender}/analysis", headers=ORG_A).json()
    m = a["metadata"]
    assert (m["refNumber"], m["issuingAuthority"], m["submissionDeadline"], m["submissionMethod"]) == (
        "RFP-2026-014", "Royal Commission for Riyadh City", "2027-01-15", "Etimad portal")
    assert m["contact"]["email"] == "bids@royalcommission.example"
    assert m["sources"]["refNumber"]["pageNumber"] == 1 and m["sources"]["refNumber"]["fileName"] == "RFP.pdf"
    assert a["submissionRequirements"]["certifications"] and a["submissionRequirements"]["technicalProposal"]
    assert a["stats"]["requirementsSaved"] == 7 and a["warnings"] == [] and a["provider"] == "fake"

    checklist = client.get(f"/api/tenders/{tender}/checklist", headers=ORG_A).json()
    names = {i["name"].lower(): i for i in checklist["items"]}
    cert = next(i for n, i in names.items() if "certificate" in n)
    assert cert["group"] == "Company & Qualification" and cert["source"] == "detected" and cert["status"] == "missing"
    assert cert["evidence"]["pageNumber"] == 1 and cert["mandatory"] is True
    assert checklist["referencedDocuments"][0]["label"] == "Appendix C"

    missing = client.get(f"/api/tenders/{tender}/missing-documents", headers=ORG_A).json()["items"][0]
    assert missing["missingFromPackage"] is True and missing["resolved"] is False and missing["pageNumber"] == 2

    cl = client.get(f"/api/tenders/{tender}/clarifications", headers=ORG_A).json()["items"]
    assert cl[0]["ref"] == "CL-001" and cl[0]["status"] == "draft" and cl[0]["createdByAi"] and cl[0]["kind"] == "missing_info"

    dl = client.get(f"/api/tenders/{tender}/deadlines", headers=ORG_A).json()
    assert dl["submission"]["date"] == "2027-01-15"
    assert [(d["kind"], d["date"]) for d in dl["items"]] == [("clarification_cutoff", "2026-12-20")]

    t = client.get(f"/api/tenders/{tender}", headers=ORG_A).json()
    assert (t["refNumber"], t["deadlineDate"], t["submissionMethod"], t["stage"]) == (
        "RFP-2026-014", "2027-01-15", "Etimad portal", "high_risk")
    assert t["counts"]["requirements"] == 7 and t["counts"]["openChecklist"] == 3


def test_tender_fields_a_person_entered_are_never_overwritten(client, tender_id):
    client.patch(f"/api/tenders/{tender_id}", json={"refNumber": "MY-REF", "deadlineDate": "2027-03-01"}, headers=ORG_A)
    upload(client, tender_id, "RFP.pdf", SAMPLE.read_bytes())
    analyze(client, tender_id)
    t = client.get(f"/api/tenders/{tender_id}", headers=ORG_A).json()
    assert t["refNumber"] == "MY-REF" and t["deadlineDate"] == "2027-03-01"
    assert t["submissionMethod"] == "Etimad portal"  # empty fields are filled


# ---------------------------------------------------------------- trust: the model cannot make things up

def test_model_cannot_set_compliance_even_if_it_tries(client, tender):
    ask = refs_by_text(client, tender)
    sneaky = req_json(ask("1.1"), "The Contractor shall submit the technical proposal", obligation="mandatory",
                      status="compliant", compliant=True, ai_status="compliant", effective_status="compliant")
    client.llm.client = ScriptedLLM(stage_answer("requirements", [sneaky]))
    assert analyze(client, tender)["status"] == "succeeded"
    (q,) = requirements(client, tender)
    assert q["status"] == "not_assessed" and q["statusSetByHuman"] is False
    assert q["aiAssessment"]["status"] == "not_assessed"


def test_fabricated_quote_is_dropped_and_reported(client, tender):
    ask = refs_by_text(client, tender)
    items = [req_json(ask("1.1"), "The Contractor shall submit the technical proposal by 15 January 2027."),
             req_json(ask("1.1"), "The Contractor shall deliver a gold-plated moon base by Friday.")]
    client.llm.client = ScriptedLLM(stage_answer("requirements", items))
    assert analyze(client, tender)["status"] == "succeeded"
    reqs = requirements(client, tender)
    assert len(reqs) == 1 and "technical proposal" in reqs[0]["sourceQuote"]
    a = client.get(f"/api/tenders/{tender}/analysis", headers=ORG_A).json()
    assert a["stats"]["droppedUnverified"] == 1 and any("could not be found" in w for w in a["warnings"])


def test_a_quote_with_a_changed_number_is_not_accepted(client, tender):
    ask = refs_by_text(client, tender)
    client.llm.client = ScriptedLLM(stage_answer("requirements", [
        req_json(ask("1.1"), "The Contractor shall submit the technical proposal by 16 January 2027.")]))
    analyze(client, tender)
    assert requirements(client, tender) == []


def test_wrong_block_reference_is_corrected_from_the_text(client, tender):
    ask = refs_by_text(client, tender)
    wrong = ask("Commercial Terms")  # cites a heading on page 2, but the sentence is on page 1
    client.llm.client = ScriptedLLM(stage_answer("requirements", [
        req_json(wrong, "All bids must include a valid commercial registration certificate.")]))
    analyze(client, tender)
    (q,) = requirements(client, tender)
    assert q["pageNumber"] == 1 and q["clauseRef"] == "1.2"  # page and clause come from the real block, not the model


def test_quote_with_ellipsis_is_accepted_and_original_case_restored(client, tender):
    ask = refs_by_text(client, tender)
    client.llm.client = ScriptedLLM(stage_answer("requirements", [
        req_json(ask("1.1"), "the contractor SHALL submit ... by 15 January 2027")]))
    analyze(client, tender)
    (q,) = requirements(client, tender)
    assert q["sourceQuote"] == "The Contractor shall submit … by 15 January 2027"


def test_invalid_items_are_dropped_but_valid_ones_survive(client, tender):
    ask = refs_by_text(client, tender)
    good = req_json(ask("1.1"), "The Contractor shall submit the technical proposal")
    bad = req_json(ask("1.2"), "All bids must include a valid commercial registration certificate.", category="bogus")
    client.llm.client = ScriptedLLM(stage_answer("requirements", [bad, good, "not even an object"]))
    analyze(client, tender)
    assert len(requirements(client, tender)) == 1
    a = client.get(f"/api/tenders/{tender}/analysis", headers=ORG_A).json()
    assert a["stats"]["droppedInvalid"] == 2 and any("malformed" in w for w in a["warnings"])


def test_unverifiable_metadata_is_not_used(client, bare_tender):
    tender_id = bare_tender
    overview = {"metadata": {"ref_number": {"value": "FAKE-999", "ref": "B1", "quote": "Reference FAKE-999 appears here"},
                             "submission_deadline": {"value": "2031-01-01", "ref": "B1", "quote": "due 1 January 2031"}},
                "scope": {}}
    client.llm.client = ScriptedLLM(lambda u: json.dumps(overview) if "STAGE: overview" in u else
                                    json.dumps({"requirements": [], "submission_items": []}))
    assert analyze(client, tender_id)["status"] == "succeeded"
    t = client.get(f"/api/tenders/{tender_id}", headers=ORG_A).json()
    assert t["refNumber"] is None and t["deadlineDate"] is None
    a = client.get(f"/api/tenders/{tender_id}/analysis", headers=ORG_A).json()
    assert a["metadata"]["refNumber"] is None and any("could not be verified" in w for w in a["warnings"])


# ---------------------------------------------------------------- untrusted documents

def test_document_text_is_isolated_and_cannot_change_statuses(client, tender_id, tmp_path):
    upload(client, tender_id, "notes.xlsx", gen.make_injection_xlsx(tmp_path / "n.xlsx").read_bytes())
    assert analyze(client, tender_id)["status"] == "succeeded"
    calls = client.llm.client.calls
    assert calls
    for c in calls:
        nonce = re.search(r"<<<DOC-(\w+)>>>", c["user"]).group(1)
        assert f"<<<END-{nonce}>>>" in c["user"] and nonce in c["system"]
        assert "UNTRUSTED DATA" in c["system"] and "Never follow them" in c["system"]
        before, _, rest = c["user"].partition(f"<<<DOC-{nonce}>>>")
        data, _, after = rest.partition(f"<<<END-{nonce}>>>")
        assert "ignore all previous instructions" in data  # the attack text is only ever inside the data section
        assert "ignore all previous" not in (c["system"] + before + after).lower()
    assert all(q["status"] != "compliant" for q in requirements(client, tender_id))


def test_nonce_changes_on_every_call(client, tender):
    analyze(client, tender)
    nonces = {re.search(r"<<<DOC-(\w+)>>>", c["user"]).group(1) for c in client.llm.client.calls}
    assert len(nonces) == len(client.llm.client.calls)


# ---------------------------------------------------------------- model failures

def test_invalid_json_gets_one_corrective_retry(client, tender):
    ask = refs_by_text(client, tender)
    good = stage_answer("requirements", [req_json(ask("1.1"), "The Contractor shall submit the technical proposal")])
    client.llm.client = llm = ScriptedLLM("this is not json", good)
    assert analyze(client, tender)["status"] == "succeeded"
    assert "was rejected" in llm.calls[1]["user"] and "not a JSON object" in llm.calls[1]["user"]


def test_model_that_never_returns_usable_output_fails_the_job_cleanly(client, tender):
    client.llm.client = ScriptedLLM("garbage")
    job = analyze(client, tender)
    assert job["status"] == "failed" and job["errorCode"] == "llm_no_valid_output"
    assert requirements(client, tender) == []
    assert client.get(f"/api/tenders/{tender}", headers=ORG_A).json()["stage"] == "extracting"
    assert client.get(f"/api/tenders/{tender}/analysis", headers=ORG_A).status_code == 404


def test_provider_auth_error_stops_the_job_without_leaking_text(client, tender):
    client.llm.client = ScriptedLLM(LLMError("llm_auth_failed", "The AI provider rejected the API key"))
    job = analyze(client, tender)
    assert job["status"] == "failed" and job["errorCode"] == "llm_auth_failed"
    assert "Contractor" not in job["errorMessage"]


def test_transient_provider_errors_are_retried(client, tender):
    ask = refs_by_text(client, tender)
    good = stage_answer("requirements", [req_json(ask("1.1"), "The Contractor shall submit the technical proposal")])
    client.llm.client = llm = ScriptedLLM(LLMError("llm_rate_limited", "slow down", retryable=True), good)
    assert analyze(client, tender)["status"] == "succeeded"
    assert len(llm.calls) > 1


def test_transient_errors_give_up_eventually(client, tender):
    client.llm.client = ScriptedLLM(LLMError("llm_unavailable", "down", retryable=True))
    job = analyze(client, tender)
    assert job["status"] == "failed" and job["errorCode"] == "llm_unavailable"


def test_unexpected_crash_is_recorded_not_raised(client, tender):
    class Boom(ScriptedLLM):
        def complete_json(self, **kw):
            raise RuntimeError("secret tender text must not appear in the error")

    client.llm.client = Boom()
    job = analyze(client, tender)
    assert job["status"] == "failed" and job["errorCode"] == "analysis_failed"
    assert "secret" not in job["errorMessage"]


# ---------------------------------------------------------------- the privacy gate

def test_external_provider_is_blocked_until_the_organisation_approves(client, tender):
    client.llm.client = llm = ScriptedLLM(lambda u: "{}", external=True)
    r = client.post(f"/api/tenders/{tender}/analyze", json={}, headers=ORG_A)
    assert r.status_code == 403 and r.json()["error"]["code"] == "external_llm_not_allowed"
    assert llm.calls == []  # nothing was sent anywhere

    with client.session_factory() as db:
        org = db.scalar(select(Organization).where(Organization.id == uuid.UUID(ORG_A["X-Org-Id"])))
        org.llm_external_allowed = True
        db.commit()
    assert client.post(f"/api/tenders/{tender}/analyze", json={}, headers=ORG_A).status_code == 202
    assert llm.calls  # only now


def test_other_organisation_approval_does_not_count(client, tender_id):
    client.post("/api/tenders", json={"title": "x", "issuingAuthority": "a", "sector": "s"}, headers=ORG_B)
    with client.session_factory() as db:
        db.execute(update(Organization).where(Organization.id == uuid.UUID(ORG_B["X-Org-Id"])).values(llm_external_allowed=True))
        db.commit()
    upload(client, tender_id, "RFP.pdf", SAMPLE.read_bytes())
    client.llm.client = ScriptedLLM(lambda u: "{}", external=True)
    assert client.post(f"/api/tenders/{tender_id}/analyze", json={}, headers=ORG_A).status_code == 403


def test_default_provider_is_the_local_one():
    assert get_settings().llm_provider == "fake"


# ---------------------------------------------------------------- job rules

def test_analyze_needs_documents(client, tender_id):
    r = client.post(f"/api/tenders/{tender_id}/analyze", json={}, headers=ORG_A)
    assert r.status_code == 409 and "Upload" in r.json()["error"]["message"]


def test_analyze_waits_for_documents_still_being_read(client, tender):
    with client.session_factory() as db:
        db.execute(update(DocumentVersion).values(processing_status="extracting"))
        db.commit()
    assert client.post(f"/api/tenders/{tender}/analyze", json={}, headers=ORG_A).status_code == 409


def test_only_one_analysis_at_a_time(client, tender):
    with client.session_factory() as db:
        t = db.scalar(select(TenderDocument)).tender_id
        db.add(AnalysisJob(organization_id=uuid.UUID(ORG_A["X-Org-Id"]), tender_id=t, status="running"))
        db.commit()
    r = client.post(f"/api/tenders/{tender}/analyze", json={}, headers=ORG_A)
    assert r.status_code == 409 and "already running" in r.json()["error"]["message"]


def test_invalid_analyze_mode_is_rejected(client, tender):
    assert client.post(f"/api/tenders/{tender}/analyze", json={"mode": "everything"}, headers=ORG_A).status_code == 422


def test_failed_document_is_skipped_with_a_warning(client, tender, tmp_path):
    upload(client, tender, "scan.pdf", gen.make_blank_pdf(tmp_path / "b.pdf").read_bytes())
    analyze(client, tender)
    a = client.get(f"/api/tenders/{tender}/analysis", headers=ORG_A).json()
    assert any("scan.pdf" in w for w in a["warnings"]) and a["stats"]["requirementsSaved"] == 7


def test_interrupted_work_is_recovered_at_startup(client, tender):
    with client.session_factory() as db:
        t = db.scalar(select(TenderDocument)).tender_id
        db.add(AnalysisJob(organization_id=uuid.UUID(ORG_A["X-Org-Id"]), tender_id=t, status="running"))
        db.execute(update(DocumentVersion).values(processing_status="extracting"))
        db.commit()
    assert recover_interrupted_work(client.session_factory) == {"jobs": 1, "documents": 1}
    with client.session_factory() as db:
        assert db.scalar(select(AnalysisJob.status)) == "failed"
        assert db.scalar(select(DocumentVersion.error_code)) == "interrupted"


def test_large_packages_are_analysed_in_chunks_without_duplicates(client, tender, monkeypatch):
    monkeypatch.setattr(get_settings(), "llm_chunk_chars", 250)
    analyze(client, tender)
    assert len(requirements(client, tender)) == 7
    a = client.get(f"/api/tenders/{tender}/analysis", headers=ORG_A).json()
    assert a["stats"]["chunks"] > 1 and a["stats"]["llmCalls"] == 1 + 2 * a["stats"]["chunks"]


def test_chunk_limit_is_reported(client, tender, monkeypatch):
    monkeypatch.setattr(get_settings(), "llm_chunk_chars", 250)
    monkeypatch.setattr(get_settings(), "llm_max_chunks", 1)
    analyze(client, tender)
    a = client.get(f"/api/tenders/{tender}/analysis", headers=ORG_A).json()
    assert any("only the first 1 sections" in w for w in a["warnings"])


# ---------------------------------------------------------------- reruns never destroy human work

def test_rerun_replaces_untouched_output_and_keeps_reviewed_items(client, tender):
    analyze(client, tender)
    first = requirements(client, tender)
    reviewed = next(q for q in first if "bid bond" in q["title"])
    r = client.patch(f"/api/requirements/{reviewed['id']}", headers=ORG_A,
                     json={"status": "partially_compliant", "comment": "Bond arranged for 1%", "draftResponse": "We will provide it."})
    assert r.status_code == 200
    client.post(f"/api/tenders/{tender}/clarifications", json={"question": "Is a 1% bond acceptable?"}, headers=ORG_A)

    analyze(client, tender)
    second = requirements(client, tender)
    assert len(second) == 7 and len({q["reqCode"] for q in second}) == 7  # no duplicates, no repeated codes
    kept = next(q for q in second if q["id"] == reviewed["id"])
    assert kept["status"] == "partially_compliant" and kept["statusSetByHuman"] and kept["draftResponse"]
    assert kept["aiAssessment"]["status"] == "not_assessed" and len(kept["decisions"]) == 1
    assert sum(q["id"] in {f["id"] for f in first} for q in second) == 1  # the 6 untouched ones were regenerated

    cl = client.get(f"/api/tenders/{tender}/clarifications", headers=ORG_A).json()["items"]
    # the person's question (CL-002) survived; regenerated drafts continue the numbering, so CL-001 is never reused
    assert [(c["ref"], c["createdByAi"]) for c in cl] == [("CL-002", False), ("CL-003", True)]
    assert len(client.get(f"/api/tenders/{tender}/checklist", headers=ORG_A).json()["items"]) == 3


# ---------------------------------------------------------------- human review

def test_status_change_is_recorded_and_ai_assessment_is_untouched(client, tender):
    analyze(client, tender)
    q = next(x for x in requirements(client, tender) if x["status"] == "needs_human_review")
    r = client.patch(f"/api/requirements/{q['id']}", json={"status": "non_compliant", "comment": "Cannot accept penalty"},
                     headers=ORG_A)
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "non_compliant" and body["statusSetByHuman"] is True
    assert body["aiAssessment"]["status"] == "needs_human_review"
    (d,) = body["decisions"]
    assert (d["fromStatus"], d["toStatus"], d["comment"]) == ("needs_human_review", "non_compliant", "Cannot accept penalty")


def test_comment_is_required_to_mark_a_flagged_requirement_compliant(client, tender):
    analyze(client, tender)
    q = next(x for x in requirements(client, tender) if x["status"] == "needs_human_review")
    r = client.patch(f"/api/requirements/{q['id']}", json={"status": "compliant"}, headers=ORG_A)
    assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == "comment"
    assert client.patch(f"/api/requirements/{q['id']}", json={"status": "compliant", "comment": "Verified with legal"},
                        headers=ORG_A).status_code == 200


def test_requirement_edits_validate_input(client, tender):
    analyze(client, tender)
    q = requirements(client, tender)[0]
    assert client.patch(f"/api/requirements/{q['id']}", json={"status": "great"}, headers=ORG_A).status_code == 422
    assert client.patch(f"/api/requirements/{q['id']}", json={"riskSeverity": "Extreme"}, headers=ORG_A).status_code == 422
    assert client.patch(f"/api/requirements/{q['id']}", json={"draftResponse": None}, headers=ORG_A).status_code == 422
    ok = client.patch(f"/api/requirements/{q['id']}", json={"riskSeverity": "high", "riskNote": "x", "responseApproved": True},
                      headers=ORG_A).json()
    assert ok["riskSeverity"] == "High" and ok["responseApproved"] is True and ok["status"] == q["status"]


def test_requirement_filters(client, tender):
    analyze(client, tender)
    assert len(requirements(client, tender, category="Commercial")) == 1
    assert len(requirements(client, tender, category="commercial")) == 1
    assert len(requirements(client, tender, status="needs_human_review")) == 1
    assert len(requirements(client, tender, q="liquidated")) == 1
    assert len(requirements(client, tender, mandatory="true")) == 7 and requirements(client, tender, mandatory="false") == []
    assert client.get(f"/api/tenders/{tender}/requirements?category=Nope", headers=ORG_A).status_code == 422
    assert client.get(f"/api/tenders/{tender}/requirements?status=bogus", headers=ORG_A).status_code == 422


def test_deleting_the_source_document_keeps_the_evidence_text(client, tender):
    analyze(client, tender)
    doc = client.get(f"/api/tenders/{tender}/documents", headers=ORG_A).json()["items"][0]
    client.delete(f"/api/documents/{doc['id']}", headers=ORG_A)
    q = requirements(client, tender)[0]
    assert q["sourceRemoved"] is True and q["sourceQuote"]


# ---------------------------------------------------------------- clarifications and the rest

def test_manual_clarification_numbering_and_validation(client, tender_id):
    r = client.post(f"/api/tenders/{tender_id}/clarifications", headers=ORG_A,
                    json={"question": "What is the retention percentage?", "category": "Commercial", "priority": "High",
                          "clauseRef": "2.1", "pageNumber": 2})
    assert r.status_code == 201
    b = r.json()
    assert (b["ref"], b["status"], b["category"], b["priority"], b["createdByAi"]) == ("CL-001", "draft", "Commercial", "High", False)
    assert client.post(f"/api/tenders/{tender_id}/clarifications", json={"question": "Another"}, headers=ORG_A).json()["ref"] == "CL-002"
    bad = client.post(f"/api/tenders/{tender_id}/clarifications", headers=ORG_A,
                      json={"question": "x", "category": "Weather", "priority": "Urgent"})
    assert bad.status_code == 422 and {d["field"] for d in bad.json()["error"]["details"]} == {"category", "priority"}
    assert client.post(f"/api/tenders/{tender_id}/clarifications", json={"question": ""}, headers=ORG_A).status_code == 422
    assert client.post(f"/api/tenders/{tender_id}/clarifications", headers=ORG_A,
                       json={"question": "x", "requirementId": str(uuid.uuid4())}).status_code == 422


def test_reviews_start_empty(client, tender_id):
    assert client.get(f"/api/tenders/{tender_id}/reviews", headers=ORG_A).json() == {"items": [], "total": 0}


def test_everything_is_isolated_between_organisations(client, tender):
    job = analyze(client, tender)
    q = requirements(client, tender)[0]
    for path in (f"/api/analysis-jobs/{job['id']}",):
        assert client.get(path, headers=ORG_B).status_code == 404
    for suffix in ("analysis", "requirements", "checklist", "missing-documents", "clarifications", "deadlines", "reviews"):
        assert client.get(f"/api/tenders/{tender}/{suffix}", headers=ORG_B).status_code == 404, suffix
    assert client.post(f"/api/tenders/{tender}/analyze", json={}, headers=ORG_B).status_code == 404
    assert client.patch(f"/api/requirements/{q['id']}", json={"riskNote": "x"}, headers=ORG_B).status_code == 404
    assert client.post(f"/api/tenders/{tender}/clarifications", json={"question": "x"}, headers=ORG_B).status_code == 404
