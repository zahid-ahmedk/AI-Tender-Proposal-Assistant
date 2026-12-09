import uuid
from datetime import datetime
from typing import Literal

from pydantic import field_validator

from app.models.enums import COMPLIANCE_STATUSES
from app.schemas.common import CamelModel

Status = Literal["compliant", "partially_compliant", "non_compliant", "not_assessed", "needs_human_review"]
assert set(Status.__args__) == set(COMPLIANCE_STATUSES)


class SourceRef(CamelModel):
    document_id: uuid.UUID | None
    file_name: str | None
    page_number: int | None
    section_ref: str | None
    clause_ref: str | None
    source_text: str


class AiAssessment(CamelModel):
    status: Status
    confidence: int | None
    rationale: str
    evidence: list[dict]


class DecisionOut(CamelModel):
    id: uuid.UUID
    by: uuid.UUID | None
    from_status: Status
    to_status: Status
    comment: str
    at: datetime


class RequirementOut(CamelModel):
    id: uuid.UUID
    req_code: str
    tender_id: uuid.UUID
    title: str
    summary: str
    category: str
    obligation: Literal["mandatory", "optional", "unclear"]
    clause_ref: str | None
    section_ref: str | None
    page_number: int | None
    source: SourceRef
    source_quote: str
    source_removed: bool
    status: Status
    risk_severity: str
    risk_note: str
    confidence: int | None
    owner_id: uuid.UUID | None
    draft_response: str
    response_approved: bool
    status_set_by_human: bool
    ai_assessment: AiAssessment
    decisions: list[DecisionOut]


class RequirementList(CamelModel):
    items: list[RequirementOut]
    total: int


class RequirementUpdate(CamelModel):
    """Human edits. Only fields present in the request change. The AI assessment is never editable."""
    status: Status | None = None
    comment: str | None = None
    risk_severity: str | None = None
    risk_note: str | None = None
    owner_id: uuid.UUID | None = None
    draft_response: str | None = None
    response_approved: bool | None = None

    @field_validator("status", mode="before")
    @classmethod
    def _lower(cls, v):
        return v.strip().lower() if isinstance(v, str) else v
