import uuid

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import Ctx
from app.core.errors import AppError, NotFound
from app.models import ComplianceDecision, ComplianceReview, Requirement, Tender, TenderDocument
from app.schemas.display import CATEGORY_IN, CATEGORY_OUT, SEVERITY_IN, SEVERITY_OUT, lower_in
from app.schemas.requirement import (
    AiAssessment, DecisionOut, RequirementList, RequirementOut, RequirementUpdate, SourceRef,
)
from app.services.activity_service import log_activity


def _build(db: Session, reqs: list[Requirement]) -> list[RequirementOut]:
    if not reqs:
        return []
    ids = [r.id for r in reqs]
    reviews = {r.requirement_id: r for r in db.scalars(select(ComplianceReview).where(
        ComplianceReview.requirement_id.in_(ids)))}
    decisions: dict[uuid.UUID, list[ComplianceDecision]] = {}
    for d in db.scalars(select(ComplianceDecision).where(
            ComplianceDecision.review_id.in_([r.id for r in reviews.values()] or [uuid.uuid4()]))
            .order_by(ComplianceDecision.created_at)):
        decisions.setdefault(d.review_id, []).append(d)
    names = {d.id: d.file_name for d in db.scalars(select(TenderDocument).where(
        TenderDocument.id.in_({r.source_document_id for r in reqs if r.source_document_id} or [uuid.uuid4()])))}
    out = []
    for r in reqs:
        rv = reviews[r.id]
        out.append(RequirementOut(
            id=r.id, req_code=r.req_code, tender_id=r.tender_id, title=r.title, summary=r.description,
            category=CATEGORY_OUT[r.category], obligation=r.obligation, clause_ref=r.clause_ref,
            section_ref=r.section_ref, page_number=r.page_number,
            source=SourceRef(document_id=r.source_document_id, file_name=names.get(r.source_document_id),
                             page_number=r.page_number, section_ref=r.section_ref, clause_ref=r.clause_ref,
                             source_text=r.source_text),
            source_quote=r.source_text, source_removed=r.source_removed, status=rv.effective_status,
            risk_severity=SEVERITY_OUT[r.risk_severity], risk_note=r.risk_note, confidence=r.confidence,
            owner_id=r.owner_id, draft_response=r.draft_response, response_approved=r.response_approved,
            status_set_by_human=rv.status_set_by_human,
            ai_assessment=AiAssessment(status=rv.ai_status, confidence=rv.ai_confidence, rationale=rv.ai_rationale,
                                       evidence=rv.ai_evidence or []),
            decisions=[DecisionOut(id=d.id, by=d.decided_by, from_status=d.from_status, to_status=d.to_status,
                                   comment=d.comment, at=d.created_at) for d in decisions.get(rv.id, [])]))
    return out


def list_requirements(db: Session, ctx: Ctx, tender: Tender, *, category=None, status=None, mandatory=None,
                      q=None, limit=500, offset=0) -> RequirementList:
    cond = [Requirement.tender_id == tender.id, Requirement.organization_id == ctx.org_id]
    if category:
        cat = lower_in(CATEGORY_IN, category)
        if cat is None:
            raise AppError("validation_error", "Unknown category", 422, [{"field": "category", "message": "unknown"}])
        cond.append(Requirement.category == cat)
    if mandatory is not None:
        cond.append(Requirement.obligation == "mandatory" if mandatory else Requirement.obligation != "mandatory")
    if q:
        like = f"%{q.strip()}%"
        cond.append(or_(Requirement.title.ilike(like), Requirement.description.ilike(like),
                        Requirement.source_text.ilike(like), Requirement.req_code.ilike(like)))
    stmt = select(Requirement).where(*cond).order_by(Requirement.created_at, Requirement.req_code)
    if status:
        stmt = stmt.join(ComplianceReview, ComplianceReview.requirement_id == Requirement.id).where(
            ComplianceReview.effective_status == status)
    rows = list(db.scalars(stmt))
    return RequirementList(items=_build(db, rows[offset: offset + limit]), total=len(rows))


def update_requirement(db: Session, ctx: Ctx, requirement_id: uuid.UUID, data: RequirementUpdate) -> RequirementOut:
    req = db.scalar(select(Requirement).where(Requirement.id == requirement_id,
                                              Requirement.organization_id == ctx.org_id))
    if req is None:
        raise NotFound("Requirement")
    review = db.scalar(select(ComplianceReview).where(ComplianceReview.requirement_id == req.id))
    changes = data.model_dump(exclude_unset=True)
    details: list[str] = []

    new_status = changes.get("status")
    if new_status is not None and new_status != review.effective_status:
        comment = (changes.get("comment") or "").strip()
        if new_status == "compliant" and review.effective_status in ("non_compliant", "needs_human_review") and not comment:
            raise AppError("validation_error", "A comment is required to mark this requirement compliant", 422,
                           [{"field": "comment", "message": "required when moving to compliant"}])
        db.add(ComplianceDecision(organization_id=ctx.org_id, review_id=review.id, decided_by=ctx.user_id,
                                  from_status=review.effective_status, to_status=new_status, comment=comment))
        review.effective_status, review.status_set_by_human = new_status, True
        details.append("status")
    if "risk_severity" in changes:
        sev = lower_in(SEVERITY_IN, changes["risk_severity"])
        if sev is None:
            raise AppError("validation_error", "riskSeverity must be Low, Medium or High", 422,
                           [{"field": "riskSeverity", "message": "must be Low, Medium or High"}])
        req.risk_severity = sev
        details.append("riskSeverity")
    for field, attr in (("risk_note", "risk_note"), ("owner_id", "owner_id"), ("draft_response", "draft_response"),
                        ("response_approved", "response_approved")):
        if field in changes:
            value = changes[field]
            if value is None and attr in ("risk_note", "draft_response", "response_approved"):
                raise AppError("validation_error", f"{field} cannot be null", 422)
            setattr(req, attr, value)
            details.append(field)
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="requirement.updated", entity_type="requirement",
                 entity_id=req.id, tender_id=req.tender_id, details={"fields": details})
    db.commit()
    return _build(db, [req])[0]
