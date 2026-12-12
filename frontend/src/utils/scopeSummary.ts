import type { DocumentClause, TenderRecord } from '../types/tender';

export type ScopeFactKey =
  | 'works'
  | 'location'
  | 'duration'
  | 'contract_form'
  | 'security'
  | 'quantities';

export interface ScopeFact {
  key: ScopeFactKey;
  label: string;
  /** null when the tender text does not say. Never filled with a guess. */
  value: string | null;
  clauseRef?: string;
  pageNumber?: number | null;
  requirementId?: string;
}

interface Hit {
  sentence: string;
  clause: DocumentClause;
  match: RegExpExecArray;
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.;!?])\s+(?=[A-Z0-9(])/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function shorten(text: string, max = 240): string {
  const t = text
    .replace(/\s+/g, ' ')
    .trim()
    // Drop a leading clause number such as "Section 1.1" or "3.2.1".
    .replace(/^(?:(?:section|clause|article)\s+)?\d+(?:\.\d+)*[.)]?\s+(?=[A-Z])/i, '')
    .replace(/[;:,]+$/, '');
  return t.length > max ? `${t.slice(0, max - 3).trimEnd()}...` : t;
}

function allClauses(tender: TenderRecord): DocumentClause[] {
  return tender.sections.flatMap((s) => s.clauses);
}

/** A table-of-contents entry: dotted leaders ("Scope of Works .....") or "21 | Scope of Works". */
const CONTENTS_LINE = /\.{4,}|\u2026{2,}|(?:\s\.){4,}|^\d+\s*\|\s/;

/**
 * How to submit the tender (envelopes, the invitation letter, the acknowledgement form). It often contains words like
 * "located at" or "within 2 days", but it says nothing about the works themselves.
 */
const SUBMISSION_WORDING =
  /\b(submit(?:ted)?|submission|envelopes?|acknowledg(?:e|ement)|invitation|letter of inv\w*|tenderers?|bidders?|deliver(?:ed)? to)\b/i;

function findHits(tender: TenderRecord, pattern: RegExp, limit = 1, exclude?: RegExp): Hit[] {
  const hits: Hit[] = [];
  for (const clause of allClauses(tender)) {
    for (const sentence of splitSentences(clause.paragraphText)) {
      if (CONTENTS_LINE.test(sentence)) continue;
      if (exclude?.test(sentence)) continue;
      const match = new RegExp(pattern.source, pattern.flags.replace('g', '')).exec(sentence);
      if (match) {
        hits.push({ sentence, clause, match });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}

function fact(key: ScopeFactKey, label: string, hit: Hit | undefined, value?: string): ScopeFact {
  if (!hit) return { key, label, value: null };
  return {
    key,
    label,
    value: value ?? shorten(hit.sentence),
    clauseRef: hit.clause.clauseRef,
    pageNumber: hit.clause.pageNumber,
    requirementId: hit.clause.requirementId,
  };
}

const CONTRACT_FORMS =
  /\b(FIDIC(?:\s+(?:Red|Yellow|Silver)\s+Book)?|NEC\s?[34]?|JCT|lump[- ]sum|re-?measure(?:ment|d)?|unit[- ]rate|design[- ]and[- ]build|design[- ]build|EPC|turnkey|cost[- ]plus|BOQ[- ]based)\b/gi;

const QUANTITY =
  /\b\d[\d,]*(?:\.\d+)?\s?(?:m3|m³|m2|m²|km|tonnes?|tons|ha|hectares?|no\.|nr|units?|lm|linear metres?)\b/i;

/**
 * Pulls the scope of a tender out of its own text: what the works are, where,
 * for how long, under which contract form, and the headline quantities. Each
 * line points to the clause it came from; a line with no match says
 * "not stated" instead of guessing.
 */
export function buildScopeSummary(tender: TenderRecord): ScopeFact[] {
  const works = findHits(
    tender,
    /\b(scope of (?:the )?works?|the works (?:comprise|include|consist)|works (?:include|comprise|consist)|construction of|rehabilitation of|upgrad(?:e|ing) of|reconstruction of|extension of|design and construction of|refurbishment of)\b/i,
    1,
    SUBMISSION_WORDING
  )[0];

  const location = findHits(
    tender,
    /\b(site (?:is )?located|located (?:at|in|on)|situated (?:at|in|on)|site location|location of (?:the )?(?:site|works))\b/i,
    1,
    SUBMISSION_WORDING
  )[0];

  const duration = findHits(
    tender,
    /\b(?:time for completion|completion (?:period|date)|contract (?:period|duration)|duration of (?:the )?(?:contract|works)|complete (?:the )?works within|within\s+\d+\s*(?:calendar\s+)?(?:days|weeks|months|years))\b[^.;]*?|\b\d+\s*(?:calendar\s+)?(?:days|weeks|months|years)\b[^.;]*\b(?:completion|complete|duration)\b/i,
    1,
    SUBMISSION_WORDING
  )[0];

  const formHits = findHits(tender, CONTRACT_FORMS, 6);
  const forms = [
    ...new Set(
      formHits.flatMap((h) =>
        (h.sentence.match(CONTRACT_FORMS) ?? []).map((m) => m.replace(/\s+/g, ' ').trim())
      )
    ),
  ];

  const security = findHits(
    tender,
    /\b(bid|tender|performance|retention)\s+(?:bond|security|guarantee)\b[^.;]*\d+(?:\.\d+)?\s?%/i
  )[0];

  const quantityHits = findHits(tender, QUANTITY, 4);

  return [
    fact('works', 'Works', works),
    fact('location', 'Location', location),
    fact('duration', 'Duration', duration),
    {
      ...fact('contract_form', 'Contract form', formHits[0], forms.length ? forms.join(', ') : undefined),
    },
    fact('security', 'Bid and performance security', security),
    {
      ...fact(
        'quantities',
        'Key quantities',
        quantityHits[0],
        quantityHits.length
          ? quantityHits.map((h) => shorten(h.sentence, 90)).join('\n')
          : undefined
      ),
    },
  ];
}
