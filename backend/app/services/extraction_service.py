"""Dispatches to the right extractor and makes the output safe to store."""
from pathlib import Path

from app.services.docx_service import extract_docx
from app.services.excel_service import extract_xlsx
from app.services.extraction_types import ExtractionError, ExtractionResult
from app.services.pdf_service import extract_pdf
from app.utils.text import clean_text

_EXTRACTORS = {"pdf": extract_pdf, "docx": extract_docx, "xlsx": extract_xlsx}


def extract_document(kind: str, path: Path) -> ExtractionResult:
    extractor = _EXTRACTORS.get(kind)
    if extractor is None:
        raise ExtractionError("unsupported_file_type", f"No extractor for '{kind}'")
    result = extractor(path)
    for block in result.blocks:
        block.text = clean_text(block.text)
        if block.section_ref:
            block.section_ref = clean_text(block.section_ref)[:120] or None
    result.blocks = [b for b in result.blocks if b.text]
    if not result.blocks:
        raise ExtractionError("no_text_extracted", "No text could be extracted from this file")
    return result
