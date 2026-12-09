# TenderIQ — Database Schema (v0.1, implemented in `app/models/`)

PostgreSQL 15+, SQLAlchemy 2, Alembic. All primary keys are UUID (`gen_random_uuid()`).
Every table has `created_at` and `updated_at` (timestamptz). Every tenant-owned table carries
`organization_id` so isolation is enforced in every query, not only at the tender level.

## Entity overview

```
organizations 1─* users
organizations 1─* tenders
tenders 1─* tender_documents 1─* document_versions 1─* document_blocks
tenders 1─* analysis_jobs
tenders 1─* requirements 1─1 compliance_reviews 1─* compliance_decisions
tenders 1─* checklist_items
tenders 1─* missing_documents
tenders 1─* clarifications
tenders 1─* deadlines
tenders 1─* review_assignments
organizations 1─* activity_logs
```

## Tables

### organizations
`id`, `name`, `slug` (unique), `llm_external_allowed` bool default false (gate for sending data to an external AI provider).

### users
`id`, `organization_id` FK, `email` (unique), `full_name`, `role` enum(`admin`,`bid_manager`,`reviewer`,`viewer`), `password_hash` (nullable until auth phase), `is_active`.

### tenders
`id`, `organization_id`, `ref_number`, `title`, `issuing_authority`, `sector`, `contract_value` numeric(18,2) null, `currency`, `deadline_date` date null, `submission_method` null, `contact_details` jsonb null, `executive_summary` text, `stage` enum(`extracting`,`in_review`,`high_risk`,`ready_to_submit`), `win_probability` smallint null (never invented), `lead_owner_id` FK users null, `page_count` int null, `deleted_at` null (soft delete).
Unique: (`organization_id`, `ref_number`) where `ref_number` not null and `deleted_at` is null.

### tender_documents
Logical file in a package.
`id`, `organization_id`, `tender_id`, `file_name`, `kind` enum(`pdf`,`docx`,`xlsx`), `deleted_at` null. The current version is the one with the highest `version_no`.

### document_versions
Physical stored file and its processing state.
`id`, `organization_id`, `document_id`, `version_no`, `original_name`, `storage_key` (random, never the user filename), `mime_type`, `size_bytes`, `sha256` (duplicate detection, unique per tender), `page_count` null, `processing_status` enum(`uploaded`,`extracting`,`extracted`,`failed`), `error_code` null, `error_message` null, `uploaded_by` FK.
Original file bytes live in storage (local disk first, S3-compatible later). Extracted text is stored separately in `document_blocks`.

### document_blocks
Extracted text kept apart from the original file, with location.
`id`, `organization_id`, `document_version_id`, `block_index` int, `block_type` enum(`heading`,`paragraph`,`table_row`,`sheet_row`), `page_number` int null (null for DOCX/XLSX), `section_ref` text null, `sheet_name` null, `row_number` null, `text` text, `meta` jsonb (table id, cell coordinates, heading level).
Index: (`document_version_id`, `block_index`).

### analysis_jobs
`id`, `organization_id`, `tender_id`, `status` enum(`queued`,`running`,`succeeded`,`failed`,`cancelled`), `stage` text (e.g. `metadata`, `scope`, `requirements`, `submission`, `clarifications`, `compliance`), `progress` smallint 0–100, `llm_provider`, `llm_model`, `prompt_version`, `input_hash`, `error_message` null, `started_at`, `finished_at`, `requested_by`.
Rule: only one `queued`/`running` job per tender.

### requirements
`id`, `organization_id`, `tender_id`, `analysis_job_id` null (null = created by a person), `req_code` (e.g. `REQ-014`), `title`, `description`, `category` enum(`technical`,`security`,`legal`,`commercial`), `obligation` enum(`mandatory`,`optional`,`unclear`), `risk_severity` enum(`low`,`medium`,`high`), `risk_note`, `draft_response`, `response_approved` bool, `owner_id` null, `confidence` smallint null (0–100; null = not scored).
Traceability (all required together, enforced by the extraction validator):
`source_document_id` FK, `source_version_id` FK, `source_block_id` FK null, `page_number` null, `section_ref` null, `clause_ref` null, `source_text` text not null.

### compliance_reviews
One row per requirement. Holds the **AI assessment**, which is never edited after it is written.
`id`, `requirement_id` unique, `ai_status` enum(`compliant`,`partially_compliant`,`non_compliant`,`not_assessed`,`needs_human_review`), `ai_confidence` smallint null, `ai_evidence` jsonb (list of `{document_id, page, quote}`), `ai_rationale` text, `analysis_job_id`, `effective_status` (denormalised current status), `status_set_by_human` bool.

