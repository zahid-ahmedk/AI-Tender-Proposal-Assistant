"""The AI analysis pipeline.

  blocks (stored text) -> chunks -> model calls per stage -> schema validation -> source verification
  -> one database transaction -> compliance/checklist/clarification/deadline records.

Rules this module enforces:
  * The model never sets compliance. Every requirement starts as not_assessed (or needs_human_review).
  * Page, section and clause come from the stored block, not from the model.
  * Items whose quote cannot be found in the text are dropped and counted, never stored as fact.
  * A rerun never overwrites or deletes anything a person has touched.
"""
import hashlib
import logging
import re
import time
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import Ctx
from app.core.config import get_settings
from app.core.errors import AppError, Conflict
from app.models import (
    AnalysisJob, ChecklistItem, Clarification, ComplianceReview, Deadline, DocumentBlock, DocumentVersion,
    EvidenceDocument, MissingDocument, Organization, Requirement, Tender, TenderDocument,
)
from app.schemas.display import CATEGORY_OUT, GROUP_OUT
from app.schemas.llm_output import StageParseError, parse_stage
from app.services.activity_service import log_activity
from app.services.llm.base import LLMClient, LLMError
from app.services.prompts import PROMPT_VERSION, PromptBlock, build_prompts, chunk_blocks
from app.services.source_verify import Located, locate, norm

log = logging.getLogger("tenderiq.analysis")
RETRIES = 2  # extra attempts for transient provider errors
SUBMISSION_TYPES = {
    "form": "forms", "certification": "certifications", "registration": "registrations",
    "technical_proposal": "technicalProposal", "financial_proposal": "financialProposal",
    "supporting_document": "supportingDocuments", "instruction": "instructions",
}


class AnalysisFailure(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


# ---------------------------------------------------------------- start

def start_analysis(db: Session, ctx: Ctx, tender: Tender, client: LLMClient) -> AnalysisJob:
    org = db.get(Organization, ctx.org_id)
    if client.external and not (org and org.llm_external_allowed):
        raise AppError("external_llm_not_allowed",
                       "This organisation has not approved sending tender text to an external AI provider", 403)
    busy = db.scalar(select(AnalysisJob.id).where(
        AnalysisJob.tender_id == tender.id, AnalysisJob.status.in_(("queued", "running"))))
    if busy:
        raise Conflict("An analysis is already running for this tender")

    docs = db.execute(select(TenderDocument, DocumentVersion).join(
        DocumentVersion, DocumentVersion.document_id == TenderDocument.id).where(
        TenderDocument.tender_id == tender.id, TenderDocument.deleted_at.is_(None))).all()
    if not docs:
        raise Conflict("Upload at least one document before analysing")
    if any(v.processing_status in ("uploaded", "extracting") for _, v in docs):
        raise Conflict("Documents are still being processed; try again in a moment")
    ready = [v for _, v in docs if v.processing_status == "extracted"]
    if not ready:
        raise Conflict("No document could be read; fix the failed documents first")

    fingerprint = hashlib.sha256("|".join(sorted(v.sha256 for v in ready)).encode()).hexdigest()
    job = AnalysisJob(organization_id=ctx.org_id, tender_id=tender.id, status="queued", stage="queued", progress=0,
                      llm_provider=client.name, llm_model=client.model, prompt_version=PROMPT_VERSION,
                      input_hash=fingerprint, requested_by=ctx.user_id)
    db.add(job)
    db.flush()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="analysis.requested", entity_type="analysis_job",
                 entity_id=job.id, tender_id=tender.id, details={"provider": client.name})
    db.commit()
    return job


# ---------------------------------------------------------------- run (background)

def run_analysis(session_factory, client: LLMClient, job_id: uuid.UUID, sleep=time.sleep) -> None:
    """Runs after the 202 response. Never raises: any failure is recorded on the job."""
    with session_factory() as db:
        job = db.get(AnalysisJob, job_id)
        if job is None or job.status != "queued":
            return
        job.status, job.started_at = "running", datetime.now(timezone.utc)
        db.commit()
        try:
            _execute(db, job, client, sleep)
        except AnalysisFailure as exc:
            db.rollback()
            _mark_failed(db, job_id, exc.code, exc.message)
        except Exception:
            log.exception("Analysis crashed for job %s", job_id)
            db.rollback()
            _mark_failed(db, job_id, "analysis_failed", "Unexpected error during analysis")


