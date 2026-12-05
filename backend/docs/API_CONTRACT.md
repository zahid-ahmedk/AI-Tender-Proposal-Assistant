# TenderIQ — API Contract (v0.1, DRAFT for frontend review)

Base URL: `http://localhost:8000/api`. JSON in camelCase, matching `frontend/src/types/tender.ts`.
IDs are UUID strings. Dates are ISO 8601 (`YYYY-MM-DD` for date-only, full timestamp otherwise).

## 1. Conventions

**Auth (phase 1 of backend):** a dev header `X-Org-Id` / `X-User-Id` stub. Real JWT auth is added before production without changing paths; requests will then use `Authorization: Bearer <token>`.

**Errors** (all non-2xx):
```json
{ "error": { "code": "validation_error", "message": "Human readable", "details": [{ "field": "deadlineDate", "message": "Required" }] } }
```
Codes: `validation_error` 422, `not_found` 404, `conflict` 409 (e.g. duplicate file, job already running), `file_too_large` 413, `unsupported_file_type` 415, `forbidden` 403, `extraction_failed` 422, `internal_error` 500.

**Pagination** on lists: `?limit=50&offset=0` -> `{ "items": [...], "total": 123 }`.

**Source reference** (used everywhere traceability applies):
```json
{ "documentId": "uuid", "fileName": "RFP.pdf", "pageNumber": 12, "sectionRef": "4.2", "clauseRef": "4.2.1", "sourceText": "The Contractor shall ..." }
```
`pageNumber` is `null` for DOCX/XLSX, as in the frontend.

## 2. Endpoints

### Tenders
| Method | Path | Notes |
|---|---|---|
| POST | `/tenders` | Body: `{ title, issuingAuthority, sector, contractValue?, currency?, deadlineDate?, refNumber? }` -> `201 Tender` |
| GET | `/tenders` | `?stage=&q=&limit=&offset=` -> list of Tender summaries |
| GET | `/tenders/{id}` | Full Tender (below) |
| PATCH | `/tenders/{id}` | Partial update of any editable field, `leadOwnerId`, `stage` |

**Tender**
```json
{
  "id": "uuid", "refNumber": "RFP-2026-014", "title": "...", "issuingAuthority": "...", "sector": "...",
  "contractValue": 1200000, "currency": "SAR", "deadlineDate": "2027-02-01",
  "pageCount": 184, "uploadedAt": "2026-12-05T10:00:00Z", "leadOwnerId": "uuid|null",
  "winProbability": null, "executiveSummary": "...", "stage": "in_review",
  "submissionMethod": "Etimad portal", "contactDetails": { "name": null, "email": null, "phone": null },
  "counts": { "documents": 3, "requirements": 42, "openChecklist": 5, "openClarifications": 4 }
}
```
`stage` values: `extracting`, `in_review`, `high_risk`, `ready_to_submit` (the frontend maps these to its display labels).

### Documents
| Method | Path | Notes |
|---|---|---|
| POST | `/tenders/{id}/documents` | `multipart/form-data`, field `files` (one or many). PDF, DOCX, XLSX only. Returns per-file results |
| GET | `/tenders/{id}/documents` | List of documents |
| DELETE | `/documents/{id}` | Soft delete. Requirements sourced only from it are flagged `sourceRemoved: true`, not deleted |

Upload response (`207`-style, always `200` with per-file outcome):
```json
{ "results": [
  { "fileName": "RFP.pdf", "status": "accepted", "document": { } },
  { "fileName": "RFP-copy.pdf", "status": "rejected", "error": { "code": "conflict", "message": "Duplicate of RFP.pdf" } }
] }
```
**Document**: `{ id, tenderId, name, kind: "pdf|docx|xlsx", size, pages: number|null, sha256, processingStatus: "uploaded|extracting|extracted|failed", errorMessage: string|null, uploadedAt }` (maps to `SourceFileInfo` plus status).

Limits (configurable): 50 MB per file, 20 files per tender.

### Analysis
| Method | Path | Notes |
|---|---|---|
| POST | `/tenders/{id}/analyze` | Body `{ "mode": "full" \| "rescan" }`. Returns `202 { jobId, status: "queued" }`. `409` if one is already running |
| GET | `/analysis-jobs/{id}` | Poll for status |
| GET | `/tenders/{id}/analysis` | Latest completed result (metadata, scope, summary) |

**AnalysisJob**: `{ id, tenderId, status: "queued|running|succeeded|failed|cancelled", stage, progress: 0-100, errorMessage, startedAt, finishedAt }`. Poll every 2 s; stop on `succeeded` or `failed`. The frontend never waits on the analyze request itself.

