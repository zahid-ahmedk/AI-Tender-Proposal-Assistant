"""XLSX extraction with openpyxl. Sheet names, and every non-empty row with its column letters."""
import datetime as dt
from pathlib import Path

import openpyxl
from openpyxl.utils import get_column_letter

from app.services.extraction_types import ExtractedBlock, ExtractionError, ExtractionResult
from app.utils.text import clean_text, collapse_ws

MAX_ROWS_PER_SHEET = 20_000


def _fmt(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value.isoformat()
    return collapse_ws(clean_text(str(value)))


def extract_xlsx(path: Path) -> ExtractionResult:
    try:
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception as exc:
        raise ExtractionError("corrupt_file", "The Excel file could not be opened; it may be damaged") from exc

    result = ExtractionResult(page_count=None)
    try:
        for ws in wb.worksheets:
            hidden = ws.sheet_state != "visible"
            title = clean_text(ws.title)[:120]
            result.blocks.append(ExtractedBlock(
                "heading", title, None, title, sheet_name=title, meta={"hidden": hidden} if hidden else None))
            if hidden:
                result.warnings.append(f"Sheet '{title}' is hidden; its content was still extracted.")
            try:
                ws.reset_dimensions()
            except Exception:
                pass
            rows_found = 0
            for r_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
                if r_idx > MAX_ROWS_PER_SHEET:
                    result.warnings.append(
                        f"Sheet '{title}' has more than {MAX_ROWS_PER_SHEET} rows; rows beyond that were not extracted."
                    )
                    break
                cells = {get_column_letter(i): _fmt(v) for i, v in enumerate(row, start=1) if _fmt(v)}
                if not cells:
                    continue
                rows_found += 1
                result.blocks.append(ExtractedBlock(
                    "sheet_row", " | ".join(cells.values()), None, title,
                    sheet_name=title, row_number=r_idx, meta={"cells": cells},
                ))
            if rows_found == 0:
                result.warnings.append(f"Sheet '{title}' is empty.")
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError("corrupt_file", "The Excel file content could not be read") from exc
    finally:
        wb.close()

    if not any(b.block_type == "sheet_row" for b in result.blocks):
        raise ExtractionError("no_text_extracted", "The Excel file contains no data")
    return result