def _mark_failed(db: Session, job_id: uuid.UUID, code: str, message: str) -> None:
    job = db.get(AnalysisJob, job_id)
    job.status, job.error_message, job.finished_at = "failed", message, datetime.now(timezone.utc)
    job.result = {"errorCode": code}
    log_activity(db, org_id=job.organization_id, actor_id=None, action="analysis.failed", entity_type="analysis_job",
                 entity_id=job.id, tender_id=job.tender_id, details={"errorCode": code})
    db.commit()


def _progress(db: Session, job: AnalysisJob, stage: str, pct: int) -> None:
    job.stage, job.progress = stage, pct
    db.commit()


def recover_interrupted_work(session_factory) -> dict:
    """At startup: anything left 'running'/'extracting' belongs to a process that no longer exists."""
    with session_factory() as db:
        jobs = db.scalars(select(AnalysisJob).where(AnalysisJob.status.in_(("queued", "running")))).all()
        for j in jobs:
            j.status, j.finished_at = "failed", datetime.now(timezone.utc)
            j.error_message, j.result = "Interrupted by a server restart; run the analysis again", {"errorCode": "interrupted"}
        versions = db.scalars(select(DocumentVersion).where(
            DocumentVersion.processing_status.in_(("uploaded", "extracting")))).all()
        for v in versions:
            v.processing_status, v.error_code = "failed", "interrupted"
            v.error_message = "Reading was interrupted by a server restart; upload the file again"
        for e in db.scalars(select(EvidenceDocument).where(
                EvidenceDocument.processing_status.in_(("uploaded", "extracting")))):
            e.processing_status, e.error_code = "failed", "interrupted"
            e.error_message = "Reading was interrupted by a server restart; upload the file again"
            versions.append(e)
        db.commit()
        return {"jobs": len(jobs), "documents": len(versions)}


# ---------------------------------------------------------------- stages

def _gather_blocks(db: Session, tender: Tender) -> tuple[list[PromptBlock], list[str]]:
    docs = db.scalars(select(TenderDocument).where(
        TenderDocument.tender_id == tender.id, TenderDocument.deleted_at.is_(None)).order_by(TenderDocument.created_at)).all()
    blocks: list[PromptBlock] = []
    skipped: list[str] = []
    for doc in docs:
        version = db.scalars(select(DocumentVersion).where(DocumentVersion.document_id == doc.id)
                             .order_by(DocumentVersion.version_no.desc())).first()
        if version is None or version.processing_status != "extracted":
            skipped.append(doc.file_name)
            continue
        for b in db.scalars(select(DocumentBlock).where(DocumentBlock.document_version_id == version.id)
                            .order_by(DocumentBlock.block_index)):
            blocks.append(PromptBlock(
                ref=f"B{len(blocks) + 1}", block_id=b.id, version_id=version.id, document_id=doc.id,
                doc_name=doc.file_name, block_type=b.block_type, text=b.text, page_number=b.page_number,
                section_ref=b.section_ref, clause_ref=(b.meta or {}).get("clauseRef"), sheet_name=b.sheet_name,
                row_number=b.row_number, meta=b.meta or {}))
    return blocks, skipped


