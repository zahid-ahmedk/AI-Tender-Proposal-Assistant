# TenderIQ — API Contract (v0.1, DRAFT for frontend review)

Base URL: `http://localhost:8000/api`. JSON in camelCase, matching `frontend/src/types/tender.ts`.
IDs are UUID strings. Dates are ISO 8601 (`YYYY-MM-DD` for date-only, full timestamp otherwise).

## 1. Conventions

**Auth:** `Authorization: Bearer <token>` from `POST /auth/login`. A token always wins; an invalid or expired one is `401 unauthorized` and never falls back to the dev stub. Without a token, the dev header stub (`X-Org-Id` / `X-User-Id`, acting as an administrator) applies only while `DEV_AUTH_STUB=true`; with it off, a missing token is `401`. The organisation and role always come from the database user, not from the token, so deactivating a user or changing a role takes effect on their next request. See section 2, *Authentication and users*.

**Errors** (all non-2xx):
```json
{ "error": { "code": "validation_error", "message": "Human readable", "details": [{ "field": "deadlineDate", "message": "Required" }] } }
```
Codes: `validation_error` 422, `not_found` 404, `conflict` 409 (e.g. duplicate file, job already running), `file_too_large` 413, `unsupported_file_type` 415, `file_limit_exceeded` 409, `external_llm_not_allowed` 403, `llm_not_configured` 409, `forbidden` 403, `internal_error` 500.
In upload results the same codes appear per file. Extraction failures are not HTTP errors; they appear on the document as `errorCode`: `no_text_extracted`, `pdf_encrypted`, `corrupt_file`, `extraction_failed`.

**Pagination** on lists: `?limit=50&offset=0` -> `{ "items": [...], "total": 123 }`.

**Source reference** (used everywhere traceability applies):
```json
{ "documentId": "uuid", "fileName": "RFP.pdf", "pageNumber": 12, "sectionRef": "4.2", "clauseRef": "4.2.1", "sourceText": "The Contractor shall ..." }
```
`pageNumber` is `null` for DOCX/XLSX, as in the frontend.

## 2. Endpoints

### Authentication and users  (implemented)

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/auth/login` | anyone | Body `{ email, password }` -> `{ accessToken, tokenType: "bearer", expiresIn (seconds), user }`. Wrong password, unknown email and a deactivated account all return the same `401 invalid_credentials`. After 8 failed attempts for one email (or 40 from one address) in 15 minutes: `429 too_many_attempts` |
| GET | `/auth/me` | signed in | The current `User` |
| POST | `/auth/change-password` | signed in | Body `{ currentPassword, newPassword }` -> `204` (`401` if the current one is wrong; `422` if the new one is too weak) |
| GET | `/users` | any role | `{ items: User[], total }` for the whole organisation, so owners and reviewers can be picked |
| POST | `/users` | admin | Body `{ email, fullName, role, password }` -> `201 User`. `409` if the email is used anywhere |
| PATCH | `/users/{id}` | admin | Body `{ fullName?, role?, isActive?, password? }`. `409` for removing the only active administrator or deactivating yourself |

**User**: `{ id, email, fullName, role: "admin|bid_manager|reviewer|viewer", isActive, createdAt }`. Passwords must be 10 to 128 characters, not the email address, not trivially repetitive. There is no public sign-up: the first administrator is created with `python -m app.cli create-admin`.

**Roles** (`403 forbidden` when the role is too low):

| Role | Can |
|---|---|
| viewer | read everything in the organisation |
| reviewer | also edit review work: requirement status/comments/draft responses, checklist items and missing documents, clarifications (create, edit), deadline edits and ticking |
| bid_manager | also create, edit and delete tenders, upload and delete documents, run analysis, delete clarifications, add and remove deadlines, sign off and revoke |
| admin | also manage users |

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

### Documents  (implemented)
| Method | Path | Notes |
|---|---|---|
| POST | `/tenders/{id}/documents` | `multipart/form-data`, field `files` (one or many). PDF, DOCX, XLSX only. Always `200` with a per-file outcome |
| GET | `/tenders/{id}/documents` | `{ items: Document[], total }` |
| DELETE | `/documents/{id}` | `204`. Soft delete; the stored file and extracted text are removed. Requirements that cited it keep their source text and get `sourceRemoved: true` |
| DELETE | `/tenders/{id}` | `204`. Soft delete: the tender disappears from every list and endpoint; its uploaded files and extracted text are removed. `409` while an analysis or file reading is still running (try again when it finishes) |
| GET | `/tenders/{id}/documents/{docId}/blocks` | Extracted text with its position. `?pageNumber=&limit=200&offset=0`. Use it to check what was read from a file |

Upload response:
```json
{ "results": [
  { "fileName": "RFP.pdf", "status": "accepted", "document": { } },
  { "fileName": "RFP-copy.pdf", "status": "rejected", "error": { "code": "conflict", "message": "Duplicate of 'RFP.pdf' already in this tender" } }
] }
```
A rejected file never blocks the others in the same request. An accepted file starts with `processingStatus: "uploaded"`; extraction then runs in the background, so poll `GET .../documents` until every document is `extracted` or `failed`.

**Document**
```json
{ "id": "uuid", "tenderId": "uuid", "name": "RFP.pdf", "kind": "pdf", "size": 482113, "pages": 184,
  "sha256": "...", "processingStatus": "uploaded|extracting|extracted|failed",
  "errorCode": null, "errorMessage": null,
  "warnings": ["Page 3 has no extractable text (possibly a scanned image). OCR is not supported yet."],
  "blockCount": 412, "uploadedAt": "2026-12-06T10:00:00Z" }