**Analysis** (`GET /tenders/{id}/analysis`):
```json
{
  "jobId": "uuid",
  "metadata": { "title": "", "refNumber": "", "issuingAuthority": "", "submissionDeadline": "", "submissionMethod": "", "contact": {} },
  "scope": { "overview": "", "scopeOfWork": "", "technicalScope": "", "deliverables": [], "keyObligations": [], "milestones": [] },
  "submissionRequirements": { "forms": [], "certifications": [], "registrations": [], "technicalProposal": [], "financialProposal": [], "supportingDocuments": [], "instructions": [] }
}
```
Every list item carries a `source` (Source reference) where available.

### Requirements and compliance
| Method | Path | Notes |
|---|---|---|
| GET | `/tenders/{id}/requirements` | `?category=&status=&mandatory=&q=` |
| PATCH | `/requirements/{id}` | Human edits: `status`, `comment`, `riskSeverity`, `riskNote`, `ownerId`, `draftResponse`, `responseApproved` |

**Requirement** (superset of the frontend `RequirementItem`):
```json
{
  "id": "uuid", "reqCode": "REQ-014", "tenderId": "uuid", "title": "", "summary": "",
  "category": "Technical", "obligation": "mandatory",
  "clauseRef": "4.2.1", "sectionRef": "4.2", "pageNumber": 12,
  "source": { }, "sourceQuote": "...",
  "status": "needs_human_review", "riskSeverity": "High", "riskNote": "",
  "confidence": 82, "ownerId": "uuid|null", "draftResponse": "", "responseApproved": false,
  "statusSetByHuman": false,
  "aiAssessment": { "status": "partially_compliant", "confidence": 82, "rationale": "", "evidence": [ { "documentId": "", "pageNumber": 3, "quote": "" } ] },
  "decisions": [ { "id": "", "by": "uuid", "from": "partially_compliant", "to": "compliant", "comment": "", "at": "" } ]
}
```
`aiAssessment` is read-only. `decisions` is the append-only human history. A `PATCH` that changes `status` creates a decision, and `comment` is required when moving to `compliant` from `non_compliant` or `needs_human_review`.

### Checklist, missing documents, clarifications, deadlines, reviews
| Method | Path | Notes |
|---|---|---|
| GET | `/tenders/{id}/checklist` | `ChecklistItem[]` and `referencedDocuments[]` |
| GET | `/tenders/{id}/missing-documents` | `ReferencedDocument[]` (extended with `availability`, `reviewStatus`) |
| GET | `/tenders/{id}/clarifications` | `Clarification[]` |
| POST | `/tenders/{id}/clarifications` | Body `{ question, category, priority, clauseRef?, pageNumber?, requirementId?, ownerId? }` -> `201` |
| GET | `/tenders/{id}/deadlines` | `Milestone[]` plus the submission deadline |
| GET | `/tenders/{id}/reviews` | Review assignments and sign-off |

Item shapes are identical to the frontend types `ChecklistItem`, `ReferencedDocument`, `Clarification`, `Milestone`.

**Planned follow-ups (not in the initial list, needed by the existing frontend screens):** `PATCH /checklist-items/{id}`, `POST /tenders/{id}/checklist`, `PATCH /clarifications/{id}`, `PATCH /deadlines/{id}`, `POST /tenders/{id}/deadlines`, `POST /tenders/{id}/reviews/sign-off`, `DELETE /tenders/{id}`, `GET /tenders/{id}/documents/{docId}/blocks` (text viewer). Proposed for the next contract revision, and I'll not build them until you confirm.

## 3. Status mapping

| Backend `status` | Frontend `ComplianceStatus` |
|---|---|
| `compliant` | `compliant` |
| `partially_compliant` | `pending` |
| `needs_human_review` | `pending` |
| `not_assessed` | `processing` before a job finishes, otherwise `pending` |
| `non_compliant` | `high_risk` |

The API returns the full five-value backend status. The frontend should either extend `ComplianceStatus` to the five values (recommended, because the brief needs them distinguishable) or apply the mapping above in one adapter function.

## 4. Open questions for the frontend developer

1. Accept the five-value compliance status or keep the four-value mapping?
2. Is polling for job status acceptable (vs. Server-Sent Events)?
3. Should `contractValue` stay optional? The frontend currently takes it as a string.
4. Can the frontend upload files to the backend as `multipart`, instead of parsing in the browser (the current `mammoth`/PDF parsing)? The backend will be the source of truth for page-aware blocks.