### compliance_decisions
Append-only human history, so the AI result and human decisions stay distinguishable.
`id`, `review_id`, `decided_by` FK users, `from_status`, `to_status`, `comment`, `decided_at`.
`effective_status` on the review equals the latest decision, or `ai_status` when there is none. A rescan never overwrites a row where `status_set_by_human` is true.

### checklist_items
`id`, `organization_id`, `tender_id`, `catalog_id` null, `name`, `group_name` enum(`forms_declarations`,`commercial`,`technical`,`company_qualification`), `source` enum(`detected`,`standard`,`manual`), `status` enum(`missing`,`in_progress`,`ready`,`not_applicable`), `mandatory` bool null, `owner_id` null, `note`, evidence columns (`evidence_clause_ref`, `evidence_page`, `evidence_quote`, `evidence_requirement_id`, `evidence_mentions`).

### missing_documents
Documents the tender refers to (appendix, schedule, addendum).
`id`, `organization_id`, `tender_id`, `label`, `evidence_text`, `clause_ref`, `page_number`, `requirement_id` null, `availability` enum(`missing_from_package`,`present`,`unknown`), `review_status` enum(`open`,`resolved`), `resolved_by` null, `resolved_at` null.

### clarifications
`id`, `organization_id`, `tender_id`, `ref` (`CL-001`, unique per tender), `question`, `category` enum(`technical`,`security`,`legal`,`commercial`,`general`), `priority` enum(`low`,`medium`,`high`), `status` enum(`draft`,`submitted`,`answered`,`closed`), `kind` enum(`ambiguity`,`conflict`,`missing_info`,`other`), `owner_id`, `clause_ref`, `page_number`, `requirement_id` null, `response` text, `submitted_at`, `answered_at`, `created_by_ai` bool.

### deadlines
`id`, `organization_id`, `tender_id`, `kind` enum(`submission`,`clarification_cutoff`,`site_visit`,`bid_decision`,`internal_review`,`addendum`,`custom`), `label`, `due_date` date, `due_at` timestamptz null, `done` bool, `source` enum(`detected`,`manual`), `clause_ref`, `page_number`.

### review_assignments
`id`, `organization_id`, `tender_id`, `requirement_id` null, `checklist_item_id` null, `assignee_id`, `assigned_by`, `status` enum(`open`,`done`), `due_at` null, `note`.
Also stores the final tender sign-off (`kind = sign_off`, `note`, `open_items`).

### activity_logs
`id`, `organization_id`, `tender_id` null, `actor_id` null, `action` text (e.g. `requirement.status_changed`), `entity_type`, `entity_id`, `details` jsonb, `ip_address` null, `created_at`. Append-only.

## Design decisions to confirm

1. **Enums as Postgres enums vs. text + check constraint.** I propose text + check constraints, because adding a value later is an easy migration instead of an `ALTER TYPE`.
2. **Soft delete** for tenders and documents so analysis history and activity logs stay valid.
3. **Duplicate detection** is by SHA-256 within a tender; the same file in a different tender is allowed.
4. **Status mapping** between the backend and your frontend's four statuses is in `API_CONTRACT.md` section 3.
5. **Background jobs:** FastAPI `BackgroundTasks` now (simplest, runs in-process), behind a small `JobRunner` interface so it can move to a queue (ARQ or Celery) later without touching routes.


## Changes made while implementing

- `tenders.deadline_at` became `deadline_date` (date), matching the frontend's `deadlineDate`.
- `tender_documents.current_version_id` was dropped (circular foreign key); the current version is the highest `version_no`.
- `checklist_items.group` became `group_name` (`group` is a reserved SQL word).
- `analysis_jobs.result` (JSON) stores the validated metadata/scope/submission payload served by `GET /tenders/{id}/analysis`.
- `compliance_reviews` and `compliance_decisions` are separate tables, so the AI result and the human history stay distinguishable (16 tables in total).
- `document_versions.warnings` (JSON) was added in migration `0002`: things the extractor could not read (blank/scanned pages, hidden sheets, automatic numbering).
- The unique `(tender_id, sha256)` constraint became a plain index; duplicates are checked in the service against non-deleted documents only, so a deleted file can be uploaded again.
- No schema change in the AI-analysis step. `analysis_jobs.result` holds the analysis payload; requirements and their reviews, checklist items, missing documents, clarifications and deadlines are written in one transaction when a job succeeds.