```
`pages` is `null` for DOCX and XLSX. `warnings` lists anything the extractor could not read; show it to the user. `size` is bytes.

**Block**
```json
{ "id": "uuid", "blockIndex": 14, "blockType": "heading|paragraph|table_row|sheet_row",
  "pageNumber": 12, "sectionRef": "4.2", "sheetName": null, "rowNumber": null,
  "text": "4.2.1 The Contractor shall ...", "meta": { "clauseRef": "4.2.1" } }
```
`pageNumber` is set for PDFs only. `sheetName`/`rowNumber` are set for XLSX rows (`rowNumber` is the real Excel row). Table rows carry `meta.cells`, `meta.tableIndex` and `meta.rowIndex`. `sectionRef` and `meta.clauseRef` are detected from numbering and are heuristics.

Limits (configurable): 50 MB per file, 20 documents per tender, 200 MB per request.

### Analysis  (implemented)
| Method | Path | Notes |
|---|---|---|
| POST | `/tenders/{id}/analyze` | Body `{ "mode": "full" \| "rescan" }` (optional; both behave the same today). `202 { jobId, status: "queued", stage, progress }` |
| GET | `/analysis-jobs/{id}` | Poll every 2 s until `succeeded` or `failed` |
| GET | `/tenders/{id}/analysis` | The latest completed analysis. `404` until one has succeeded |

Errors on `analyze`: `409 conflict` (no documents, documents still being read, or an analysis already running), `403 external_llm_not_allowed` (see below), `409 llm_not_configured`.

**AnalysisJob**: `{ id, tenderId, status: "queued|running|succeeded|failed|cancelled", stage, progress: 0-100, errorCode, errorMessage, provider, model, startedAt, finishedAt }`. `stage` goes `preparing`, `overview`, `requirements`, `submission`, `saving`, `done`. Failed jobs carry `errorCode` such as `llm_no_valid_output`, `llm_auth_failed`, `llm_timeout`, `llm_rate_limited`, `llm_output_truncated`, `no_text`, `analysis_failed` or `interrupted` (server restarted mid-run).

**Analysis** (`GET /tenders/{id}/analysis`):
```json
{ "jobId": "uuid", "finishedAt": "...", "provider": "fake", "model": "rule-based",
  "metadata": { "title": "...", "refNumber": "RFP-2026-014", "issuingAuthority": "...", "submissionDeadline": "2027-01-15",
                "submissionMethod": "Etimad portal", "contact": { "name": null, "email": "...", "phone": null },
                "sources": { "refNumber": { "documentId": "uuid", "fileName": "RFP.pdf", "pageNumber": 1, "sectionRef": null, "clauseRef": null, "sourceText": "..." } } },
  "scope": { "overview": "", "scopeOfWork": "", "technicalScope": "", "deliverables": [], "keyObligations": [], "milestones": [] },
  "submissionRequirements": { "forms": [], "certifications": [], "registrations": [], "technicalProposal": [], "financialProposal": [], "supportingDocuments": [], "instructions": [] },
  "stats": { "llmCalls": 7, "chunks": 3, "requirementsSaved": 7, "droppedUnverified": 0, "droppedInvalid": 0 },
  "warnings": [] }
