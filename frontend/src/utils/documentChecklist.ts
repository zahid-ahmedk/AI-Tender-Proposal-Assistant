import type {
  ChecklistGroup,
  ChecklistItem,
  ChecklistStatus,
  DocumentSection,
  ReferencedDocument,
} from '../types/tender';

/**
 * Built-in catalogue of documents a construction bid usually needs.
 *
 * `pattern` is matched against each extracted clause. A match makes the item
 * "detected" and records where the tender mentions it. Entries marked
 * `standard` are listed even when the tender text never mentions them, because
 * they are expected in almost every construction bid; those are labelled
 * "Standard" in the UI so nobody mistakes them for a stated requirement.
 */
interface CatalogEntry {
  id: string;
  name: string;
  group: ChecklistGroup;
  standard: boolean;
  pattern: RegExp;
}

export const DOCUMENT_CATALOG: CatalogEntry[] = [
  // Forms & Declarations
  {
    id: 'form-of-tender',
    name: 'Signed Form of Tender',
    group: 'Forms & Declarations',
    standard: true,
    pattern: /form of tender|bid form|tender form|letter of (?:tender|bid)|offer letter/i,
  },
  {
    id: 'bid-security',
    name: 'Bid Security / Tender Bond',
    group: 'Forms & Declarations',
    standard: false,
    pattern: /bid bond|tender bond|bid security|tender security|bid guarantee|tender guarantee/i,
  },
  {
    id: 'power-of-attorney',
    name: 'Power of Attorney / Authorised Signatory',
    group: 'Forms & Declarations',
    standard: false,
    pattern: /power of attorney|authori[sz]ed signatory|board resolution/i,
  },
  {
    id: 'integrity-declaration',
    name: 'Conflict of Interest / Anti-Corruption Declaration',
    group: 'Forms & Declarations',
    standard: false,
    pattern:
      /conflict of interest|anti-?bribery|anti-?corruption|integrity (?:pact|declaration)|code of conduct/i,
  },
  {
    id: 'site-visit-certificate',
    name: 'Site Visit Attendance Certificate',
    group: 'Forms & Declarations',
    standard: false,
    pattern: /site visit|site inspection|site briefing|pre-?bid (?:meeting|visit)/i,
  },
  {
    id: 'litigation-declaration',
    name: 'Litigation & Disputes Declaration',
    group: 'Forms & Declarations',
    standard: false,
    pattern: /litigation|pending (?:claims|disputes)|arbitration history/i,
  },

  // Commercial
  {
    id: 'priced-boq',
    name: 'Priced Bill of Quantities',
    group: 'Commercial',
    standard: true,
    pattern: /bill of quantities|\bBoQ\b|schedule of rates|pricing schedule|price schedule/i,
  },
  {
    id: 'rate-analysis',
    name: 'Rate Analysis / Cost Breakdown',
    group: 'Commercial',
    standard: false,
    pattern: /rate analysis|cost breakdown|build-?up of rates|unit rate/i,
  },
  {
    id: 'cash-flow',
    name: 'Cash Flow Forecast / Payment Schedule',
    group: 'Commercial',
    standard: false,
    pattern: /cash\s?flow|payment schedule|milestone payment/i,
  },

  // Technical
  {
    id: 'method-statement',
    name: 'Construction Methodology / Method Statement',
    group: 'Technical',
    standard: true,
    pattern: /method statement|construction methodology|methodology|technical proposal/i,
  },
  {
    id: 'programme',
    name: 'Construction Programme',
    group: 'Technical',
    standard: true,
    pattern:
      /\bprogramme\b|construction (?:program|schedule)|baseline (?:program|schedule)|gantt|critical path|time schedule/i,
  },
  {
    id: 'key-personnel',
    name: 'Organisation Chart & Key Personnel CVs',
    group: 'Technical',
    standard: true,
    pattern:
      /key personnel|curricul(?:um|a) vitae|\bCVs?\b|organi[sz]ation chart|project team|site manager/i,
  },
  {
    id: 'plant-equipment',
    name: 'Plant & Equipment List',
    group: 'Technical',
    standard: false,
    pattern: /plant and equipment|equipment list|plant list|construction equipment|machinery/i,
  },
  {
    id: 'quality-plan',
    name: 'Quality Management Plan',
    group: 'Technical',
    standard: false,
    pattern:
      /quality (?:management|assurance|control) plan|\bQA\s?\/\s?QC\b|inspection and test plan|\bITP\b|ISO 9001/i,
  },
  {
    id: 'hse-plan',
    name: 'Health, Safety & Environment Plan',
    group: 'Technical',
    standard: true,
    pattern:
      /health,? safety|\bHSE\b|safety (?:plan|management)|ISO 45001|ISO 14001|environmental management/i,
  },
  {
    id: 'subcontractor-list',
    name: 'Subcontractor & Supplier List',
    group: 'Technical',
    standard: false,
    pattern:
      /sub-?contractors?|nominated (?:sub-?contractor|supplier)|approved (?:supplier|vendor)|list of suppliers/i,
  },

  // Company & Qualification
  {
    id: 'company-registration',
    name: 'Company Registration & Contractor Licences',
    group: 'Company & Qualification',
    standard: true,
    pattern:
      /certificate of (?:incorporation|registration)|trade licen[cs]e|contractor'?s? licen[cs]e|company registration|business licen[cs]e|pre-?qualification|commercial registration|\bCR (?:certificate|number)|chamber of commerce|saudi[sz]ation|nitaqat|municipal licen[cs]e/i,
  },
  {
    id: 'tax-clearance',
    name: 'Tax Clearance / Compliance Certificates',
    group: 'Company & Qualification',
    standard: false,
    pattern:
      /tax (?:clearance|compliance|registration|certificate)|vat (?:registration|certificate)|social security|zakat|\bGOSI\b|social insurance/i,
  },
  {
    id: 'financial-statements',
    name: 'Audited Financial Statements & Bank Reference',
    group: 'Company & Qualification',
    standard: true,
    pattern:
      /audited (?:financial )?statements|financial statements|bank (?:statement|reference|letter)|financial capacity|annual turnover/i,
  },
  {
    id: 'experience-references',
    name: 'Similar Project Experience & References',
    group: 'Company & Qualification',
    standard: true,
    pattern:
      /similar projects?|past (?:performance|experience)|project references?|completion certificates?|track record|experience (?:record|statement)/i,
  },
  {
    id: 'insurance',
    name: 'Insurance Certificates',
    group: 'Company & Qualification',
    standard: true,
    pattern:
      /insurance|contractor'?s all risks?|public liability|professional indemnity|workmen'?s compensation|employer'?s liability/i,
  },
  {
    id: 'joint-venture',
    name: 'Joint Venture / Consortium Agreement',
    group: 'Company & Qualification',
    standard: false,
    pattern: /joint venture|consortium|\bJV\b/i,
  },
];

