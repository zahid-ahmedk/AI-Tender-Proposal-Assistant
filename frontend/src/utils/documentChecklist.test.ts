import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChecklist,
  detectReferencedDocuments,
  getChecklistSummary,
  getMissingDocumentsSummary,
  mergeChecklist,
  mergeReferencedDocuments,
} from './documentChecklist';
import { analyzeRfpText } from './rfpAnalyzer';
import { INITIAL_RISK_RULES } from '../data/seedData';
import type { SourceBlock, TenderRecord } from '../types/tender';

function makeTender(blocks: SourceBlock[], sourceFiles: string[]): TenderRecord {
  return analyzeRfpText(
    {
      title: 'Harbour Road Upgrade',
      issuingAuthority: 'City Works Department',
      sector: 'Construction',
      contractValue: '5000000',
      deadlineDate: '2026-12-20',
      sourceFiles,
      rawText: blocks.map((b) => b.text).join('\n\n'),
      blocks,
    },
    INITIAL_RISK_RULES,
    '2026-11-29'
  );
}

const BLOCKS: SourceBlock[] = [
  { text: 'Section 1.1 Tenderers shall submit a Bid Bond of 2% of the tender price with the Form of Tender.', page: 3 },
  { text: 'Section 2.1 The Contractor shall attend the mandatory site visit on 10 December 2026.', page: 4 },
  { text: 'Section 3.1 Pricing shall be submitted on the Bill of Quantities in Appendix C.', page: 5 },
  { text: 'Section 3.2 Refer to Schedule 3 and Addendum No. 2 for revised quantities.', page: 6 },
  { text: 'Appendix C – Bill of Quantities template follows below.', page: 20 },
];

test('buildChecklist includes standard items and detects extra items with evidence', () => {
  const tender = makeTender(BLOCKS, ['tender.pdf']);
  const items = tender.checklist ?? [];
  const byCatalog = new Map(items.map((i) => [i.catalogId, i]));

  // Standard items are always present, even with no mention in the text.
  assert.ok(byCatalog.has('method-statement'));
  assert.equal(byCatalog.get('method-statement')?.source, 'standard');
  assert.equal(byCatalog.get('method-statement')?.evidence, undefined);

  // Mentioned items are detected and point at the clause + real page.
  const bond = byCatalog.get('bid-security');
  assert.equal(bond?.source, 'detected');
  assert.equal(bond?.evidence?.pageNumber, 3);
  assert.match(bond?.evidence?.quote ?? '', /Bid Bond/);
  assert.ok(bond?.evidence?.requirementId);
  assert.equal(byCatalog.get('site-visit-certificate')?.source, 'detected');
  assert.equal(byCatalog.get('priced-boq')?.source, 'detected');

  // Items nobody mentions and that are not standard stay out.
  assert.equal(byCatalog.has('joint-venture'), false);
  assert.ok(items.every((i) => i.status === 'missing'));
});

test('detectReferencedDocuments flags references with no matching file or heading', () => {
  const tender = makeTender(BLOCKS, ['tender.pdf']);
  const refs = tender.referencedDocuments ?? [];
  const byLabel = new Map(refs.map((r) => [r.label, r]));

  // "Appendix C" has its own heading clause in the text -> present.
  assert.equal(byLabel.get('Appendix C')?.missingFromPackage, false);
  // Schedule 3 and Addendum 2 have no file and no heading -> flagged.
  assert.equal(byLabel.get('Schedule 3')?.missingFromPackage, true);
  assert.equal(byLabel.get('Addendum 2')?.missingFromPackage, true);
  assert.equal(byLabel.get('Addendum 2')?.pageNumber, 6);
  assert.ok(refs.every((r) => r.resolved === false));
});

test('references are matched against uploaded file names with word boundaries', () => {
  const withFiles = makeTender(BLOCKS, ['tender.pdf', 'Schedule_3_Rates.xlsx', 'Addendum2.pdf']);
  const labels = new Map((withFiles.referencedDocuments ?? []).map((r) => [r.label, r.missingFromPackage]));
  assert.equal(labels.get('Schedule 3'), false);
  assert.equal(labels.get('Addendum 2'), false);

  // "Schedule 3" must not be satisfied by a file called schedule_30.
  const lookalike = makeTender(BLOCKS, ['tender.pdf', 'schedule_30.xlsx']);
  const lookalikeLabels = new Map(
    (lookalike.referencedDocuments ?? []).map((r) => [r.label, r.missingFromPackage])
  );
  assert.equal(lookalikeLabels.get('Schedule 3'), true);
});

