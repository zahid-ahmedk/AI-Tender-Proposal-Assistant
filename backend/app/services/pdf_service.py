"""PDF extraction with PyMuPDF. Keeps page numbers and captures tables as rows."""
from pathlib import Path

import pymupdf

from app.services.extraction_types import ExtractedBlock, ExtractionError, ExtractionResult
from app.utils.clauses import detect_clause
from app.utils.text import clean_text, collapse_ws


def _overlaps_table(rect: "pymupdf.Rect", table_rects: list) -> bool:
    area = rect.get_area()
    if area <= 0:
        return False
    return any((rect & t).get_area() / area > 0.5 for t in table_rects)


def extract_pdf(path: Path) -> ExtractionResult:
    try:
        doc = pymupdf.open(path)
    except Exception as exc:  # corrupt or not a PDF
        raise ExtractionError("corrupt_file", "The PDF could not be opened; it may be damaged") from exc
    try:
        if doc.needs_pass:
            raise ExtractionError("pdf_encrypted", "The PDF is password-protected; upload an unlocked copy")
        result = ExtractionResult(page_count=doc.page_count)
        section: str | None = None

        for page_no, page in enumerate(doc, start=1):
            items: list[tuple[float, float, str, object]] = []
            table_rects: list = []
            try:
                tables = page.find_tables().tables
            except Exception:
                tables = []
                result.warnings.append(f"Page {page_no}: table detection failed; table content may appear as plain text")
            for t_idx, table in enumerate(tables):
                rect = pymupdf.Rect(table.bbox)
                table_rects.append(rect)
                items.append((rect.y0, rect.x0, "table", (t_idx, table.extract())))
            for b in page.get_text("blocks", sort=True):
                if b[6] != 0:  # image block
                    continue
                rect = pymupdf.Rect(b[:4])
                if _overlaps_table(rect, table_rects):
                    continue
                text = collapse_ws(clean_text(b[4]))
                if text:
                    items.append((rect.y0, rect.x0, "text", text))
            items.sort(key=lambda i: (round(i[0], 1), i[1]))

            if not items:
                result.warnings.append(
                    f"Page {page_no} has no extractable text (possibly a scanned image). OCR is not supported yet."
                )
                continue

            for _, _, kind, payload in items:
                if kind == "text":
                    text = payload  # type: ignore[assignment]
                    info = detect_clause(text)
                    meta = None
                    block_type = "paragraph"
                    if info:
                        meta = {"clauseRef": info.ref}
                        if info.heading:
                            block_type, section = "heading", info.ref
                    result.blocks.append(ExtractedBlock(block_type, text, page_no, section, meta=meta))
                else:
                    t_idx, rows = payload  # type: ignore[misc]
                    for r_idx, row in enumerate(rows):
                        cells = [collapse_ws(clean_text(c)) for c in row]
                        if not any(cells):
                            continue
                        result.blocks.append(ExtractedBlock(
                            "table_row", " | ".join(cells), page_no, section,
                            meta={"tableIndex": t_idx, "rowIndex": r_idx, "cells": cells},
                        ))

        if not result.blocks:
            raise ExtractionError(
                "no_text_extracted",
                "No text could be extracted. The PDF may be a scanned image; OCR is not supported yet.",
            )
        return result
    finally:
        doc.close()
