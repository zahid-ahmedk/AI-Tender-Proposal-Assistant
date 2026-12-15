import uuid
from datetime import datetime
from typing import Literal

from app.schemas.common import CamelModel


class AnalyzeRequest(CamelModel):
    # "full" and "rescan" behave the same today: a rerun replaces untouched AI output and never changes anything
    # a person has reviewed. The field is kept so the contract does not change when they diverge.
    mode: Literal["full", "rescan"] = "full"


class JobOut(CamelModel):
    id: uuid.UUID
    tender_id: uuid.UUID
    kind: Literal["extraction", "assessment"] = "extraction"
    status: Literal["queued", "running", "succeeded", "failed", "cancelled"]
    stage: str | None
    progress: int
    error_code: str | None = None
    error_message: str | None = None
    provider: str | None = None
    model: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None


class AnalyzeAccepted(CamelModel):
    job_id: uuid.UUID
    status: Literal["queued"]
    stage: str | None
    progress: int