export const CHECKLIST_GROUPS: ChecklistGroup[] = [
  'Forms & Declarations',
  'Commercial',
  'Technical',
  'Company & Qualification',
];

const DEFAULT_OWNER_ID = 'tm-owner';

function excerptAround(text: string, index: number, matchLength: number): string {
  const flat = text.replace(/\s+/g, ' ');
  const flatIndex = Math.min(index, Math.max(flat.length - 1, 0));
  const start = Math.max(0, flatIndex - 70);
  const end = Math.min(flat.length, flatIndex + matchLength + 90);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}

const MANDATORY_WORDING =
  /\b(shall|must|mandatory|is required|are required|required to|failure to|disqualif\w*|rejected|will not be considered|non-?responsive)\b/i;

/** The sentence around a match, so "shall" in a neighbouring sentence does not count. */
function sentenceAround(text: string, index: number): string {
  const before = text.slice(0, index);
  const start = Math.max(before.lastIndexOf('. '), before.lastIndexOf('; '), before.lastIndexOf('\n')) + 1;
  const afterMatch = text.slice(index);
  const endRel = afterMatch.search(/[.;](\s|$)/);
  return text.slice(start, endRel === -1 ? text.length : index + endRel + 1);
}

/**
 * Builds the checklist for a tender from its extracted clauses: every
 * "standard" entry, plus any other catalogue entry the tender text mentions.
 */