```
Each `submissionRequirements` item is `{ name, group, mandatory, source }` where `source` is a Source reference. `metadata` values appear only if their quote was found in the document; otherwise they are `null` and a warning explains why. `scope` is an AI-written summary and is not individually source-checked. Show `warnings` to the user.

**Trust rules the backend enforces**
- The AI never sets compliance. Every requirement starts `not_assessed`, or `needs_human_review` when the obligation is unclear, the risk is high, or the source matched only approximately.
- Page, section and clause come from the stored document block, never from the model. A quote that cannot be found in the text is dropped and counted in `stats.droppedUnverified`.
- A rerun replaces untouched AI output only. Requirements with a human decision, owner, draft response or approval, and checklist items, clarifications and deadlines a person has touched, are kept. Requirement numbers are never reused. A clarification number is only freed when its unsent draft is deleted.
- Tender fields (`refNumber`, `deadlineDate`, `submissionMethod`, `contactDetails`, `executiveSummary`) are filled only when empty. `stage` moves from `extracting` to `in_review` (or `high_risk` when any requirement is high risk).
- **Privacy gate:** with an external provider (`LLM_PROVIDER=openai`) the call is refused with `403 external_llm_not_allowed` unless the organisation has `llm_external_allowed = true` (off by default). The default provider `fake` is local, and nothing leaves the machine.

### Requirements and compliance  (implemented)
| Method | Path | Notes |
|---|---|---|
| GET | `/tenders/{id}/requirements` | `?category=Technical&status=needs_human_review&mandatory=true&q=text&limit&offset` -> `{ items, total }` |
| PATCH | `/requirements/{id}` | Human edits: `status`, `comment`, `riskSeverity`, `riskNote`, `ownerId`, `draftResponse`, `responseApproved` |

**Requirement**
```json
{ "id": "uuid", "reqCode": "REQ-002", "tenderId": "uuid", "title": "", "summary": "",
  "category": "Technical|Security|Legal|Commercial", "obligation": "mandatory|optional|unclear",
  "clauseRef": "2.2", "sectionRef": "2", "pageNumber": 2,
  "source": { "documentId": "uuid", "fileName": "RFP.pdf", "pageNumber": 2, "sectionRef": "2", "clauseRef": "2.2", "sourceText": "..." },
  "sourceQuote": "...", "sourceRemoved": false,
  "status": "not_assessed|needs_human_review|partially_compliant|compliant|non_compliant",
  "riskSeverity": "Low|Medium|High", "riskNote": "", "confidence": null,
  "ownerId": null, "draftResponse": "", "responseApproved": false, "statusSetByHuman": false,
  "aiAssessment": { "status": "needs_human_review", "confidence": null, "rationale": "", "evidence": [] },
  "decisions": [ { "id": "uuid", "by": "uuid|null", "fromStatus": "", "toStatus": "", "comment": "", "at": "" } ] }
