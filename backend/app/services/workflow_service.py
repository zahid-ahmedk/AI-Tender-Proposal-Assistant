import re
import uuid
from datetime import date, datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import Ctx
from app.core.errors import AppError, Conflict, NotFound
from app.models import (
    ChecklistItem, Clarification, Deadline, MissingDocument, Requirement, ReviewAssignment, Tender, User,
)
from app.models import enums
from app.schemas.display import CATEGORY_IN, CATEGORY_OUT, GROUP_OUT, SEVERITY_IN, SEVERITY_OUT, lower_in

from app.schemas.workflow import (
    ChecklistEvidence, ChecklistItemCreate, ChecklistItemOut, ChecklistItemUpdate, ChecklistResponse,
    ClarificationCreate, ClarificationList, ClarificationOut, ClarificationUpdate, DeadlineCreate, DeadlineResponse,
    DeadlineUpdate, MilestoneOut, MissingDocumentList, ReferencedDocumentOut, ReferencedDocumentUpdate,
    ReviewAssignmentOut, ReviewList, SignOffCreate, SubmissionDeadline,
)
from app.services.activity_service import log_activity

GROUP_IN = {v.lower(): k for k, v in GROUP_OUT.items()}


def _scope(model, tender: Tender, ctx: Ctx):
    return [model.tender_id == tender.id, model.organization_id == ctx.org_id]


def _referenced(m: MissingDocument) -> ReferencedDocumentOut:
    return ReferencedDocumentOut(
        id=m.id, label=m.label, clause_ref=m.clause_ref, page_number=m.page_number, quote=m.evidence_text,
        requirement_id=m.requirement_id, missing_from_package=m.availability == "missing_from_package",
        resolved=m.review_status == "resolved", availability=m.availability, review_status=m.review_status)


def list_missing(db: Session, ctx: Ctx, tender: Tender) -> MissingDocumentList:
    rows = db.scalars(select(MissingDocument).where(*_scope(MissingDocument, tender, ctx))
                      .order_by(MissingDocument.created_at, MissingDocument.label)).all()
    return MissingDocumentList(items=[_referenced(m) for m in rows], total=len(rows))


def get_checklist(db: Session, ctx: Ctx, tender: Tender) -> ChecklistResponse:
    rows = db.scalars(select(ChecklistItem).where(*_scope(ChecklistItem, tender, ctx))
                      .order_by(ChecklistItem.created_at, ChecklistItem.name)).all()
    items = [ChecklistItemOut(
        id=c.id, catalog_id=c.catalog_id, name=c.name, group=GROUP_OUT[c.group_name], source=c.source,
        status=c.status, owner_id=c.owner_id, note=c.note, mandatory=c.mandatory,
        evidence=ChecklistEvidence(clause_ref=c.evidence_clause_ref, page_number=c.evidence_page,
                                   quote=c.evidence_quote, requirement_id=c.evidence_requirement_id,
                                   mentions=c.evidence_mentions) if c.evidence_quote else None) for c in rows]
    return ChecklistResponse(items=items, referenced_documents=list_missing(db, ctx, tender).items)


def _clarification(c: Clarification) -> ClarificationOut:
    return ClarificationOut(
        id=c.id, ref=c.ref, question=c.question, category=CATEGORY_OUT[c.category], priority=SEVERITY_OUT[c.priority],
        status=c.status, kind=c.kind, owner_id=c.owner_id, clause_ref=c.clause_ref, page_number=c.page_number,
        requirement_id=c.requirement_id, created_at=c.created_at, submitted_at=c.submitted_at,
        answered_at=c.answered_at, response=c.response, created_by_ai=c.created_by_ai)


def list_clarifications(db: Session, ctx: Ctx, tender: Tender) -> ClarificationList:
    rows = db.scalars(select(Clarification).where(*_scope(Clarification, tender, ctx))
                      .order_by(Clarification.ref)).all()
    return ClarificationList(items=[_clarification(c) for c in rows], total=len(rows))


