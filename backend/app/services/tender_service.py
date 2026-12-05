import uuid
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import Ctx
from app.core.errors import AppError, Conflict, NotFound
from app.models import ChecklistItem, Clarification, DocumentVersion, Requirement, Tender, TenderDocument
from app.schemas.tender import NON_NULLABLE_FIELDS, TenderCounts, TenderCreate, TenderOut, TenderUpdate
from app.services.activity_service import log_activity


def get_tender(db: Session, ctx: Ctx, tender_id: uuid.UUID) -> Tender:
    """Organisation isolation: a tender from another organisation is reported as not found."""
    t = db.scalar(select(Tender).where(
        Tender.id == tender_id, Tender.organization_id == ctx.org_id, Tender.deleted_at.is_(None)))
    if t is None:
        raise NotFound("Tender")
    return t


def _counts(db: Session, t: Tender) -> TenderCounts:
    def n(stmt) -> int:
        return db.scalar(stmt) or 0
    return TenderCounts(
        documents=n(select(func.count()).select_from(TenderDocument).where(
            TenderDocument.tender_id == t.id, TenderDocument.deleted_at.is_(None))),
        requirements=n(select(func.count()).select_from(Requirement).where(Requirement.tender_id == t.id)),
        open_checklist=n(select(func.count()).select_from(ChecklistItem).where(
            ChecklistItem.tender_id == t.id, ChecklistItem.status.in_(("missing", "in_progress")))),
        open_clarifications=n(select(func.count()).select_from(Clarification).where(
            Clarification.tender_id == t.id, Clarification.status.in_(("draft", "submitted")))),
    )


def to_out(db: Session, t: Tender) -> TenderOut:
    out = TenderOut.model_validate(t)
    out.counts = _counts(db, t)
    return out


def _ensure_ref_free(db: Session, ctx: Ctx, ref: str | None, exclude: uuid.UUID | None = None) -> None:
    if not ref:
        return
    q = select(Tender.id).where(Tender.organization_id == ctx.org_id, Tender.ref_number == ref,
                                Tender.deleted_at.is_(None))
    if exclude:
        q = q.where(Tender.id != exclude)
    if db.scalar(q) is not None:
        raise Conflict(f"A tender with reference number '{ref}' already exists")


def create_tender(db: Session, ctx: Ctx, data: TenderCreate) -> Tender:
    ref = (data.ref_number or "").strip() or None
    _ensure_ref_free(db, ctx, ref)
    t = Tender(
        organization_id=ctx.org_id, ref_number=ref, title=data.title, issuing_authority=data.issuing_authority,
        sector=data.sector, contract_value=Decimal(str(data.contract_value)) if data.contract_value is not None else None,
        currency=data.currency.upper(), deadline_date=data.deadline_date, stage="extracting",
    )
    db.add(t)
    db.flush()
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="tender.created",
                 entity_type="tender", entity_id=t.id, tender_id=t.id)
    db.commit()
    return t


def list_tenders(db: Session, ctx: Ctx, *, stage: str | None, q: str | None, limit: int, offset: int):
    cond = [Tender.organization_id == ctx.org_id, Tender.deleted_at.is_(None)]
    if stage:
        cond.append(Tender.stage == stage)
    if q:
        like = f"%{q.strip()}%"
        cond.append(or_(Tender.title.ilike(like), Tender.ref_number.ilike(like), Tender.issuing_authority.ilike(like)))
    total = db.scalar(select(func.count()).select_from(Tender).where(*cond)) or 0
    rows = db.scalars(select(Tender).where(*cond).order_by(Tender.created_at.desc()).limit(limit).offset(offset)).all()
    return rows, total


def update_tender(db: Session, ctx: Ctx, tender_id: uuid.UUID, data: TenderUpdate) -> Tender:
    t = get_tender(db, ctx, tender_id)
    changes = data.model_dump(exclude_unset=True)
    for field in NON_NULLABLE_FIELDS:
        if field in changes and changes[field] is None:
            raise AppError("validation_error", f"{field} cannot be null", 422,
                           [{"field": field, "message": "cannot be null"}])
    if "ref_number" in changes:
        changes["ref_number"] = (changes["ref_number"] or "").strip() or None
        _ensure_ref_free(db, ctx, changes["ref_number"], exclude=t.id)
    if changes.get("contract_value") is not None:
        changes["contract_value"] = Decimal(str(changes["contract_value"]))
    if "currency" in changes:
        changes["currency"] = changes["currency"].upper()
    if "contact_details" in changes and data.contact_details is not None:
        changes["contact_details"] = data.contact_details.model_dump(by_alias=True)
    for k, v in changes.items():
        setattr(t, k, v)
    log_activity(db, org_id=ctx.org_id, actor_id=ctx.user_id, action="tender.updated", entity_type="tender",
                 entity_id=t.id, tender_id=t.id, details={"fields": sorted(changes)})
    db.commit()
    db.refresh(t)
    return t