export function buildChecklist(tenderId: string, sections: DocumentSection[]): ChecklistItem[] {
  const clauses = sections.flatMap((s) => s.clauses);

  return DOCUMENT_CATALOG.flatMap((entry): ChecklistItem[] => {
    let mentions = 0;
    let mandatory = false;
    let first: ChecklistItem['evidence'];

    for (const clause of clauses) {
      const match = entry.pattern.exec(clause.paragraphText);
      if (!match) continue;
      mentions += 1;
      if (MANDATORY_WORDING.test(sentenceAround(clause.paragraphText, match.index))) mandatory = true;
      if (!first) {
        first = {
          clauseRef: clause.clauseRef,
          pageNumber: clause.pageNumber,
          quote: excerptAround(clause.paragraphText, match.index, match[0].length),
          requirementId: clause.requirementId,
          mentions: 0,
        };
      }
    }

    if (mentions === 0 && !entry.standard) return [];

    return [
      {
        id: `${tenderId}-doc-${entry.id}`,
        catalogId: entry.id,
        name: entry.name,
        group: entry.group,
        source: mentions > 0 ? 'detected' : 'standard',
        status: 'missing',
        ownerId: DEFAULT_OWNER_ID,
        note: '',
        evidence: first ? { ...first, mentions } : undefined,
        mandatory: mentions > 0 ? mandatory : undefined,
      },
    ];
  });
}

/**
 * Re-runs detection but keeps everything a person already decided: status,
 * owner, note, manual items and items that are no longer detected.
 */
export function mergeChecklist(existing: ChecklistItem[], detected: ChecklistItem[]): ChecklistItem[] {
  const byCatalogId = new Map(
    existing.filter((i) => i.catalogId).map((i) => [i.catalogId as string, i])
  );
  const detectedIds = new Set(detected.map((d) => d.catalogId));

  const merged = detected.map((fresh) => {
    const prior = fresh.catalogId ? byCatalogId.get(fresh.catalogId) : undefined;
    if (!prior) return fresh;
    return {
      ...prior,
      source: fresh.source,
      evidence: fresh.evidence,
      mandatory: fresh.mandatory,
    };
  });

  const kept = existing.filter((i) => !i.catalogId || !detectedIds.has(i.catalogId));
  return [...merged, ...kept];
}

export interface ChecklistSummary {
  total: number;
  ready: number;
  inProgress: number;
  missing: number;
  notApplicable: number;
  /** Items that still need work (missing or in progress). */
  outstanding: number;
  /** Ready items as a percentage of applicable items. */
  percentReady: number;
}

export function getChecklistSummary(items: ChecklistItem[]): ChecklistSummary {
  const count = (status: ChecklistStatus) => items.filter((i) => i.status === status).length;
  const ready = count('ready');
  const inProgress = count('in_progress');
  const missing = count('missing');
  const notApplicable = count('not_applicable');
  const applicable = items.length - notApplicable;
  return {
    total: items.length,
    ready,
    inProgress,
    missing,
    notApplicable,
    outstanding: missing + inProgress,
    percentReady: applicable === 0 ? 0 : Math.round((ready / applicable) * 100),
  };
}

/* ---------------- Referenced documents (missing-from-package detection) ---------------- */

const REFERENCE_PATTERN =
  /\b(Appendix|Appendices|Annex(?:ure)?|Schedule|Addendum|Attachment|Exhibit)\s+(?:No\.?\s*)?([A-Z]{1,2}\d{0,2}|\d{1,3}(?:\.\d+)?|[IVX]{1,5})\b/g;

