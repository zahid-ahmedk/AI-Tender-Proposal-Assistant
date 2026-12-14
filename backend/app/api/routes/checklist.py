import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, require_editor
from app.db.session import get_db
from app.schemas.workflow import (
    ChecklistItemCreate, ChecklistItemOut, ChecklistItemUpdate, ChecklistResponse, MissingDocumentList,
    ReferencedDocumentOut, ReferencedDocumentUpdate,
)
from app.services import workflow_service as svc
from app.services.tender_service import get_tender

router = APIRouter(tags=["checklist"])


@router.get("/tenders/{tender_id}/checklist", response_model=ChecklistResponse)
def checklist(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.get_checklist(db, ctx, get_tender(db, ctx, tender_id))


@router.get("/tenders/{tender_id}/missing-documents", response_model=MissingDocumentList)
def missing_documents(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return svc.list_missing(db, ctx, get_tender(db, ctx, tender_id))


@router.post("/tenders/{tender_id}/checklist", response_model=ChecklistItemOut, response_model_by_alias=True, status_code=201)
def create_item(tender_id: uuid.UUID, body: ChecklistItemCreate, ctx: Ctx = Depends(require_editor), db: Session = Depends(get_db)):
    return svc.create_checklist_item(db, ctx, get_tender(db, ctx, tender_id), body)


@router.patch("/checklist-items/{item_id}", response_model=ChecklistItemOut, response_model_by_alias=True)
def update_item(item_id: uuid.UUID, body: ChecklistItemUpdate, ctx: Ctx = Depends(require_editor), db: Session = Depends(get_db)):
    return svc.update_checklist_item(db, ctx, item_id, body)


@router.delete("/checklist-items/{item_id}", status_code=204)
def delete_item(item_id: uuid.UUID, ctx: Ctx = Depends(require_editor), db: Session = Depends(get_db)):
    svc.delete_checklist_item(db, ctx, item_id)
    return Response(status_code=204)


@router.patch("/missing-documents/{doc_id}", response_model=ReferencedDocumentOut, response_model_by_alias=True)
def update_referenced(doc_id: uuid.UUID, body: ReferencedDocumentUpdate, ctx: Ctx = Depends(require_editor), db: Session = Depends(get_db)):
    return svc.update_referenced_document(db, ctx, doc_id, body)
