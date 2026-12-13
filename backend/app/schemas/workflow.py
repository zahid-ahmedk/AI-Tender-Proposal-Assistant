import uuid
import datetime as dt
from datetime import date, datetime

from pydantic import Field

from app.schemas.common import CamelModel


class ChecklistEvidence(CamelModel):
    clause_ref: str | None
    page_number: int | None
    quote: str | None
    requirement_id: uuid.UUID | None
    mentions: int | None


class ChecklistItemOut(CamelModel):
    id: uuid.UUID
    catalog_id: str | None
    name: str
    group: str
    source: str
    status: str
    owner_id: uuid.UUID | None
    note: str
    mandatory: bool | None
    evidence: ChecklistEvidence | None


class ReferencedDocumentOut(CamelModel):
    id: uuid.UUID
    label: str
    clause_ref: str | None
    page_number: int | None
    quote: str
    requirement_id: uuid.UUID | None
    missing_from_package: bool
    resolved: bool
    availability: str
    review_status: str


class ChecklistResponse(CamelModel):
    items: list[ChecklistItemOut]
    referenced_documents: list[ReferencedDocumentOut]


class MissingDocumentList(CamelModel):
    items: list[ReferencedDocumentOut]
    total: int


class ClarificationOut(CamelModel):
    id: uuid.UUID
    ref: str
    question: str
    category: str
    priority: str
    status: str
    kind: str
    owner_id: uuid.UUID | None
    clause_ref: str | None
    page_number: int | None
    requirement_id: uuid.UUID | None
    created_at: datetime
    submitted_at: datetime | None
    answered_at: datetime | None
    response: str
    created_by_ai: bool


class ClarificationList(CamelModel):
    items: list[ClarificationOut]
    total: int


class ClarificationCreate(CamelModel):
    question: str = Field(min_length=1, max_length=2000)
    category: str = "General"
    priority: str = "Medium"
    clause_ref: str | None = Field(default=None, max_length=120)
    page_number: int | None = Field(default=None, ge=1)
    requirement_id: uuid.UUID | None = None
    owner_id: uuid.UUID | None = None


class MilestoneOut(CamelModel):
    id: uuid.UUID
    kind: str
    label: str
    date: date
    done: bool
    source: str
    clause_ref: str | None
    page_number: int | None


class SubmissionDeadline(CamelModel):
    date: date
    label: str = "Submission deadline"


class DeadlineResponse(CamelModel):
    submission: SubmissionDeadline | None
    items: list[MilestoneOut]


class ReviewAssignmentOut(CamelModel):
    id: uuid.UUID
    kind: str
    requirement_id: uuid.UUID | None
    checklist_item_id: uuid.UUID | None
    assignee_id: uuid.UUID | None
    status: str
    due_at: datetime | None
    note: str
    open_items: int | None
    created_at: datetime


class ReviewList(CamelModel):
    items: list[ReviewAssignmentOut]
    total: int


class ChecklistItemUpdate(CamelModel):
    """Human edits to one checklist item. Only fields present in the request change."""
    status: str | None = None
    owner_id: uuid.UUID | None = None
    note: str | None = Field(default=None, max_length=4000)


class ChecklistItemCreate(CamelModel):
    """A document the team adds by hand. It is stored as source 'manual' and never touched by a rerun."""
    name: str = Field(min_length=1, max_length=300)
    group: str


class ReferencedDocumentUpdate(CamelModel):
    """A reviewer confirms a flagged reference has been dealt with (or reopens it)."""
    resolved: bool | None = None


class ClarificationUpdate(CamelModel):
    """Human edits to a clarification. Only fields present in the request change."""
    question: str | None = Field(default=None, min_length=1, max_length=2000)
    category: str | None = None
    priority: str | None = None
    status: str | None = None
    owner_id: uuid.UUID | None = None
    response: str | None = Field(default=None, max_length=8000)


class DeadlineCreate(CamelModel):
    """A milestone the team adds by hand. The submission deadline is edited on the tender itself."""
    kind: str = "custom"
    label: str = Field(min_length=1, max_length=300)
    date: dt.date


class DeadlineUpdate(CamelModel):
    label: str | None = Field(default=None, min_length=1, max_length=300)
    date: dt.date | None = None
    done: bool | None = None


class SignOffCreate(CamelModel):
    """Final release of the bid. open_items is what the screen counted as still open at that moment."""
    note: str = Field(default="", max_length=4000)
    open_items: int = Field(default=0, ge=0, le=100000)
