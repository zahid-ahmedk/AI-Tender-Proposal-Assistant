# TenderIQ Backend

FastAPI + PostgreSQL + SQLAlchemy 2 + Alembic. Contract with the frontend: `docs/API_CONTRACT.md`. Schema: `docs/DB_SCHEMA_PROPOSAL.md`.

## Status

| Step | State |
|---|---|
| Project scaffold, config, error envelope | done |
| 16 database tables + Alembic migration `0001` | done |
| Tenders API (`POST/GET/GET{id}/PATCH`) with organisation isolation | done, 13 tests |
| Document upload + PDF/DOCX/XLSX extraction + block viewer | done (49 tests in total) |
| AI analysis (requirements, checklist, clarifications, deadlines) with source checking; local fake model + OpenAI adapter | done (109 tests in total) |
| Authentication (login, users, roles) and checklist/clarification/deadline/sign-off edit endpoints | done |
| Company evidence library + compliance assessment (`/evidence`, `/tenders/{id}/assess`), Alembic `0003` | done (250 tests in total) |

## What document extraction does

Upload files at `POST /api/tenders/{id}/documents`; text is extracted in the background and stored as *blocks* (separate from the original file) with its position. Inspect results at `GET /api/tenders/{id}/documents/{docId}/blocks`.

- **PDF:** text per page with page numbers; tables become `table_row` blocks.
- **DOCX:** headings, paragraphs and tables in document order; headers/footers; nested and merged table cells.
- **XLSX:** every sheet (including hidden) and every non-empty row with real row numbers and column letters.
- Files are checked by content, not only extension; size, count and duplicate limits apply; stored under random names.

**Known limits (reported as `warnings` or `errorCode` where detectable):** scanned/image-only PDFs have no OCR yet; password-protected PDFs are rejected; Word automatic numbering is not in the file text, so those clause numbers are missing; text boxes and footnotes in DOCX and charts/images are not extracted; XLSX formulas are read as the values Excel last saved; clause/section detection is a heuristic.

## AI analysis

`POST /api/tenders/{id}/analyze` returns a job ID at once; poll `GET /api/analysis-jobs/{id}`, then read `GET /api/tenders/{id}/analysis`, `/requirements`, `/checklist`, `/missing-documents`, `/clarifications` and `/deadlines`. Full shapes are in `docs/API_CONTRACT.md`.

**Providers.** `LLM_PROVIDER=fake` (default) is a local rule-based stand-in: it needs no key, nothing leaves your machine, and its quality is far below a real model; use it to develop and test. `LLM_PROVIDER=openai` calls an external API and needs `LLM_API_KEY` and `LLM_MODEL` in `.env`. The call is refused unless the organisation has been approved for external AI use:

```sql
UPDATE organizations SET llm_external_allowed = true WHERE id = '<organisation id>';
```

Only do this after the client has approved sending their tender text to the provider. There is deliberately no API endpoint for it yet; it needs an admin role (now available) and a deliberate decision first. The OpenAI adapter is tested against a mocked HTTP transport only; it has not been run against the live API.

**What is enforced.** The AI never sets compliance (everything starts `not_assessed` or `needs_human_review`). Every item must quote the document; the backend checks the quote exists in the cited block, takes page/section/clause from the stored block, and drops anything it cannot verify (reported in `warnings` and `stats`). Tender text is passed to the model as delimited, untrusted data. A rerun never overwrites anything a person has reviewed.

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

- `DEV_AUTH_STUB=true` lets requests without a login token use a default organisation, acting as an administrator. The app refuses to start with `APP_ENV=production` while it is on. Set `DEV_AUTH_STUB=false` to require a real login.
- Create the first administrator (there is no public sign-up): `python -m app.cli create-admin --email you@company.com --name "Your Name"`. Reset a forgotten password with `python -m app.cli reset-password --email you@company.com`.
- `AUTH_SECRET` signs login tokens. It is required (32+ characters) when `APP_ENV=production`; development uses a fixed insecure value so restarts do not sign everyone out. Generate one with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. After pulling this change run `pip install -r requirements.txt` (adds PyJWT).
- Every query is filtered by organisation; another organisation's records return 404.
- Keep `.env`, uploaded files and `storage/` out of Git (see `.gitignore`).
- Do not enable an external LLM on real tenders until the data-processing arrangements are approved.