test('detectReferencedDocuments ignores ordinary words that follow "schedule"', () => {
  const tender = makeTender(
    [{ text: 'The Contractor shall schedule a meeting and update the schedule weekly.', page: 1 }],
    ['a.pdf']
  );
  assert.deepEqual(tender.referencedDocuments, []);
});

test('mergeChecklist keeps statuses, notes and manual items when detection is re-run', () => {
  const tender = makeTender(BLOCKS, ['tender.pdf']);
  const edited = (tender.checklist ?? []).map((i) =>
    i.catalogId === 'priced-boq' ? { ...i, status: 'ready' as const, note: 'Final v3' } : i
  );
  const withManual = [
    ...edited,
    {
      id: 'manual-1',
      name: 'Notarised affidavit',
      group: 'Forms & Declarations' as const,
      source: 'manual' as const,
      status: 'in_progress' as const,
      ownerId: 'tm-owner',
      note: '',
    },
  ];

  const merged = mergeChecklist(withManual, buildChecklist(tender.id, tender.sections));
  const boq = merged.find((i) => i.catalogId === 'priced-boq');
  assert.equal(boq?.status, 'ready');
  assert.equal(boq?.note, 'Final v3');
  assert.ok(merged.some((i) => i.id === 'manual-1'));
  assert.equal(new Set(merged.map((i) => i.id)).size, merged.length);
});

test('mergeReferencedDocuments keeps resolved decisions', () => {
  const tender = makeTender(BLOCKS, ['tender.pdf']);
  const refs = (tender.referencedDocuments ?? []).map((r) =>
    r.label === 'Schedule 3' ? { ...r, resolved: true } : r
  );
  const merged = mergeReferencedDocuments(
    refs,
    detectReferencedDocuments(tender.id, tender.sections, ['tender.pdf'])
  );
  assert.equal(merged.find((r) => r.label === 'Schedule 3')?.resolved, true);
  assert.equal(merged.find((r) => r.label === 'Addendum 2')?.resolved, false);
});

test('checklist summary and missing-documents summary count outstanding work', () => {
  const tender = makeTender(BLOCKS, ['tender.pdf']);
  const items = (tender.checklist ?? []).map((i, idx) => ({
    ...i,
    status: idx === 0 ? ('ready' as const) : idx === 1 ? ('not_applicable' as const) : idx === 2 ? ('in_progress' as const) : ('missing' as const),
  }));
  const summary = getChecklistSummary(items);
  assert.equal(summary.total, items.length);
  assert.equal(summary.ready, 1);
  assert.equal(summary.notApplicable, 1);
  assert.equal(summary.inProgress, 1);
  assert.equal(summary.outstanding, items.length - 2);
  assert.equal(summary.percentReady, Math.round((1 / (items.length - 1)) * 100));
  assert.equal(getChecklistSummary([]).percentReady, 0);

  const missing = getMissingDocumentsSummary(items, tender.referencedDocuments);
  assert.equal(missing.outstandingDocuments, summary.outstanding);
  assert.equal(missing.unresolvedReferences, 2);
  assert.deepEqual(getMissingDocumentsSummary(undefined, undefined), {
    outstandingDocuments: 0,
    unresolvedReferences: 0,
  });
});

test('buildChecklist recognises Saudi registration, Zakat and GOSI wording', () => {
  const tender = makeTender(
    [
      { text: 'Bidders must submit a valid Commercial Registration (CR) certificate and Saudization certificate.', page: 2 },
      { text: 'A valid Zakat certificate and a GOSI certificate shall be attached to the technical envelope.', page: 3 },
    ],
    ['rfp.pdf']
  );
  const detected = (tender.checklist ?? []).filter((i) => i.source === 'detected');
  const names = detected.map((i) => i.name);
  assert.ok(names.includes('Company Registration & Contractor Licences'));
  assert.ok(names.includes('Tax Clearance / Compliance Certificates'));
});