def create_clarification(db: Session, ctx: Ctx, tender: Tender, data: ClarificationCreate) -> ClarificationOut:
    category, priority = lower_in(CATEGORY_IN, data.category), lower_in(SEVERITY_IN, data.priority)
    problems = []
    if category is None:
        problems.append({"field": "category", "message": "must be Technical, Security, Legal, Commercial or General"})
    if priority is None:
        problems.append({"field": "priority", "message": "must be Low, Medium or High"})
    if data.requirement_id and db.scalar(select(Requirement.id).where(
            Requirement.id == data.requirement_id, Requirement.tender_id == tender.id,
            Requirement.organization_id == ctx.org_id)) is None:
        problems.append({"field": "requirementId", "message": "requirement not found in this tender"})
    if problems:
        raise AppError("validation_error", "Request validation failed", 422, problems)
    refs = db.scalars(select(Clarification.ref).where(Clarification.tender_id == tender.id)).all()
    number = max([int(m.group(1)) for r in refs if (m := re.fullmatch(r"CL-(\d+)", r))], default=0) + 1
    c = Clarification(organization_id=ctx.org_id, tender_id=tender.id, ref=f"CL-{number:03d}",
                      question=data.question.strip(), category=category, priority=priority, status="draft",
                      kind="other", owner_id=data.owner_id, clause_ref=data.clause_ref, page_number=data.page_number,
                      requirement_id=data.requirement_id, created_by_ai=False)
    db.add(c)
    db.flush()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="clarification.created",
                 entity_type="clarification", entity_id=c.id, tender_id=tender.id)
    db.commit()
    return _clarification(c)


def get_deadlines(db: Session, ctx: Ctx, tender: Tender) -> DeadlineResponse:
    rows = db.scalars(select(Deadline).where(*_scope(Deadline, tender, ctx), Deadline.kind != "submission")
                      .order_by(Deadline.due_date, Deadline.label)).all()
    return DeadlineResponse(
        submission=SubmissionDeadline(date=tender.deadline_date) if tender.deadline_date else None,
        items=[_milestone(d) for d in rows])


def list_reviews(db: Session, ctx: Ctx, tender: Tender) -> ReviewList:
    rows = db.scalars(select(ReviewAssignment).where(*_scope(ReviewAssignment, tender, ctx))
                      .order_by(ReviewAssignment.created_at)).all()
    return ReviewList(items=[_review_out(r) for r in rows], total=len(rows))


# ---------------------------------------------------------------- human edits: checklist and referenced documents

def _checklist_out(c: ChecklistItem) -> ChecklistItemOut:
    return ChecklistItemOut(
        id=c.id, catalog_id=c.catalog_id, name=c.name, group=GROUP_OUT[c.group_name], source=c.source,
        status=c.status, owner_id=c.owner_id, note=c.note, mandatory=c.mandatory,
        evidence=ChecklistEvidence(clause_ref=c.evidence_clause_ref, page_number=c.evidence_page,
                                   quote=c.evidence_quote, requirement_id=c.evidence_requirement_id,
                                   mentions=c.evidence_mentions) if c.evidence_quote else None)


def _get_item(db: Session, ctx: Ctx, item_id: uuid.UUID) -> ChecklistItem:
    c = db.scalar(select(ChecklistItem).where(ChecklistItem.id == item_id, ChecklistItem.organization_id == ctx.org_id))
    if c is None or db.get(Tender, c.tender_id) is None or db.get(Tender, c.tender_id).deleted_at is not None:
        raise NotFound("Checklist item")
    return c


def _check_owner(db: Session, ctx: Ctx, owner_id: uuid.UUID | None) -> None:
    if owner_id is not None and db.scalar(select(User.id).where(
            User.id == owner_id, User.organization_id == ctx.org_id)) is None:
        raise AppError("validation_error", "Request validation failed", 422,
                       [{"field": "ownerId", "message": "no such person in this organisation"}])