def _call_stage(client: LLMClient, stage: str, blocks: list[PromptBlock], sleep, stats: dict, warnings: list[str]):
    """One stage call with retries. Returns parsed items, or None if the model never gave a valid answer.
    Provider errors that cannot be retried (bad key, truncated output) stop the whole analysis."""
    correction = None
    for attempt in range(RETRIES + 2):
        system, user = build_prompts(stage, blocks, correction)
        try:
            stats["llmCalls"] += 1
            raw = client.complete_json(system=system, user=user)
        except LLMError as exc:
            if not exc.retryable:
                raise AnalysisFailure(exc.code, exc.message)
            if attempt >= RETRIES:
                raise AnalysisFailure(exc.code, f"{exc.message} (gave up after {attempt + 1} attempts)")
            sleep(get_settings().llm_retry_backoff_s * (attempt + 1))
            continue
        try:
            parsed, dropped = parse_stage(stage, raw)
            stats["droppedInvalid"] += dropped
            return parsed
        except StageParseError as exc:
            correction = str(exc)
            if attempt >= 1:  # one corrective retry for bad output, then give up on this stage
                break
    warnings.append(f"The AI gave no usable answer for stage '{stage}'; that part of the document may be incomplete.")
    return None


def _source(loc: Located) -> dict:
    b = loc.block
    return {"documentId": str(b.document_id), "fileName": b.doc_name, "pageNumber": b.page_number,
            "sectionRef": b.section_ref, "clauseRef": b.clause_ref, "sourceText": loc.source_text}


def _verified(item, scope: list[PromptBlock], stats: dict) -> Located | None:
    loc = locate(item.ref, item.quote, scope)
    if loc is None:
        stats["droppedUnverified"] += 1
    return loc


def _execute(db: Session, job: AnalysisJob, client: LLMClient, sleep) -> None:
    settings = get_settings()
    tender = db.get(Tender, job.tender_id)
    stats = {"llmCalls": 0, "droppedInvalid": 0, "droppedUnverified": 0, "chunks": 0}
    warnings: list[str] = []

    _progress(db, job, "preparing", 5)
    blocks, skipped = _gather_blocks(db, tender)
    if not blocks:
        raise AnalysisFailure("no_text", "There is no extracted text to analyse")
    for name in skipped:
        warnings.append(f"'{name}' was not analysed because it could not be read.")
    chunks, truncated = chunk_blocks(blocks, settings.llm_chunk_chars, settings.llm_max_chunks)
    if truncated:
        warnings.append(f"The package is very large; only the first {settings.llm_max_chunks} sections were analysed.")
    stats["chunks"] = len(chunks)

    # --- overview from the opening chunk
    _progress(db, job, "overview", 10)
    overview = _call_stage(client, "overview", chunks[0], sleep, stats, warnings)
    metadata, scope = _build_overview(overview, chunks[0], blocks, stats, warnings)

    # --- requirements + submission, chunk by chunk
    reqs, sub_items, ref_docs, deadlines, clars = [], [], [], [], []
    seen: dict[str, set] = {k: set() for k in ("req", "sub", "ref", "dl", "cl")}
    stage_ok = 1 if overview else 0
    for i, chunk in enumerate(chunks):
        _progress(db, job, "requirements", 15 + int(70 * i / len(chunks)))
        r = _call_stage(client, "requirements", chunk, sleep, stats, warnings)
        if r:
            stage_ok += 1
            for it in r["requirements"]:
                if (loc := _verified(it, chunk, stats)) and (key := norm(loc.source_text)[:160]) not in seen["req"]:
                    seen["req"].add(key)
                    reqs.append((it, loc))
        _progress(db, job, "submission", 15 + int(70 * (i + 0.5) / len(chunks)))
        s = _call_stage(client, "submission", chunk, sleep, stats, warnings)
        if s:
            stage_ok += 1
            for it in s["submission_items"]:
                if (loc := _verified(it, chunk, stats)) and (key := norm(it.name)) not in seen["sub"]:
                    seen["sub"].add(key)
                    sub_items.append((it, loc))
            for it in s["referenced_documents"]:
                if (loc := _verified(it, chunk, stats)) and (key := _label_key(it.label)) not in seen["ref"]:
                    seen["ref"].add(key)
                    ref_docs.append((it, loc))
            for it in s["deadlines"]:
                if (loc := _verified(it, chunk, stats)) and (key := (it.kind, it.date)) not in seen["dl"]:
                    seen["dl"].add(key)
                    deadlines.append((it, loc))
            for it in s["clarifications"]:
                if (loc := _verified(it, chunk, stats)) and (key := norm(it.question)[:160]) not in seen["cl"]:
                    seen["cl"].add(key)
                    clars.append((it, loc))
    if stage_ok == 0:
        raise AnalysisFailure("llm_no_valid_output", "The AI did not return any usable answer")

    # --- persist everything in one transaction
    _progress(db, job, "saving", 90)
    result = _persist(db, job, tender, blocks, metadata, scope, reqs, sub_items, ref_docs, deadlines, clars,
                      stats, warnings)
    job.status, job.stage, job.progress = "succeeded", "done", 100
    job.finished_at, job.result = datetime.now(timezone.utc), result
    log_activity(db, org_id=job.organization_id, actor_id=None, action="analysis.completed", entity_type="analysis_job",
                 entity_id=job.id, tender_id=tender.id, details=result["stats"])
    db.commit()


