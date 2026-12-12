import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScopeSummary } from './scopeSummary';
import {
  buildDocumentRegister,
  buildMissingRegister,
  buildMissingRegisterCsv,
  getSubmissionBlockers,
  signOffTender,
} from './tenderRegister';
import { buildChecklist } from './documentChecklist';
import { analyzeRfpText } from './rfpAnalyzer';
import { INITIAL_RISK_RULES } from '../data/seedData';

const tender = analyzeRfpText(
  {
    title: 'Harbour Road Upgrade',
    issuingAuthority: 'City Works Department',
    sector: 'Construction',
    contractValue: '5000000',
    deadlineDate: '2026-12-20',
    sourceFiles: ['tender.pdf', 'Appendix_C_BoQ.xlsx'],
    sourceFileInfo: [
      { name: 'tender.pdf', kind: 'pdf', size: 120000, pages: 12 },
      { name: 'Appendix_C_BoQ.xlsx', kind: 'xlsx', size: 8000, pages: null },
    ],
    rawText: [
      '1.1 The works comprise the upgrade of Harbour Road including 8000 m2 of asphalt paving.',
      '1.2 The site is located in the Eastern Port District, 3 km from the city centre.',
      '1.3 The Contractor shall complete the works within 18 months of the commencement date.',
      '1.4 The contract is a FIDIC Red Book re-measurement contract.',
      '1.5 Tenderers shall submit a Bid Bond of 2% of the tender price with the Form of Tender.',
      '1.6 Pricing is given in Appendix C. Refer also to Schedule 3.',
      '1.7 A construction programme may be attached to the tender.',
    ].join('\n\n'),
  },
  INITIAL_RISK_RULES,
  '2026-11-29'
);

test('scope summary finds works, location, duration, contract form, security and quantities with clause refs', () => {
  const facts = Object.fromEntries(buildScopeSummary(tender).map((f) => [f.key, f]));
  assert.match(facts.works.value ?? '', /upgrade of Harbour Road/);
  assert.ok(!/^1\.1/.test(facts.works.value ?? ""));
  assert.match(facts.location.value ?? '', /Eastern Port District/);
  assert.match(facts.duration.value ?? '', /18 months/);
  assert.match(facts.contract_form.value ?? '', /FIDIC/i);
  assert.match(facts.security.value ?? '', /2%/);
  assert.match(facts.quantities.value ?? '', /8000 m2/);
  assert.ok(facts.works.clauseRef);
});

test('scope summary says nothing rather than guessing when the text is silent', () => {
  const empty = analyzeRfpText(
    {
      title: 'Blank',
      issuingAuthority: 'X',
      sector: 'Construction',
      contractValue: '1000',
      deadlineDate: '2026-12-20',
      sourceFiles: ['a.pdf'],
      rawText: '1.1 Tenderers shall be registered companies.',
    },
    INITIAL_RISK_RULES,
    '2026-11-29'
  );
  assert.ok(buildScopeSummary(empty).every((f) => f.value === null));
});

test('scope summary ignores contents-page lines and tender-submission wording', () => {
  const clause = (id: string, text: string) => ({ id, clauseRef: id, pageNumber: 2, paragraphText: text });
  const noisy = {
    ...tender,
    sections: [
      {
        id: 's',
        code: '',
        title: 'General',
        pageRange: '',
        clauses: [
          clause('toc', '21 | Scope of Works ......................................................'),
          clause('toc2', 'Scope of Works ............ 14'),
          clause('sub', 'Your offer shall be delivered to our offices located at the following address, in 1 envelope.'),
          clause('ack', 'You are requested to submit the Acknowledgement Form within 2 days of the date of the Invitation.'),
          clause('real', 'The scope of works comprises the construction of a monorail depot.'),
        ],
      },
    ],
  };
  const facts = Object.fromEntries(buildScopeSummary(noisy).map((f) => [f.key, f]));
  assert.match(facts.works.value ?? '', /construction of a monorail depot/);
  assert.equal(facts.works.clauseRef, 'real');
  assert.equal(facts.location.value, null);
  assert.equal(facts.duration.value, null);
});

test('mandatory flag follows the wording of the sentence that mentions the document', () => {
  const items = buildChecklist('t', tender.sections);
  const bond = items.find((i) => i.catalogId?.includes('bond') || /bid/i.test(i.name));
  assert.equal(bond?.mandatory, true);
  const programme = items.find((i) => i.catalogId === 'programme');
  assert.equal(programme?.mandatory, false);
  const standardOnly = items.find((i) => i.source === 'standard');
  assert.equal(standardOnly?.mandatory, undefined);
});

test('document register lists files with metadata and the appendices each one covers', () => {
  const register = buildDocumentRegister(tender);
  assert.equal(register.length, 2);
  const boq = register.find((r) => r.name === 'Appendix_C_BoQ.xlsx');
  assert.equal(boq?.kind, 'xlsx');
  assert.deepEqual(boq?.covers, ['Appendix C']);
  assert.equal(register[0].pages, 12);
});

test('register falls back to file names for tenders saved without file info', () => {
  const legacy = { ...tender, sourceFileInfo: undefined };
  const register = buildDocumentRegister(legacy);
  assert.equal(register[0].size, null);
  assert.equal(register[0].kind, 'pdf');
});

test('missing register lists outstanding documents and unconfirmed references, mandatory first', () => {
  const rows = buildMissingRegister(tender);
  assert.ok(rows.some((r) => r.type === 'Referenced in tender' && r.name === 'Schedule 3'));
  assert.ok(!rows.some((r) => r.name === 'Appendix C'));
  const firstNonMandatory = rows.findIndex((r) => !r.mandatory);
  assert.ok(rows.slice(firstNonMandatory).every((r) => !r.mandatory));
  const ready = {
    ...tender,
    checklist: (tender.checklist ?? []).map((i) => ({ ...i, status: 'ready' as const })),
  };
  assert.ok(!buildMissingRegister(ready).some((r) => r.type === 'Required document'));
});

test('missing register CSV has a header and one line per row', () => {
  const rows = buildMissingRegister(tender);
  const csv = buildMissingRegisterCsv(tender, rows, () => 'Unassigned');
  assert.equal(csv.split('\n').length, rows.length + 1);
  assert.ok(csv.startsWith('Tender Ref,Tender Name,Type,Document'));
});

test('sign-off needs a reviewer, and a note while items are open', () => {
  assert.ok(getSubmissionBlockers(tender).length > 0);
  const noReviewer = signOffTender(tender, { reviewerId: '', note: 'x' });
  assert.equal(noReviewer.ok, false);
  const noNote = signOffTender(tender, { reviewerId: 'tm-1', note: '  ' });
  assert.equal(noNote.ok, false);
  const ok = signOffTender(tender, { reviewerId: 'tm-1', note: 'Client agreed to late BoQ' }, '2026-12-01');
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.signOff.signedAt, '2026-12-01');
    assert.ok(ok.signOff.openItems > 0);
  }
  const clean = {
    ...tender,
    checklist: (tender.checklist ?? []).map((i) => ({ ...i, status: 'ready' as const })),
    referencedDocuments: (tender.referencedDocuments ?? []).map((r) => ({ ...r, resolved: true })),
    requirements: tender.requirements.map((r) => ({ ...r, status: 'compliant' as const })),
  };
  assert.equal(getSubmissionBlockers(clean).length, 0);
  assert.ok(signOffTender(clean, { reviewerId: 'tm-1', note: '' }).ok);
});
