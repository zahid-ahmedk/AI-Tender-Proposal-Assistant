# TenderIQ Backend

FastAPI + PostgreSQL + SQLAlchemy 2 + Alembic. Contract with the frontend: `docs/API_CONTRACT.md`. Schema: `docs/DB_SCHEMA_PROPOSAL.md`.

## Status

| Step | State |
|---|---|
| Project scaffold, config, error envelope | done |
| 16 database tables + Alembic migration `0001` | done |
| Tenders API (`POST/GET/GET{id}/PATCH`) with organisation isolation | done, 13 tests |
| Document upload + PDF/DOCX/XLSX extraction | next |
| LLM requirement extraction with source traceability | after that |
| Compliance engine, checklist, clarifications, deadlines, reviews | after that |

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