def _label_key(label: str) -> str:
    return re.sub(r"[\W_]+", " ", label.casefold()).strip()


def _parse_date(value: str | None) -> date | None:
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


def _build_overview(overview, head: list[PromptBlock], all_blocks, stats, warnings):
    """Keep only metadata whose quote is found in the text. Unverified values are reported, never shown as fact."""
    metadata = {"title": None, "refNumber": None, "issuingAuthority": None, "submissionDeadline": None,
                "submissionMethod": None, "contact": {"name": None, "email": None, "phone": None}, "sources": {}}
    scope = {"overview": "", "scopeOfWork": "", "technicalScope": "", "deliverables": [], "keyObligations": [],
             "milestones": []}
    if not overview:
        return metadata, scope
    names = {"title": "title", "ref_number": "refNumber", "issuing_authority": "issuingAuthority",
             "submission_deadline": "submissionDeadline", "submission_method": "submissionMethod"}
    for attr, key in names.items():
        sv = getattr(overview["metadata"], attr)
        if not sv or not sv.value:
            continue
        loc = locate(sv.ref, sv.quote, head)
        if loc is None:
            stats["droppedUnverified"] += 1
            warnings.append(f"The AI reported {key} but it could not be verified in the text, so it was not used.")
            continue
        value = sv.value
        if attr == "submission_deadline" and _parse_date(value) is None:
            warnings.append("The AI reported a submission deadline that is not a valid date, so it was not used.")
            continue
        metadata[key] = value
        metadata["sources"][key] = _source(loc)
    text = " ".join(b.text for b in head)
    contact = overview["metadata"].contact
    for field in ("name", "email", "phone"):  # contact details must literally appear in the text
        v = getattr(contact, field) if contact else None
        if v and norm(v) in norm(text):
            metadata["contact"][field] = v
    sc = overview["scope"]
    scope = {"overview": sc.overview, "scopeOfWork": sc.scope_of_work, "technicalScope": sc.technical_scope,
             "deliverables": sc.deliverables, "keyObligations": sc.key_obligations,
             "milestones": [{"label": m.label, "date": m.date} for m in sc.milestones]}
    return metadata, scope


# ---------------------------------------------------------------- persistence

def _next_number(existing: list[str], prefix: str) -> int:
    nums = [int(m.group(1)) for c in existing if (m := re.fullmatch(prefix + r"-(\d+)", c))]
    return max(nums, default=0) + 1