function normalizeKind(kind: string): string {
  const k = kind.toLowerCase();
  if (k.startsWith('appendi')) return 'appendix';
  if (k.startsWith('annex')) return 'annex';
  return k;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lower-cases a file name and turns separators into spaces: "Appendix_C-Pricing.xlsx" -> "appendix c pricing xlsx". */
function spaced(text: string): string {
  return text
    .toLowerCase()
    .replace(/annexure/g, 'annex')
    .replace(/appendices/g, 'appendix')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(?:no)\s+(?=\d)/g, '')
    .trim();
}

/** Matches "<kind> [no] <label>" with word boundaries, so "Schedule 1" does not match "schedule 10". */
function referenceRegex(kind: string, label: string, anchored: boolean): RegExp {
  const body = `${escapeRegExp(kind)}\\s*${escapeRegExp(label.toLowerCase())}\\b`;
  return new RegExp(anchored ? `^(?:the\\s+)?${body}` : `\\b${body}`, 'i');
}

/** True when an uploaded file name matches a reference label such as "Appendix C". */
export function fileMatchesReference(label: string, fileName: string): boolean {
  const [kind, ...rest] = label.split(' ');
  if (!kind || rest.length === 0) return false;
  return referenceRegex(kind.toLowerCase(), rest.join(' '), false).test(spaced(fileName));
}

/**
 * Finds appendices, schedules, annexes and addenda that the tender refers to,
 * and flags the ones with no matching uploaded file name and no heading of
 * that name in the extracted text.
 *
 * This is a heuristic: a reference like "as per Schedule 3" with no heading of
 * its own is reported as "not found" so a person can confirm.
 */
export function detectReferencedDocuments(
  tenderId: string,
  sections: DocumentSection[],
  sourceFiles: string[]
): ReferencedDocument[] {
  const clauses = sections.flatMap((s) => s.clauses);
  const fileNames = sourceFiles.map(spaced);

  const found = new Map<string, ReferencedDocument>();

  for (const clause of clauses) {
    REFERENCE_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = REFERENCE_PATTERN.exec(clause.paragraphText)) !== null) {
      const kind = normalizeKind(match[1]);
      const labelPart = match[2];
      const display = `${kind[0].toUpperCase()}${kind.slice(1)} ${labelPart}`;
      const key = `${kind} ${labelPart.toLowerCase()}`;
      if (found.has(key)) continue;

      const inFileName = fileNames.some((f) => referenceRegex(kind, labelPart, false).test(f));
      // A clause that starts with the label is that document's own heading, so it is in the package.
      const hasHeading = clauses.some((c) =>
        referenceRegex(kind, labelPart, true).test(spaced(c.paragraphText.slice(0, 60)))
      );

      found.set(key, {
        id: `${tenderId}-ref-${key.replace(/[^a-z0-9]+/g, '-')}`,
        label: display,
        clauseRef: clause.clauseRef,
        pageNumber: clause.pageNumber,
        quote: excerptAround(clause.paragraphText, match.index, match[0].length),
        requirementId: clause.requirementId,
        missingFromPackage: !inFileName && !hasHeading,
        resolved: false,
      });
    }
  }

  return [...found.values()];
}

/** Keeps a person's "resolved" decisions when detection is re-run. */
export function mergeReferencedDocuments(
  existing: ReferencedDocument[],
  detected: ReferencedDocument[]
): ReferencedDocument[] {
  const resolved = new Set(existing.filter((r) => r.resolved).map((r) => r.id));
  return detected.map((d) => ({ ...d, resolved: resolved.has(d.id) }));
}

export interface MissingDocumentsSummary {
  /** Required checklist items still missing or in progress. */
  outstandingDocuments: number;
  /** Referenced documents with no matching file/heading that nobody has confirmed. */
  unresolvedReferences: number;
}

export function getMissingDocumentsSummary(
  checklist: ChecklistItem[] | undefined,
  references: ReferencedDocument[] | undefined
): MissingDocumentsSummary {
  return {
    outstandingDocuments: getChecklistSummary(checklist ?? []).outstanding,
    unresolvedReferences: (references ?? []).filter((r) => r.missingFromPackage && !r.resolved)
      .length,
  };
}
