import uuid
from datetime import datetime
from typing import Literal

from app.schemas.common import CamelModel


class ErrorInfo(CamelModel):
    code: str
    message: str


class DocumentOut(CamelModel):
    id: uuid.UUID
    tender_id: uuid.UUID
    name: str
    kind: Literal["pdf", "docx", "xlsx"]
    size: int
    pages: int | None
    sha256: str
    processing_status: Literal["uploaded", "extracting", "extracted", "failed"]
    error_code: str | None = None
    error_message: str | None = None
    warnings: list[str] = []
    block_count: int = 0
    uploaded_at: datetime


class UploadResult(CamelModel):
    file_name: str
    status: Literal["accepted", "rejected"]
    document: DocumentOut | None = None
    error: ErrorInfo | None = None


class UploadResponse(CamelModel):
    results: list[UploadResult]


class DocumentList(CamelModel):
    items: list[DocumentOut]
    total: int


class BlockOut(CamelModel):
    id: uuid.UUID
    block_index: int
    block_type: str
    page_number: int | None
    section_ref: str | None
    sheet_name: str | None
    row_number: int | None
    text: str
    meta: dict | None


class BlockList(CamelModel):
    items: list[BlockOut]
    total: int