def update_checklist_item(db: Session, ctx: Ctx, item_id: uuid.UUID, data: ChecklistItemUpdate) -> ChecklistItemOut:
    c = _get_item(db, ctx, item_id)
    changes = data.model_dump(exclude_unset=True)
    if "status" in changes:
        status = (changes["status"] or "").strip().lower()
        if status not in enums.CHECKLIST_STATUSES:
            raise AppError("validation_error", "Request validation failed", 422, [
                {"field": "status", "message": "must be missing, in_progress, ready or not_applicable"}])
        c.status = status
    if "owner_id" in changes:
        _check_owner(db, ctx, changes["owner_id"])
        c.owner_id = changes["owner_id"]
    if "note" in changes:
        if changes["note"] is None:
            raise AppError("validation_error", "note cannot be null", 422, [{"field": "note", "message": "cannot be null"}])
        c.note = changes["note"]
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="checklist.updated", entity_type="checklist_item",
                 entity_id=c.id, tender_id=c.tender_id, details={"fields": sorted(changes)})
    db.commit()
    return _checklist_out(c)


def create_checklist_item(db: Session, ctx: Ctx, tender: Tender, data: ChecklistItemCreate) -> ChecklistItemOut:
    group = GROUP_IN.get(data.group.strip().lower())
    name = data.name.strip()
    problems = []
    if group is None:
        problems.append({"field": "group", "message": "must be " + ", ".join(GROUP_OUT.values())})
    if not name:
        problems.append({"field": "name", "message": "must not be empty"})
    if problems:
        raise AppError("validation_error", "Request validation failed", 422, problems)
    c = ChecklistItem(organization_id=ctx.org_id, tender_id=tender.id, name=name, group_name=group, source="manual",
                      status="missing", note="")
    db.add(c)
    db.flush()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="checklist.created", entity_type="checklist_item",
                 entity_id=c.id, tender_id=tender.id)
    db.commit()
    return _checklist_out(c)


def delete_checklist_item(db: Session, ctx: Ctx, item_id: uuid.UUID) -> None:
    """Only items a person added can be removed. Detected and standard items are marked not applicable instead."""
    c = _get_item(db, ctx, item_id)
    if c.source != "manual":
        raise Conflict("Only items added by hand can be removed. Set this one to not applicable instead.")
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="checklist.deleted", entity_type="checklist_item",
                 entity_id=c.id, tender_id=c.tender_id, details={"name": c.name})
    db.delete(c)
    db.commit()


def update_referenced_document(db: Session, ctx: Ctx, doc_id: uuid.UUID, data: ReferencedDocumentUpdate) -> ReferencedDocumentOut:
    m = db.scalar(select(MissingDocument).where(MissingDocument.id == doc_id, MissingDocument.organization_id == ctx.org_id))
    if m is None or db.get(Tender, m.tender_id).deleted_at is not None:
        raise NotFound("Referenced document")
    changes = data.model_dump(exclude_unset=True)
    if changes.get("resolved") is not None:
        m.review_status = "resolved" if changes["resolved"] else "open"
        m.resolved_by = ctx.user_id if changes["resolved"] else None
        m.resolved_at = datetime.now(timezone.utc) if changes["resolved"] else None
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="referenced_document.updated",
                 entity_type="missing_document", entity_id=m.id, tender_id=m.tender_id, details={"fields": sorted(changes)})
    db.commit()
    return _referenced(m)


# ---------------------------------------------------------------- human edits: clarifications


def _get_clarification(db: Session, ctx: Ctx, clarification_id: uuid.UUID) -> Clarification:
    c = db.scalar(select(Clarification).where(Clarification.id == clarification_id,
                                              Clarification.organization_id == ctx.org_id))
    tender = db.get(Tender, c.tender_id) if c else None
    if c is None or tender is None or tender.deleted_at is not None:
        raise NotFound("Clarification")
    return c


