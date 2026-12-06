from dataclasses import dataclass, field


class ExtractionError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


@dataclass
class ExtractedBlock:
    block_type: str  # heading | paragraph | table_row | sheet_row
    text: str
    page_number: int | None = None
    section_ref: str | None = None
    sheet_name: str | None = None
    row_number: int | None = None
    meta: dict | None = None


@dataclass
class ExtractionResult:
    blocks: list[ExtractedBlock] = field(default_factory=list)
    page_count: int | None = None
    # Things the extractor could not read. Shown to the user, never silently dropped.
    warnings: list[str] = field(default_factory=list)
