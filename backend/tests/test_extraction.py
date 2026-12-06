import zipfile

import pytest

from app.services.extraction_service import extract_document
from app.services.extraction_types import ExtractionError
from tests.samples import generate_samples as gen


def test_pdf_keeps_page_numbers_and_clause_refs(tmp_path):
    r = extract_document("pdf", gen.make_rfp_pdf(tmp_path / "a.pdf"))
    assert r.page_count == 3
    by_text = {b.text[:4]: b for b in r.blocks}
    assert by_text["1.1 "].page_number == 1 and by_text["1.1 "].meta["clauseRef"] == "1.1"
    assert by_text["1.1 "].section_ref == "1"
    assert by_text["3.1 "].page_number == 3


def test_pdf_tables_are_captured_not_discarded(tmp_path):
    r = extract_document("pdf", gen.make_rfp_pdf(tmp_path / "a.pdf"))
    rows = [b for b in r.blocks if b.block_type == "table_row"]
    assert [b.text for b in rows] == ["Item | Description | Qty", "1 | Site mobilisation | 1", "2 | Concrete works | 250"]
    assert all(b.page_number == 2 for b in rows)
    assert rows[1].meta["cells"] == ["1", "Site mobilisation", "1"]
    # table text must not also appear as duplicate plain paragraphs
    assert not any(b.block_type == "paragraph" and "Site mobilisation" in b.text for b in r.blocks)


def test_pdf_blank_page_is_reported_as_warning(tmp_path):
    r = extract_document("pdf", gen.make_rfp_pdf(tmp_path / "a.pdf", with_blank_page=True))
    assert r.page_count == 4
    assert any("Page 3" in w and "no extractable text" in w for w in r.warnings)
    assert [b.page_number for b in r.blocks][-1] == 4  # page numbers stay correct after the blank page


def test_pdf_with_no_text_fails_clearly(tmp_path):
    with pytest.raises(ExtractionError) as e:
        extract_document("pdf", gen.make_blank_pdf(tmp_path / "blank.pdf"))
    assert e.value.code == "no_text_extracted"


def test_encrypted_pdf_fails_clearly(tmp_path):
    with pytest.raises(ExtractionError) as e:
        extract_document("pdf", gen.make_encrypted_pdf(tmp_path / "enc.pdf"))
    assert e.value.code == "pdf_encrypted"


def test_corrupt_pdf_fails_clearly(tmp_path):
    p = tmp_path / "bad.pdf"
    p.write_bytes(b"%PDF-1.7\nthis is not really a pdf")
    with pytest.raises(ExtractionError) as e:
        extract_document("pdf", p)
    assert e.value.code in {"corrupt_file", "no_text_extracted"}


def test_docx_headings_paragraphs_and_tables_in_order(tmp_path):
    r = extract_document("docx", gen.make_rfp_docx(tmp_path / "a.docx"))
    assert r.page_count is None
    types = [b.block_type for b in r.blocks]
    assert types[:3] == ["heading", "heading", "paragraph"]
    assert [b.text for b in r.blocks if b.block_type == "heading"][1] == "4. Scope of Work"
    scope = next(b for b in r.blocks if b.text.startswith("4.1"))
    assert scope.section_ref == "4" and scope.meta["clauseRef"] == "4.1"
    rows = [b for b in r.blocks if b.block_type == "table_row"]
    assert rows[1].text == "Bid bond | Yes | 2% of value"
    assert rows[2].text.count("Valid") == 1  # merged cell not duplicated
    # a table sits between the headings and the closing paragraph, in document order
    order = [b.text[:8] for b in r.blocks]
    assert order.index("Document") < order.index("Tenderer")


def test_docx_corrupt_zip_fails_clearly(tmp_path):
    p = tmp_path / "bad.docx"
    with zipfile.ZipFile(p, "w") as z:
        z.writestr("word/document.xml", "<not-xml")
    with pytest.raises(ExtractionError) as e:
        extract_document("docx", p)
    assert e.value.code == "corrupt_file"


def test_xlsx_sheets_rows_and_cells(tmp_path):
    r = extract_document("xlsx", gen.make_boq_xlsx(tmp_path / "a.xlsx"))
    headings = [b.text for b in r.blocks if b.block_type == "heading"]
    assert headings == ["BOQ", "Schedule"]
    rows = [b for b in r.blocks if b.block_type == "sheet_row"]
    boq = [b for b in rows if b.sheet_name == "BOQ"]
    assert [b.row_number for b in boq] == [1, 2, 4]  # blank row 3 skipped, real row numbers kept
    assert boq[2].text == "2 | Reinforced concrete | m3 | 450"
    assert boq[2].meta["cells"] == {"A": "2", "B": "Reinforced concrete", "C": "m3", "D": "450"}


def test_xlsx_empty_workbook_fails_clearly(tmp_path):
    import openpyxl
    p = tmp_path / "empty.xlsx"
    openpyxl.Workbook().save(p)
    with pytest.raises(ExtractionError) as e:
        extract_document("xlsx", p)
    assert e.value.code == "no_text_extracted"


def test_nul_and_control_characters_are_stripped_before_storage(tmp_path, monkeypatch):
    from app.services import extraction_service
    from app.services.extraction_types import ExtractedBlock, ExtractionResult

    fake = ExtractionResult(blocks=[ExtractedBlock("paragraph", "ab\x00c\x07d", 1, "1\x00"),
                                    ExtractedBlock("paragraph", "\x00\x01", 1)])
    monkeypatch.setitem(extraction_service._EXTRACTORS, "pdf", lambda path: fake)
    r = extract_document("pdf", tmp_path / "x.pdf")
    assert [b.text for b in r.blocks] == ["abc d"]  # the block that was only control characters is dropped
    assert r.blocks[0].section_ref == "1"