def update_clarification(db: Session, ctx: Ctx, clarification_id: uuid.UUID, data: ClarificationUpdate) -> ClarificationOut:
    c = _get_clarification(db, ctx, clarification_id)
    changes = data.model_dump(exclude_unset=True)
    problems = []
    for field in ("question", "category", "priority", "status", "response"):
        if field in changes and changes[field] is None:
            problems.append({"field": field, "message": "cannot be null"})
    if "category" in changes and changes["category"] is not None and lower_in(CATEGORY_IN, changes["category"]) is None:
        problems.append({"field": "category", "message": "must be Technical, Security, Legal, Commercial or General"})
    if "priority" in changes and changes["priority"] is not None and lower_in(SEVERITY_IN, changes["priority"]) is None:
        problems.append({"field": "priority", "message": "must be Low, Medium or High"})
    status = (changes.get("status") or "").strip().lower() if "status" in changes else None
    if status is not None and status not in enums.CLARIFICATION_STATUSES:
        problems.append({"field": "status", "message": "must be draft, submitted, answered or closed"})
    if problems:
        raise AppError("validation_error", "Request validation failed", 422, problems)
    if "owner_id" in changes:
        _check_owner(db, ctx, changes["owner_id"])
        c.owner_id = changes["owner_id"]
    if "question" in changes:
        if not changes["question"].strip():
            raise AppError("validation_error", "Request validation failed", 422,
                           [{"field": "question", "message": "cannot be empty"}])
        c.question = changes["question"].strip()
    if "category" in changes:
        c.category = lower_in(CATEGORY_IN, changes["category"])
    if "priority" in changes:
        c.priority = lower_in(SEVERITY_IN, changes["priority"])
    if "response" in changes:
        c.response = changes["response"]
    if status is not None:
        # Same rules as the screen: moving back clears the later dates, moving forward stamps the first time only.
        now = datetime.now(timezone.utc)
        c.status = status
        if status == "draft":
            c.submitted_at = None
            c.answered_at = None
        elif status == "submitted":
            c.submitted_at = c.submitted_at or now
            c.answered_at = None
        else:
            c.submitted_at = c.submitted_at or now
            if status == "answered":
                c.answered_at = c.answered_at or now
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="clarification.updated", entity_type="clarification",
                 entity_id=c.id, tender_id=c.tender_id, details={"fields": sorted(changes)})
    db.commit()
    return _clarification(c)


def delete_clarification(db: Session, ctx: Ctx, clarification_id: uuid.UUID) -> None:
    c = _get_clarification(db, ctx, clarification_id)
    if c.status != "draft":
        raise Conflict("A question that was already sent to the client cannot be deleted. Close it instead.")
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="clarification.deleted", entity_type="clarification",
                 entity_id=c.id, tender_id=c.tender_id, details={"ref": c.ref})
    db.delete(c)
    db.commit()


# ---------------------------------------------------------------- human edits: deadlines


def _milestone(d: Deadline) -> MilestoneOut:
    return MilestoneOut(id=d.id, kind=d.kind, label=d.label, date=d.due_date, done=d.done, source=d.source,
                        clause_ref=d.clause_ref, page_number=d.page_number)


def _get_deadline(db: Session, ctx: Ctx, deadline_id: uuid.UUID) -> Deadline:
    d = db.scalar(select(Deadline).where(Deadline.id == deadline_id, Deadline.organization_id == ctx.org_id))
    tender = db.get(Tender, d.tender_id) if d else None
    if d is None or tender is None or tender.deleted_at is not None or d.kind == "submission":
        raise NotFound("Deadline")
    return d