```
`aiAssessment` is read-only and never changes. A `PATCH` that changes `status` appends a decision; a `comment` is required to move a `needs_human_review` or `non_compliant` requirement to `compliant`. `confidence` is `null` (not scored). The document sections used by the frontend's analyzer view are not provided yet.

### Company evidence and compliance assessment  (implemented)

The evidence library holds the company's own documents (certificates, policies, past projects...). It belongs to the organisation, not to a tender, so it is uploaded once and used for every tender. Any role can read it; `bid_manager` and above change it.

| Method | Path | Notes |
|---|---|---|
| GET | `/evidence` | `{ items: Evidence[], total }` |
| POST | `/evidence` | `multipart/form-data`: `file` (PDF/DOCX/XLSX) plus optional `title`, `evidenceType`, `validUntil` (`YYYY-MM-DD`), `notes`. `201` with the item; text extraction runs in the background, so poll `GET /evidence` until `processingStatus` is `extracted` or `failed` |
| PATCH | `/evidence/{id}` | `{ title?, evidenceType?, validUntil?, notes? }` |
| DELETE | `/evidence/{id}` | `204`. The file and its extracted text are removed; earlier assessments keep their short quotes |
| POST | `/tenders/{id}/assess` | `202 { jobId, status: "queued", stage, progress }`. Poll `GET /analysis-jobs/{jobId}` (`kind: "assessment"`) |
| GET | `/tenders/{id}/assessment` | Latest finished run: `{ jobId, finishedAt, stats, warnings, provider, model, evidenceDocuments }` |

**Evidence** `{ id, title, evidenceType: certificate|policy|past_project|financial|insurance|cv|other, fileName, kind, size, pages, processingStatus, errorCode, errorMessage, warnings, blockCount, validUntil, expired, notes, uploadedAt }`.

Errors on upload: `415 unsupported_file_type`, `413 file_too_large`, `409 conflict` (same file already in the library), `422 validation_error`. Errors on `assess`: `409 no_evidence` (nothing uploaded or nothing readable), `409 conflict` (no requirements yet, evidence still being read, or a job already running), `403 external_llm_not_allowed`.

How a requirement is assessed: the passages of the evidence library most likely to answer it are found by keyword search (no embeddings), the model is shown only those, and the result goes into the requirement's `aiAssessment` and `status`. Rules the server enforces:

- A `compliant`, `partially_compliant` or `non_compliant` result must carry at least one quote that really appears in the cited passage. Otherwise the requirement becomes `needs_human_review`.
- Missing evidence is never `non_compliant`. Requirements with no matching passage become `needs_human_review` with the rationale "No passage in the company evidence library matched this requirement".
- Evidence that has expired, or expires before the tender's submission deadline, cannot support `compliant`.
- A requirement that is high risk or has an unclear obligation is never made `compliant` automatically: `aiAssessment.status` may say `compliant`, but `status` is `needs_human_review`.
- A status a person has set is never overwritten. Re-running an assessment replaces earlier AI results only.
- `aiAssessment.evidence` entries: `{ documentId, fileName, title, pageNumber, sectionRef, quote, validUntil, expired, expiresBeforeDeadline }`. `confidence` stays `null`.
- Re-running the document analysis (`/analyze`) rebuilds untouched requirements, so run the assessment again afterwards.

### Checklist, missing documents, clarifications, deadlines, reviews  (implemented)
| Method | Path | Response |
|---|---|---|
| GET | `/tenders/{id}/checklist` | `{ items: ChecklistItem[], referencedDocuments: ReferencedDocument[] }` |
| GET | `/tenders/{id}/missing-documents` | `{ items: ReferencedDocument[], total }` |
| GET | `/tenders/{id}/clarifications` | `{ items: Clarification[], total }` |
| POST | `/tenders/{id}/clarifications` | Body `{ question, category?, priority?, clauseRef?, pageNumber?, requirementId?, ownerId? }` -> `201 Clarification` (`CL-nnn`, status `draft`) |
| GET | `/tenders/{id}/deadlines` | `{ submission: { date, label } \| null, items: Milestone[] }` |
| GET | `/tenders/{id}/reviews` | `{ items: ReviewAssignment[], total }` (empty until review assignment is built) |

- **ChecklistItem** `{ id, catalogId, name, group: "Forms & Declarations|Commercial|Technical|Company & Qualification", source: "detected|standard|manual", status: "missing|in_progress|ready|not_applicable", ownerId, note, mandatory, evidence: { clauseRef, pageNumber, quote, requirementId, mentions } \| null }`
- **ReferencedDocument** `{ id, label, clauseRef, pageNumber, quote, requirementId, missingFromPackage, resolved, availability, reviewStatus }`. `missingFromPackage` is true when no uploaded file name or heading carries that label.
- **Clarification** `{ id, ref, question, category, priority: "Low|Medium|High", status: "draft|submitted|answered|closed", kind: "ambiguity|conflict|missing_info|other", ownerId, clauseRef, pageNumber, requirementId, createdAt, submittedAt, answeredAt, response, createdByAi }`
- **Milestone** `{ id, kind, label, date, done, source: "detected|manual", clauseRef, pageNumber }`. The submission deadline is returned separately as `submission`.

**Checklist edits** (built):

| Method | Path | Notes |
|---|---|---|
| POST | `/tenders/{id}/checklist` | Body `{ name (1-300), group }` -> `201 ChecklistItem` (`source: "manual"`, `status: "missing"`) |
| PATCH | `/checklist-items/{id}` | Body `{ status?, ownerId?, note? (max 4000) }`. `ownerId` must be a user in the organisation; `null` clears it |
| DELETE | `/checklist-items/{id}` | `204`. Only `manual` items; detected and standard items return `409` (set them to `not_applicable` instead) |
| PATCH | `/missing-documents/{id}` | Body `{ resolved }`. Records who resolved it and when |

A rerun of the analysis keeps every item touched by these calls.

**Clarification, deadline and sign-off edits** (built):

| Method | Path | Notes |
|---|---|---|
| PATCH | `/clarifications/{id}` | Body `{ question?, category?, priority?, status?, ownerId?, response? }`. Moving to `submitted` stamps `submittedAt` the first time; `answered` stamps `answeredAt`; going back to `draft` clears both dates |
| DELETE | `/clarifications/{id}` | `204`. Drafts only; a question already sent to the client returns `409` (close it instead) |
| POST | `/tenders/{id}/deadlines` | Body `{ kind, label, date }` -> `201 Milestone` (`source: "manual"`). `kind` is any milestone kind except `submission`, which is edited on the tender (`PATCH /tenders/{id}` `deadlineDate`) |
| PATCH | `/deadlines/{id}` | Body `{ label?, date?, done? }`. Changing the label or date of a detected milestone makes it `manual`, so a rerun keeps it |
| DELETE | `/deadlines/{id}` | `204` |
| POST | `/tenders/{id}/reviews/sign-off` | Body `{ note, openItems }` -> `201 ReviewAssignment` (`kind: "sign_off"`, `status: "done"`). `note` is required when `openItems > 0`. Signing again replaces the earlier record |
| DELETE | `/tenders/{id}/reviews/sign-off` | `204`; `404` when there is no sign-off |

`openItems` is the count the screen showed as open at the moment of sign-off; the server stores it as given. Sign-offs are recorded against the acting user (`X-User-Id`, or none under the dev stub). A deleted draft frees its `CL-nnn` number if it was the highest.

**Still to build**: document sections for the analyzer view are derived in the browser from `/documents/{id}/blocks`; users and roles (login) are not built, so owner ids are only accepted when they are real user ids.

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
