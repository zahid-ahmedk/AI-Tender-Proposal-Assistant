import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Field, field_validator

from app.models.enums import TENDER_STAGES
from app.schemas.common import CamelModel

Stage = Literal["extracting", "in_review", "high_risk", "ready_to_submit"]
assert set(Stage.__args__) == set(TENDER_STAGES)


class ContactDetails(CamelModel):
    name: str | None = None
    email: str | None = None
    phone: str | None = None


class TenderCreate(CamelModel):
    title: str = Field(min_length=1, max_length=500)
    issuing_authority: str = Field(min_length=1, max_length=300)
    sector: str = Field(min_length=1, max_length=120)
    ref_number: str | None = Field(default=None, max_length=120)
    contract_value: float | None = Field(default=None, ge=0)
    currency: str = Field(default="SAR", min_length=3, max_length=8)
    deadline_date: date | None = None

    @field_validator("title", "issuing_authority", "sector")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("must not be blank")
        return v


NON_NULLABLE_FIELDS = ("title", "issuing_authority", "sector", "currency", "stage", "executive_summary")


class TenderUpdate(CamelModel):
    """Partial update. Only fields present in the request are changed."""
    title: str | None = Field(default=None, min_length=1, max_length=500)
    issuing_authority: str | None = Field(default=None, min_length=1, max_length=300)
    sector: str | None = Field(default=None, min_length=1, max_length=120)
    ref_number: str | None = Field(default=None, max_length=120)
    contract_value: float | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, min_length=3, max_length=8)
    deadline_date: date | None = None
    submission_method: str | None = None
    contact_details: ContactDetails | None = None
    executive_summary: str | None = None
    stage: Stage | None = None
    lead_owner_id: uuid.UUID | None = None
    win_probability: int | None = Field(default=None, ge=0, le=100)



class TenderCounts(CamelModel):
    documents: int = 0
    requirements: int = 0
    open_checklist: int = 0
    open_clarifications: int = 0


class TenderOut(CamelModel):
    id: uuid.UUID
    ref_number: str | None
    title: str
    issuing_authority: str
    sector: str
    contract_value: float | None
    currency: str
    deadline_date: date | None
    page_count: int | None
    uploaded_at: datetime = Field(validation_alias="created_at", serialization_alias="uploadedAt")
    lead_owner_id: uuid.UUID | None
    win_probability: int | None
    executive_summary: str
    stage: Stage
    submission_method: str | None
    contact_details: ContactDetails | None
    counts: TenderCounts = TenderCounts()


class TenderList(CamelModel):
    items: list[TenderOut]
    total: int