def create_deadline(db: Session, ctx: Ctx, tender: Tender, data: DeadlineCreate) -> MilestoneOut:
    kind = data.kind.strip().lower()
    if kind not in enums.DEADLINE_KINDS or kind == "submission":
        raise AppError("validation_error", "Request validation failed", 422, [{
            "field": "kind", "message": "must be clarification_cutoff, site_visit, bid_decision, internal_review, "
                                         "addendum or custom (the submission date is edited on the tender)"}])
    d = Deadline(organization_id=ctx.org_id, tender_id=tender.id, kind=kind, label=data.label.strip(),
                 due_date=data.date, done=False, source="manual")
    db.add(d)
    db.flush()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="deadline.created", entity_type="deadline",
                 entity_id=d.id, tender_id=tender.id)
    db.commit()
    return _milestone(d)


def update_deadline(db: Session, ctx: Ctx, deadline_id: uuid.UUID, data: DeadlineUpdate) -> MilestoneOut:
    d = _get_deadline(db, ctx, deadline_id)
    changes = data.model_dump(exclude_unset=True)
    if any(changes.get(k) is None for k in changes):
        raise AppError("validation_error", "Request validation failed", 422,
                       [{"field": k, "message": "cannot be null"} for k in changes if changes[k] is None])
    if "label" in changes:
        d.label = changes["label"].strip()
    if "date" in changes:
        d.due_date = changes["date"]
    if "done" in changes:
        d.done = changes["done"]
    if ("label" in changes or "date" in changes) and d.source == "detected":
        # A person changed what the AI found, so a rerun must not replace it.
        d.source = "manual"
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="deadline.updated", entity_type="deadline",
                 entity_id=d.id, tender_id=d.tender_id, details={"fields": sorted(changes)})
    db.commit()
    return _milestone(d)


def delete_deadline(db: Session, ctx: Ctx, deadline_id: uuid.UUID) -> None:
    d = _get_deadline(db, ctx, deadline_id)
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="deadline.deleted", entity_type="deadline",
                 entity_id=d.id, tender_id=d.tender_id, details={"label": d.label})
    db.delete(d)
    db.commit()


# ---------------------------------------------------------------- human edits: sign-off


def _review_out(r: ReviewAssignment) -> ReviewAssignmentOut:
    return ReviewAssignmentOut(
        id=r.id, kind=r.kind, requirement_id=r.requirement_id, checklist_item_id=r.checklist_item_id,
        assignee_id=r.assignee_id, status=r.status, due_at=r.due_at, note=r.note, open_items=r.open_items,
        created_at=r.created_at)


def sign_off_tender(db: Session, ctx: Ctx, tender: Tender, data: SignOffCreate) -> ReviewAssignmentOut:
    note = data.note.strip()
    if data.open_items > 0 and not note:
        raise AppError("validation_error", "Request validation failed", 422, [{
            "field": "note", "message": "required when the bid is released with open items"}])
    # One sign-off per tender: signing again replaces the earlier record (the activity log keeps the history).
    for old in db.scalars(select(ReviewAssignment).where(*_scope(ReviewAssignment, tender, ctx),
                                                         ReviewAssignment.kind == "sign_off")).all():
        db.delete(old)
    r = ReviewAssignment(organization_id=ctx.org_id, tender_id=tender.id, kind="sign_off", assignee_id=ctx.user_id,
                         assigned_by=ctx.user_id, status="done", note=note, open_items=data.open_items)
    db.add(r)
    db.flush()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="tender.signed_off", entity_type="tender",
                 entity_id=tender.id, tender_id=tender.id, details={"openItems": data.open_items})
    db.commit()
    return _review_out(r)


def revoke_sign_off(db: Session, ctx: Ctx, tender: Tender) -> None:
    rows = db.scalars(select(ReviewAssignment).where(*_scope(ReviewAssignment, tender, ctx),
                                                     ReviewAssignment.kind == "sign_off")).all()
    if not rows:
        raise NotFound("Sign-off")
    for r in rows:
        db.delete(r)
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="tender.sign_off_revoked", entity_type="tender",
                 entity_id=tender.id, tender_id=tender.id)
    db.commit()
