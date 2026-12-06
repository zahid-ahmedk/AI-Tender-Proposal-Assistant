"""DOCX extraction with python-docx. Headings, paragraphs and tables in document order."""
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.table import Table, _Cell
from docx.text.paragraph import Paragraph

from app.services.extraction_types import ExtractedBlock, ExtractionError, ExtractionResult
from app.utils.clauses import detect_clause
from app.utils.text import clean_text, collapse_ws


def _iter_items(parent_element, parent):
    """Yield Paragraph/Table objects in document order, including inside content controls (w:sdt)."""
    for child in parent_element.iterchildren():
        if child.tag == qn("w:p"):
            yield Paragraph(child, parent)
        elif child.tag == qn("w:tbl"):
            yield Table(child, parent)
        elif child.tag == qn("w:sdt"):
            for content in child.iterchildren(qn("w:sdtContent")):
                yield from _iter_items(content, parent)


def _cell_text(cell: _Cell) -> str:
    parts = [collapse_ws(p.text) for p in cell.paragraphs if p.text.strip()]
    for nested in cell.tables:  # nested tables are flattened, not dropped
        for row in nested.rows:
            parts.append(" ; ".join(collapse_ws(c.text) for c in row.cells if c.text.strip()))
    return clean_text(" / ".join(p for p in parts if p))


def _heading_level(paragraph: Paragraph) -> int | None:
    name = (paragraph.style.name if paragraph.style is not None else "") or ""
    if name == "Title":
        return 0
    if name.startswith("Heading"):
        tail = name.split()[-1]
        return int(tail) if tail.isdigit() else 1
    return None


def extract_docx(path: Path) -> ExtractionResult:
    try:
        doc = Document(str(path))
    except Exception as exc:
        raise ExtractionError("corrupt_file", "The Word document could not be opened; it may be damaged") from exc

    result = ExtractionResult(page_count=None)  # DOCX has no fixed pages
    section: str | None = None
    auto_numbered = 0
    table_index = 0

    try:
        for item in _iter_items(doc.element.body, doc):
            if isinstance(item, Paragraph):
                text = collapse_ws(clean_text(item.text))
                if not text:
                    continue
                pPr = item._p.pPr
                if pPr is not None and pPr.numPr is not None:
                    auto_numbered += 1
                level = _heading_level(item)
                info = detect_clause(text)
                meta: dict = {}
                if info:
                    meta["clauseRef"] = info.ref
                if level is not None:
                    section = info.ref if info else text[:80]
                    meta["level"] = level
                    result.blocks.append(ExtractedBlock("heading", text, None, section, meta=meta or None))
                else:
                    if info and info.heading:
                        section = info.ref
                    result.blocks.append(ExtractedBlock("paragraph", text, None, section, meta=meta or None))
            else:
                for r_idx, row in enumerate(item.rows):
                    cells, seen = [], set()
                    for cell in row.cells:
                        if id(cell._tc) in seen:  # merged cells repeat the same cell object
                            continue
                        seen.add(id(cell._tc))
                        cells.append(_cell_text(cell))
                    if not any(cells):
                        continue
                    result.blocks.append(ExtractedBlock(
                        "table_row", " | ".join(cells), None, section,
                        meta={"tableIndex": table_index, "rowIndex": r_idx, "cells": cells},
                    ))
                table_index += 1

        extras: list[tuple[str, str]] = []
        for s in doc.sections:
            for label, part in (("Header", s.header), ("Footer", s.footer)):
                text = collapse_ws(clean_text(" ".join(p.text for p in part.paragraphs)))
                if text and (label, text) not in extras:
                    extras.append((label, text))
        for label, text in extras:
            result.blocks.append(ExtractedBlock("paragraph", text, None, label, meta={"part": label.lower()}))
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError("corrupt_file", "The Word document content could not be read") from exc

    if auto_numbered:
        result.warnings.append(
            f"{auto_numbered} paragraph(s) use Word automatic numbering. Those numbers are not stored in the "
            "file text, so clause references for them may be missing."
        )
    if not result.blocks:
        raise ExtractionError("no_text_extracted", "The Word document contains no readable text")
    return result
