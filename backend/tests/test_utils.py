from app.utils.clauses import detect_clause
from app.utils.files import FileRejected, kind_for, sanitize_filename
from app.utils.text import clean_text
import pytest


def test_sanitize_filename_strips_paths_and_control_chars():
    assert sanitize_filename("../../etc/evil.pdf") == "evil.pdf"
    assert sanitize_filename("C:\\Users\\x\\bid.docx") == "bid.docx"
    assert sanitize_filename("a\x00b\n.pdf") == "ab.pdf"
    assert sanitize_filename("") == "document"
    assert sanitize_filename(None) == "document"
    assert len(sanitize_filename("x" * 400 + ".pdf")) <= 150


def test_kind_for_only_allows_supported_types():
    assert kind_for("A.PDF") == "pdf"
    with pytest.raises(FileRejected) as e:
        kind_for("notes.txt")
    assert e.value.code == "unsupported_file_type"


def test_clean_text_removes_nul_and_control_chars():
    assert clean_text("ab\x00c\x07d") == "abc d"
    assert clean_text(None) == ""


def test_detect_clause_numbered_and_keyword():
    assert detect_clause("4.2.1 The Contractor shall provide a warranty.").ref == "4.2.1"
    assert detect_clause("4.2 Scope of Work").heading is True
    assert detect_clause("4.2.1 The Contractor shall provide a warranty.").heading is False
    assert detect_clause("Appendix B - Pricing").ref == "Appendix B"
    assert detect_clause("Section 7").ref == "Section 7"


def test_detect_clause_ignores_dates_and_plain_text():
    assert detect_clause("12 March 2026") is None
    assert detect_clause("10 000 units supplied") is None
    assert detect_clause("The Contractor shall comply.") is None