def _persist(db, job, tender, blocks, metadata, scope, reqs, sub_items, ref_docs, deadlines, clars, stats, warnings):
    org, tid = job.organization_id, tender.id

    # 1. Remove earlier AI output that no person has touched. Human-touched items are kept.
    old = db.scalars(select(Requirement).where(Requirement.tender_id == tid,
                                               Requirement.analysis_job_id.is_not(None))).all()
    reviews = {r.requirement_id: r for r in db.scalars(select(ComplianceReview).where(
        ComplianceReview.requirement_id.in_([r.id for r in old] or [uuid.uuid4()])))}
    kept_req_keys = set()
    for r in old:
        rv = reviews.get(r.id)
        touched = (rv and rv.status_set_by_human) or r.response_approved or r.owner_id or r.draft_response
        if touched:
            kept_req_keys.add(norm(r.source_text)[:160])
        else:
            db.delete(r)
    db.execute(delete(ChecklistItem).where(ChecklistItem.tender_id == tid, ChecklistItem.source == "detected",
                                           ChecklistItem.status == "missing", ChecklistItem.owner_id.is_(None),
                                           ChecklistItem.note == ""))
    db.execute(delete(MissingDocument).where(MissingDocument.tender_id == tid, MissingDocument.review_status == "open"))
    db.execute(delete(Clarification).where(Clarification.tender_id == tid, Clarification.created_by_ai.is_(True),
                                           Clarification.status == "draft", Clarification.owner_id.is_(None)))
    db.execute(delete(Deadline).where(Deadline.tender_id == tid, Deadline.source == "detected",
                                      Deadline.done.is_(False)))
    db.flush()

    kept_names = {norm(n) for n in db.scalars(select(ChecklistItem.name).where(ChecklistItem.tender_id == tid))}
    kept_refs = {_label_key(n) for n in db.scalars(select(MissingDocument.label).where(MissingDocument.tender_id == tid))}
    kept_cl = {norm(q)[:160] for q in db.scalars(select(Clarification.question).where(Clarification.tender_id == tid))}
    kept_dl = {(d.kind, d.due_date) for d in db.scalars(select(Deadline).where(Deadline.tender_id == tid))}
    req_codes = list(db.scalars(select(Requirement.req_code).where(Requirement.tender_id == tid)))
    cl_refs = list(db.scalars(select(Clarification.ref).where(Clarification.tender_id == tid)))
    n_req, n_cl = _next_number(req_codes, "REQ"), _next_number(cl_refs, "CL")

    # 2. Requirements + one compliance review each (never 'compliant')
    saved_reqs, high_risk = [], 0
    for it, loc in reqs:
        if norm(loc.source_text)[:160] in kept_req_keys:
            continue
        b = loc.block
        r = Requirement(
            organization_id=org, tender_id=tid, analysis_job_id=job.id, req_code=f"REQ-{n_req:03d}",
            title=it.title.strip(), description=it.description.strip() or it.title.strip(), category=it.category,
            obligation=it.obligation, risk_severity=it.risk, risk_note=it.risk_note, confidence=None,
            source_document_id=b.document_id, source_version_id=b.version_id, source_block_id=b.block_id,
            page_number=b.page_number, section_ref=b.section_ref, clause_ref=b.clause_ref, source_text=loc.source_text)
        n_req += 1
        db.add(r)
        db.flush()
        needs_review = it.obligation == "unclear" or it.risk == "high" or not loc.exact
        status = "needs_human_review" if needs_review else "not_assessed"
        why = ("Flagged for review: " + ", ".join(x for x in (
            "obligation is unclear" if it.obligation == "unclear" else "", "high risk" if it.risk == "high" else "",
            "source matched approximately" if not loc.exact else "") if x) + ".") if needs_review else \
            "No company evidence has been provided to assess this requirement against."
        db.add(ComplianceReview(organization_id=org, requirement_id=r.id, ai_status=status, ai_confidence=None,
                                ai_evidence=[], ai_rationale=why, analysis_job_id=job.id, effective_status=status))
        saved_reqs.append(r)
        high_risk += it.risk == "high"

    # 3. Checklist (documents to submit; instructions are not documents)
    all_headings = [norm(b.text) for b in blocks if b.block_type == "heading"]
    file_names = [_label_key(Path(b.doc_name).stem) for b in {b.document_id: b for b in blocks}.values()]
    checklist_saved = 0
    for it, loc in sub_items:
        if it.type == "instruction" or norm(it.name) in kept_names:
            continue
        kept_names.add(norm(it.name))
        b = loc.block
        db.add(ChecklistItem(
            organization_id=org, tender_id=tid, name=it.name.strip(), group_name=it.group, source="detected",
            status="missing", mandatory=it.mandatory, note="", evidence_clause_ref=b.clause_ref or b.section_ref,
            evidence_page=b.page_number, evidence_quote=loc.source_text, evidence_mentions=1))
        checklist_saved += 1

    # 4. Referenced documents; "missing" = nothing in the package carries that name
    missing_saved = 0
    for it, loc in ref_docs:
        key = _label_key(it.label)
        if key in kept_refs:
            continue
        kept_refs.add(key)
        present = any(key in n for n in file_names) or any(key in _label_key(h) for h in all_headings)
        b = loc.block
        db.add(MissingDocument(
            organization_id=org, tender_id=tid, label=it.label.strip(), evidence_text=loc.source_text,
            clause_ref=b.clause_ref or b.section_ref, page_number=b.page_number,
            availability="present" if present else "missing_from_package", review_status="open"))
        missing_saved += 1

    # 5. Clarifications (drafts for a person to review and send)
    cl_saved = 0
    for it, loc in clars:
        if norm(it.question)[:160] in kept_cl:
            continue
        kept_cl.add(norm(it.question)[:160])
        b = loc.block
        db.add(Clarification(
            organization_id=org, tender_id=tid, ref=f"CL-{n_cl:03d}", question=it.question.strip(),
            category=it.category, priority=it.priority, status="draft", kind=it.kind,
            clause_ref=b.clause_ref or b.section_ref, page_number=b.page_number, created_by_ai=True))
        n_cl += 1
        cl_saved += 1

    # 6. Deadlines. The submission deadline lives on the tender; other dates become milestones.
    dl_saved = 0
    sub_deadline = _parse_date(metadata["submissionDeadline"])
    for it, loc in deadlines:
        if it.kind == "submission":
            sub_deadline = sub_deadline or it.date
            continue
        if (it.kind, it.date) in kept_dl:
            continue
        kept_dl.add((it.kind, it.date))
        b = loc.block
        db.add(Deadline(organization_id=org, tender_id=tid, kind=it.kind, label=it.label.strip(), due_date=it.date,
                        done=False, source="detected", clause_ref=b.clause_ref or b.section_ref, page_number=b.page_number))
        dl_saved += 1

    # 7. Fill tender fields only where they are empty; never overwrite what a person entered
    if not tender.ref_number and metadata["refNumber"]:
        clash = db.scalar(select(Tender.id).where(
            Tender.organization_id == org, Tender.ref_number == metadata["refNumber"], Tender.deleted_at.is_(None)))
        if not clash:
            tender.ref_number = metadata["refNumber"]
    if not tender.deadline_date and sub_deadline:
        tender.deadline_date = sub_deadline
    if not tender.submission_method and metadata["submissionMethod"]:
        tender.submission_method = metadata["submissionMethod"]
    if not tender.contact_details and any(metadata["contact"].values()):
        tender.contact_details = metadata["contact"]
    if not tender.executive_summary and scope["overview"]:
        tender.executive_summary = scope["overview"]
    if tender.stage == "extracting":
        any_high = high_risk or db.scalar(select(func.count()).select_from(Requirement).where(
            Requirement.tender_id == tid, Requirement.risk_severity == "high"))
        tender.stage = "high_risk" if any_high else "in_review"

    # 8. The analysis payload served by GET /tenders/{id}/analysis
    grouped = {v: [] for v in SUBMISSION_TYPES.values()}
    for it, loc in sub_items:
        grouped[SUBMISSION_TYPES[it.type]].append({
            "name": it.name, "group": GROUP_OUT[it.group], "mandatory": it.mandatory, "source": _source(loc)})
    stats.update({"requirementsSaved": len(saved_reqs), "checklistItemsSaved": checklist_saved,
                  "referencedDocumentsSaved": missing_saved, "clarificationsSaved": cl_saved,
                  "deadlinesSaved": dl_saved})
    if stats["droppedUnverified"]:
        warnings.append(f"{stats['droppedUnverified']} item(s) were dropped because the AI's quote could not be "
                        "found in the document text.")
    if stats["droppedInvalid"]:
        warnings.append(f"{stats['droppedInvalid']} malformed item(s) from the AI were ignored.")
    return {"metadata": metadata, "scope": scope, "submissionRequirements": grouped, "stats": stats,
            "warnings": warnings, "provider": job.llm_provider, "model": job.llm_model}
