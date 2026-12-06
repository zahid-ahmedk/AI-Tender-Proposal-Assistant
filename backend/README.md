# TenderIQ Backend

FastAPI + PostgreSQL + SQLAlchemy 2 + Alembic. Contract with the frontend: `docs/API_CONTRACT.md`. Schema: `docs/DB_SCHEMA_PROPOSAL.md`.

## Status

| Step | State |
|---|---|
| Project scaffold, config, error envelope | done |
| 16 database tables + Alembic migration `0001` | done |
| Tenders API (`POST/GET/GET{id}/PATCH`) with organisation isolation | done, 13 tests |
| Document upload + PDF/DOCX/XLSX extraction + block viewer | done (49 tests in total) |
| LLM requirement extraction with source traceability | next |
| Compliance engine, checklist, clarifications, deadlines, reviews | after that |

## What document extraction does

Upload files at `POST /api/tenders/{id}/documents`; text is extracted in the background and stored as *blocks* (separate from the original file) with its position. Inspect results at `GET /api/tenders/{id}/documents/{docId}/blocks`.

- **PDF:** text per page with page numbers; tables become `table_row` blocks.
- **DOCX:** headings, paragraphs and tables in document order; headers/footers; nested and merged table cells.
- **XLSX:** every sheet (including hidden) and every non-empty row with real row numbers and column letters.
- Files are checked by content, not only extension; size, count and duplicate limits apply; stored under random names.

**Known limits (reported as `warnings` or `errorCode` where detectable):** scanned/image-only PDFs have no OCR yet; password-protected PDFs are rejected; Word automatic numbering is not in the file text, so those clause numbers are missing; text boxes and footnotes in DOCX and charts/images are not extracted; XLSX formulas are read as the values Excel last saved; clause/section detection is a heuristic.

## Setup

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env            # macOS/Linux: cp .env.example .env
```

Create the database (PostgreSQL 15+), then put its URL in `.env`:

```sql
CREATE USER tenderiq WITH PASSWORD 'tenderiq';
CREATE DATABASE tenderiq OWNER tenderiq;
```

```bash
alembic upgrade head
uvicorn app.main:app --reload
```

- API docs: http://localhost:8000/docs
- Health: http://localhost:8000/health

## Tests

```bash
pytest
```

Tests run on in-memory SQLite and never touch PostgreSQL.

## Security notes

- `DEV_AUTH_STUB=true` lets requests without credentials use a default organisation. The app refuses to start with `APP_ENV=production` while it is on. Real authentication comes before any production use.
- Every query is filtered by organisation; another organisation's records return 404.
- Keep `.env`, uploaded files and `storage/` out of Git (see `.gitignore`).
- Do not enable an external LLM on real tenders until the data-processing arrangements are approved.
