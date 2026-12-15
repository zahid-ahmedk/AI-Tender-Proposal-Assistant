import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import Field

from app.schemas.common import CamelModel

EvidenceType = Literal["certificate", "policy", "past_project", "financial", "insurance", "cv", "other"]


class EvidenceOut(CamelModel):
    id: uuid.UUID
    title: str
    evidence_type: EvidenceType
    file_name: str
    kind: Literal["pdf", "docx", "xlsx"]
    size: int
    pages: int | None
    processing_status: Literal["uploaded", "extracting", "extracted", "failed"]
    error_code: str | None = None
    error_message: str | None = None
    warnings: list[str] = []
    block_count: int = 0
    valid_until: date | None = None
    expired: bool = False  # valid_until is in the past
    notes: str = ""
    uploaded_at: datetime


class EvidenceList(CamelModel):
    items: list[EvidenceOut]
    total: int


class EvidenceUpdate(CamelModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    evidence_type: EvidenceType | None = None
    valid_until: date | None = None
    notes: str | None = Field(default=None, max_length=5000)
