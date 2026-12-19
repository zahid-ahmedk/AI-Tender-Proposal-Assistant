import type { TenderRecord, UploadRfpInput } from '../types/tender';
import { buildSections, toTenderRecord } from './adapters';
import { ApiError } from './client';
import { analysisApi, assessmentApi, documentsApi, requirementsApi, tendersApi, workflowApi } from './endpoints';
import type { ApiBlock, ApiList, ApiRequirement } from './types';

const PAGE = 200;
/** Safety stop so a huge file cannot trigger hundreds of requests. */
const MAX_PAGES = 50;

async function readAll<T>(fetchPage: (offset: number) => Promise<ApiList<T>>): Promise<T[]> {
  const items: T[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await fetchPage(page * PAGE);
    items.push(...result.items);
    if (items.length >= result.total || result.items.length === 0) break;
  }
  return items;
}

/** Everything the screens need for one tender, assembled from the separate endpoints. */
export async function loadTenderRecord(tenderId: string): Promise<TenderRecord> {
  const [tender, documents, requirements, checklist, clarifications, deadlines, reviews] = await Promise.all([
    tendersApi.get(tenderId),
    documentsApi.list(tenderId).then((r) => r.items), // the backend caps a tender at 20 documents
    readAll((offset) => requirementsApi.list(tenderId, offset, PAGE)),
    workflowApi.checklist(tenderId),
    workflowApi.clarifications(tenderId),
    workflowApi.deadlines(tenderId),
    workflowApi.reviews(tenderId),
  ]);

  const readable = documents.filter((d) => d.processingStatus === 'extracted');
  const blockLists = await Promise.all(
    readable.map((doc) => readAll<ApiBlock>((offset) => documentsApi.blocks(tenderId, doc.id, offset, PAGE)))
  );
  const names = new Map(documents.map((d) => [d.id, d.name]));
  const sections = buildSections(blockLists.flat(), requirements as ApiRequirement[], names);

  return toTenderRecord({
    tender,
    documents,
    requirements,
    sections,
    checklist: checklist.items,
    referencedDocuments: checklist.referencedDocuments,
    clarifications: clarifications.items,
    deadlines,
    reviews: reviews.items,
  });
}

export async function loadAllTenders(): Promise<TenderRecord[]> {
  const list = await tendersApi.list();
  // One tender failing to load must not hide the others.
  const settled = await Promise.allSettled(list.items.map((t) => loadTenderRecord(t.id)));
  return settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
}

// ---------- upload -> extract -> analyze ----------

/** Start an analysis job and wait for it. Also used for "rescan" on an existing tender. */
export async function runAnalysis(tenderId: string, onProgress: (p: PipelineProgress) => void = () => {}): Promise<void> {
  onProgress({ stage: 'analyzing', percent: 0 });
  const started = await analysisApi.start(tenderId);
  const jobStart = Date.now();
  for (;;) {
    const job = await analysisApi.job(started.jobId);
    onProgress({ stage: 'analyzing', percent: job.progress });
    if (job.status === 'succeeded') return;
    if (job.status === 'failed' || job.status === 'cancelled') {
      throw new ApiError(500, job.errorCode ?? 'analysis_failed', job.errorMessage ?? 'The analysis failed.');
    }
    if (Date.now() - jobStart > POLL_LIMIT_MS) throw new ApiError(504, 'analysis_timeout', 'The analysis took too long.');
    await sleep(POLL_MS);
  }
}


/** Check every requirement of a tender against the company evidence library, and wait for the result. */
export async function runAssessment(tenderId: string, onProgress: (percent: number) => void = () => {}): Promise<void> {
  const started = await assessmentApi.start(tenderId);
  const jobStart = Date.now();
  for (;;) {
    const job = await analysisApi.job(started.jobId);
    onProgress(job.progress);
    if (job.status === 'succeeded') return;
    if (job.status === 'failed' || job.status === 'cancelled') {
      throw new ApiError(500, job.errorCode ?? 'assessment_failed', job.errorMessage ?? 'The assessment failed.');
    }
    if (Date.now() - jobStart > POLL_LIMIT_MS) throw new ApiError(504, 'assessment_timeout', 'The assessment took too long.');
    await sleep(POLL_MS);
  }
}

export type PipelineStage = 'creating' | 'uploading' | 'reading' | 'analyzing' | 'loading';

export interface PipelineProgress {
  stage: PipelineStage;
  /** 0-100 while a backend job reports it, otherwise undefined. */
  percent?: number;
}

export interface PipelineResult {
  tenderId: string;
  /** Per-file problems and analysis warnings the user should see. */
  warnings: string[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const POLL_MS = 2000;
const POLL_LIMIT_MS = 10 * 60 * 1000;

function parseContractValue(raw: string): number | undefined {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return undefined;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Create the tender, upload the original files, wait for extraction, run the AI analysis and wait for it.
 * Throws ApiError / Error with a message fit for a toast. The tender stays on the server if a later step fails,
 * so the caller can still open it (the returned error carries no tender id; callers reload the list).
 */
export async function runUploadPipeline(
  input: UploadRfpInput,
  files: File[],
  onProgress: (p: PipelineProgress) => void
): Promise<PipelineResult> {
  const warnings: string[] = [];

  onProgress({ stage: 'creating' });
  const tender = await tendersApi.create({
    title: input.title.trim(),
    issuingAuthority: input.issuingAuthority.trim(),
    sector: input.sector.trim(),
    contractValue: parseContractValue(input.contractValue),
    deadlineDate: input.deadlineDate || undefined,
  });

  onProgress({ stage: 'uploading' });
  const upload = await documentsApi.upload(tender.id, files);
  for (const r of upload.results) {
    if (r.status === 'rejected') warnings.push(`${r.fileName}: ${r.error?.message ?? 'rejected'}`);
  }
  if (!upload.results.some((r) => r.status === 'accepted')) {
    throw new ApiError(409, 'no_files_accepted', `No file was accepted. ${warnings.join(' ')}`.trim());
  }

  onProgress({ stage: 'reading' });
  const readStart = Date.now();
  for (;;) {
    const { items } = await documentsApi.list(tender.id);
    const pending = items.some((d) => d.processingStatus === 'uploaded' || d.processingStatus === 'extracting');
    if (!pending) {
      for (const d of items) {
        if (d.processingStatus === 'failed') warnings.push(`${d.name}: ${d.errorMessage ?? 'could not be read'}`);
        else for (const w of d.warnings) warnings.push(`${d.name}: ${w}`);
      }
      if (!items.some((d) => d.processingStatus === 'extracted')) {
        throw new ApiError(422, 'nothing_extracted', `No readable text was found in the uploaded files. ${warnings.join(' ')}`.trim());
      }
      break;
    }
    if (Date.now() - readStart > POLL_LIMIT_MS) throw new ApiError(504, 'extraction_timeout', 'Reading the documents took too long.');
    await sleep(POLL_MS);
  }

  await runAnalysis(tender.id, onProgress);

  try {
    const analysis = await analysisApi.latest(tender.id);
    warnings.push(...analysis.warnings);
  } catch {
    /* warnings are a courtesy; the tender itself is loaded by the caller */
  }
  onProgress({ stage: 'loading' });
  return { tenderId: tender.id, warnings };
}
