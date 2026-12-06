"""Synthetic tender documents for tests. Contains no real or confidential data.

Run `python -m tests.samples.generate_samples` to write sample files into tests/samples/.
"""
from pathlib import Path

import openpyxl
import pymupdf
from docx import Document

SAMPLES_DIR = Path(__file__).parent


def make_rfp_pdf(path: Path, with_blank_page: bool = False) -> Path:
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_text((72, 72), "Request for Proposal RFP-2026-014", fontsize=16)
    p1.insert_text((72, 110), "1 General Requirements", fontsize=13)
    p1.insert_text((72, 135), "1.1 The Contractor shall submit the technical proposal by 15 January 2027.", fontsize=10)
    p1.insert_text((72, 155), "1.2 All bids must include a valid commercial registration certificate.", fontsize=10)

    p2 = doc.new_page()
    p2.insert_text((72, 72), "2 Pricing Schedule", fontsize=13)
    x, y, w, h = 72, 100, 150, 24
    rows = [["Item", "Description", "Qty"], ["1", "Site mobilisation", "1"], ["2", "Concrete works", "250"]]
    for r, row in enumerate(rows):
        for c, text in enumerate(row):
            rect = pymupdf.Rect(x + c * w, y + r * h, x + (c + 1) * w, y + (r + 1) * h)
            p2.draw_rect(rect, color=(0, 0, 0), width=0.8)
            p2.insert_text((rect.x0 + 6, rect.y0 + 16), text, fontsize=10)

    if with_blank_page:
        doc.new_page()  # an empty page, as a scanned image would look to a text extractor
    p3 = doc.new_page()
    p3.insert_text((72, 72), "3 Submission", fontsize=13)
    p3.insert_text((72, 97), "3.1 Proposals shall be submitted through the Etimad portal.", fontsize=10)
    doc.save(path)
    doc.close()
    return path


def make_blank_pdf(path: Path) -> Path:
    doc = pymupdf.open()
    doc.new_page()
    doc.new_page()
    doc.save(path)
    doc.close()
    return path


def make_encrypted_pdf(path: Path) -> Path:
    doc = pymupdf.open()
    doc.new_page().insert_text((72, 72), "Secret", fontsize=12)
    doc.save(path, encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw="owner", user_pw="user")
    doc.close()
    return path


def make_rfp_docx(path: Path) -> Path:
    d = Document()
    d.add_heading("Technical Specification", 0)
    d.add_heading("4. Scope of Work", 1)
    d.add_paragraph("The Contractor shall design, supply and install the HVAC system.")
    d.add_paragraph("4.1 All equipment must carry a five-year manufacturer warranty.")
    d.add_heading("5. Submission Requirements", 1)
    table = d.add_table(rows=3, cols=3)
    for r, row in enumerate([["Document", "Mandatory", "Notes"], ["Bid bond", "Yes", "2% of value"],
                             ["ISO 9001 certificate", "Yes", "Valid"]]):
        for c, text in enumerate(row):
            table.cell(r, c).text = text
    table.cell(2, 1).merge(table.cell(2, 2))  # merged cell must not duplicate text
    d.add_paragraph("Tenderers shall confirm compliance with Section 7 before submission.")
    d.save(path)
    return path


def make_boq_xlsx(path: Path) -> Path:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "BOQ"
    ws.append(["Item", "Description", "Unit", "Qty"])
    ws.append([1, "Excavation", "m3", 1200])
    ws.append([])  # blank row is skipped
    ws.append([2, "Reinforced concrete", "m3", 450.0])
    sched = wb.create_sheet("Schedule")
    sched.append(["Milestone", "Date"])
    sched.append(["Mobilisation", "2027-03-01"])
    wb.save(path)
    return path


if __name__ == "__main__":
    make_rfp_pdf(SAMPLES_DIR / "sample_rfp.pdf")
    make_rfp_docx(SAMPLES_DIR / "sample_specification.docx")
    make_boq_xlsx(SAMPLES_DIR / "sample_boq.xlsx")
    print("Sample files written to", SAMPLES_DIR)
