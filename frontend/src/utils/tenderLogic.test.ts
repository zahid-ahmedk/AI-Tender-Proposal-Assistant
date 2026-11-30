import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRfpText,
  classifyClauseCategory,
  evaluateClauseRisk,
  extractClauseRef,
  rescanRequirement,
  validateLibraryEntry,
  validateUploadForm,
} from './rfpAnalyzer';
import {
  buildComplianceMatrixCsv,
  calculatePortfolioMetrics,
  formatCurrencyCompact,
  formatDeadlineLabel,
  getDaysRemaining,
  getTenderStats,
} from './tenderMetrics';
import {
  getTenderFileKind,
  MAX_FILE_SIZE_BYTES,
  pdfItemsToParagraphs,
  sheetsToBlocks,
  validateTenderFile,
} from './documentParser';
import { INITIAL_RISK_RULES } from '../data/seedData';
import { removeTenderById } from './tenderActions';
import type { ComplianceStatus, RequirementItem, TenderRecord } from '../types/tender';

test('validateUploadForm rejects empty fields with clear field-level messages', () => {
  const result = validateUploadForm({
    title: '',
    issuingAuthority: '',
    sector: '',
    contractValue: '',
    deadlineDate: '',
    sourceFiles: [],
    rawText: '',
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.title);
  assert.ok(result.errors.issuingAuthority);
  assert.ok(result.errors.contractValue);
  assert.ok(result.errors.deadlineDate);
  assert.ok(result.errors.documents);
});

test('validateUploadForm accepts valid RFP upload payload', () => {
  const result = validateUploadForm({
    title: 'City Water Telemetry Cloud',
    issuingAuthority: 'City Public Utilities',
    sector: 'Municipal',
    contractValue: '1250000',
    deadlineDate: '2026-12-15',
    sourceFiles: ['tender-package.pdf'],
    rawText:
      'Section 1.1 The vendor shall provide 99.95% uptime and SOC 2 Type II compliance across all production workloads.',
  });
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, {});
});

test('validateLibraryEntry enforces non-empty title, category, and body', () => {
  const invalid = validateLibraryEntry({ title: 'ab', category: 'Other', body: 'short' });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.category);
  assert.ok(invalid.errors.body);

  const valid = validateLibraryEntry({
    title: 'AES-256 Encryption Standard',
    category: 'Security',
    body: 'All customer records are encrypted at rest using AES-256-GCM and in transit with TLS 1.3.',
  });
  assert.equal(valid.valid, true);
});

test('classifyClauseCategory classifies Security, Legal, Commercial, and Technical clauses accurately', () => {
  assert.equal(
    classifyClauseCategory('Vendor shall maintain SOC 2 Type II, ISO 27001, and AES-256 encryption.'),
    'Security'
  );
  assert.equal(
    classifyClauseCategory('Supplier accepts unlimited liability and indemnification for breach.'),
    'Legal'
  );
  assert.equal(
    classifyClauseCategory('Fixed-price invoicing on Net 60 payment terms with SLA credit caps.'),
    'Commercial'
  );
  assert.equal(
    classifyClauseCategory('REST API must sustain 99.95% uptime and automated Kubernetes failover.'),
    'Technical'
  );
});

test('evaluateClauseRisk respects enabled and disabled risk rules', () => {
  const clause = 'Contractor shall accept unlimited liability for all consequential damages.';
  const withRules = evaluateClauseRisk(clause, INITIAL_RISK_RULES);
  assert.equal(withRules.severity, 'High');
  assert.equal(withRules.status, 'high_risk');

  const disabledRules = INITIAL_RISK_RULES.map((r) => ({ ...r, enabled: false }));
  const withoutRules = evaluateClauseRisk(
    'Invoices will be paid on Net 90 terms.',
    disabledRules
  );
  assert.equal(withoutRules.severity, 'Low');
  // No rule match is NOT proof of compliance: it must wait for human review.
  assert.equal(withoutRules.status, 'pending');
});

test('analyzeRfpText parses multi-paragraph RFP into structured sections and requirements', () => {
  const tender = analyzeRfpText(
    {
      title: 'Federal Aviation Analytics Portal',
      issuingAuthority: 'FAA Procurement',
      sector: 'Aviation',
      contractValue: '3100000',
      deadlineDate: '2026-12-20',
      sourceFiles: ['faa-rfp.docx'],
      rawText:
        'Section 1.1 The cloud platform must guarantee 99.95% uptime and automated failover.\n\nSection 2.1 Supplier shall accept unlimited liability and source code escrow obligations.',
    },
    INITIAL_RISK_RULES,
    '2026-11-25'
  );

  assert.equal(tender.title, 'Federal Aviation Analytics Portal');
  assert.equal(tender.contractValue, 3100000);
  assert.equal(tender.requirements.length, 2);
  assert.ok(tender.sections.length >= 2);
  assert.equal(
    tender.requirements[0].title.startsWith('The cloud platform'),
    true
  );
  assert.equal(
    tender.requirements.some((r) => r.status === 'high_risk'),
    true
  );
});

const TRACE_INPUT = {
  title: 'Traceability Check Tender',
  issuingAuthority: 'Test Authority',
  sector: 'Construction',
  contractValue: '100000',
  deadlineDate: '2026-12-20',
  sourceFiles: ['rfp.pdf'],
  rawText: 'Clause one text here.\n\nClause two text here.',
};

test('analyzeRfpText uses real source pages and never fabricates page numbers', () => {
  const withPages = analyzeRfpText(
    {
      ...TRACE_INPUT,
      blocks: [
        { text: 'The contractor must provide ISO 9001 certification.', page: 7 },
        { text: 'Delivery must be completed within 12 months.', page: 12 },
      ],
      pageCount: 30,
    },
    INITIAL_RISK_RULES,
    '2026-11-25'
  );
  assert.deepEqual(
    withPages.requirements.map((r) => r.pageNumber),
    [7, 12]
  );
  assert.equal(withPages.pageCount, 30);

  const noPages = analyzeRfpText(TRACE_INPUT, INITIAL_RISK_RULES, '2026-11-25');
  assert.ok(noPages.requirements.every((r) => r.pageNumber === null));
  assert.equal(noPages.pageCount, null);
});

test('analyzeRfpText does not invent confidence, win probability or approvals', () => {
  const tender = analyzeRfpText(
    {
      ...TRACE_INPUT,
      rawText: 'The supplier shall provide standard monthly status reports.',
    },
    INITIAL_RISK_RULES,
    '2026-11-25'
  );
  const req = tender.requirements[0];
  assert.equal(req.confidence, null);
  assert.equal(req.status, 'pending');
  assert.equal(req.responseApproved, false);
  assert.equal(req.draftResponse, '');
  assert.equal(tender.winProbability, null);
});

// Self-contained fixtures: the app ships with no seed tenders.
function makeReq(
  tenderId: string,
  n: number,
  status: ComplianceStatus
): RequirementItem {
  return {
    id: `${tenderId}-req-${n}`,
    tenderId,
    clauseRef: `REQ-1.${n}`,
    sectionId: `${tenderId}-sec-technical`,
    pageNumber: n,
    title: `Requirement ${n}`,
    summary: `Summary ${n}`,
    category: 'Technical',
    status,
    riskSeverity: status === 'high_risk' ? 'High' : 'Low',
    riskNote: '',
    confidence: null,
    ownerId: 'tm-owner',
    draftResponse: '',
    responseApproved: false,
    sourceQuote: `Quote ${n}`,
  };
}

function makeTender(
  id: string,
  deadlineDate: string,
  contractValue: number,
  statuses: ComplianceStatus[]
): TenderRecord {
  return {
    id,
    refNumber: `RFP-${id}`,
    title: `Tender ${id}`,
    issuingAuthority: 'Test Authority',
    sector: 'Construction',
    contractValue,
    currency: 'USD',
    deadlineDate,
    pageCount: null,
    uploadedAt: '2026-11-01',
    leadOwnerId: 'tm-owner',
    winProbability: 50,
    executiveSummary: '',
    sections: [],
    requirements: statuses.map((st, i) => makeReq(id, i + 1, st)),
  };
}

const FIXTURE_TENDERS: TenderRecord[] = [
  makeTender('a', '2026-11-29', 5_000_000, [
    'compliant', 'compliant', 'compliant', 'pending', 'pending', 'high_risk', 'high_risk',
  ]),
  makeTender('b', '2026-12-01', 4_100_000, ['compliant', 'high_risk']),
  makeTender('c', '2026-12-30', 5_000_000, ['compliant']),
];

test('getTenderStats and calculatePortfolioMetrics compute exact compliance and deadlines', () => {
  const stats = getTenderStats(FIXTURE_TENDERS[0]);
  assert.equal(stats.totalRequirements, 7);
  assert.equal(stats.compliantCount, 3);
  assert.equal(stats.pendingCount, 2);
  assert.equal(stats.highRiskCount, 2);
  assert.equal(stats.stage, 'High Risk');
  // (3 * 1.0 + 2 * 0.45) / 7 = 3.9 / 7 = 55.7% -> 56%
  // Only the 3 confirmed-compliant clauses earn credit: 3 of 7 = 43%.
  assert.equal(stats.complianceScore, 43);

  const portfolio = calculatePortfolioMetrics(FIXTURE_TENDERS, '2026-11-25');
  assert.equal(portfolio.activeTendersCount, 3);
  assert.equal(portfolio.deadlinesWithin7Days, 2); // Nov 29 & Dec 1
  assert.equal(portfolio.totalHighRiskFlags, 3); // 2 in tender A + 1 in tender B
  assert.equal(formatCurrencyCompact(portfolio.totalPipelineValue), '$14.10M');
  assert.equal(getDaysRemaining('2026-11-29', '2026-11-25'), 4);
  assert.equal(formatDeadlineLabel('2026-11-29', '2026-11-25'), '4 days left');
});

test('buildComplianceMatrixCsv properly escapes commas and quotes', () => {
  const csv = buildComplianceMatrixCsv([
    {
      refNumber: 'RFP-2026-8841',
      tenderTitle: 'NHS Digital, Cloud Platform',
      ownerName: 'Elena Rostova',
      requirement: {
        ...makeReq('a', 1, 'compliant'),
        draftResponse: 'Confirmed "compliant", zero exceptions.',
      },
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('Tender Ref,Tender Name,Clause Ref'));
  assert.ok(lines[1].includes('"NHS Digital, Cloud Platform"'));
  assert.ok(lines[1].includes('"Confirmed ""compliant"", zero exceptions."'));
});

test('validateUploadForm flags files that yielded no usable text', () => {
  const result = validateUploadForm({
    title: 'City Water Telemetry Cloud',
    issuingAuthority: 'City Public Utilities',
    sector: 'Municipal',
    contractValue: '1250000',
    deadlineDate: '2026-12-15',
    sourceFiles: ['scan.pdf'],
    rawText: '   ',
  });
  assert.equal(result.valid, false);
  assert.match(result.errors.documents ?? '', /extracted/i);
});

test('validateTenderFile accepts PDF/DOCX/XLSX and rejects everything else', () => {
  assert.equal(validateTenderFile({ name: 'Tender.PDF', size: 1000 }), null);
  assert.equal(validateTenderFile({ name: 'terms.docx', size: 1000 }), null);
  assert.equal(validateTenderFile({ name: 'pricing.xlsx', size: 1000 }), null);
  assert.match(validateTenderFile({ name: 'notes.txt', size: 10 }) ?? '', /unsupported/i);
  assert.match(validateTenderFile({ name: 'old.doc', size: 10 }) ?? '', /legacy/i);
  assert.match(validateTenderFile({ name: 'old.xls', size: 10 }) ?? '', /legacy/i);
  assert.match(validateTenderFile({ name: 'empty.pdf', size: 0 }) ?? '', /empty/i);
  assert.match(
    validateTenderFile({ name: 'huge.pdf', size: MAX_FILE_SIZE_BYTES + 1 }) ?? '',
    /limit/i
  );
  assert.equal(getTenderFileKind('a.b.xlsx'), 'xlsx');
});

test('pdfItemsToParagraphs rebuilds lines, joins wrapped text and splits on clause starts and gaps', () => {
  const item = (str: string, x: number, y: number) => ({ str, transform: [1, 0, 0, 1, x, y] });
  const paragraphs = pdfItemsToParagraphs([
    // Given out of order on purpose.
    item('99.95% uptime.', 120, 700),
    item('Section 1.1 The platform must guarantee', 50, 712),
    item('Section', 50, 688), // one line split across two fragments
    item('2.1 Supplier shall accept unlimited liability.', 90, 688),
    item('Payment terms are net 30.', 50, 640), // large gap -> new paragraph
  ]);
  assert.equal(paragraphs.length, 3);
  assert.match(paragraphs[0], /^Section 1\.1 The platform must guarantee/);
  assert.ok(paragraphs[1].startsWith('Section 2.1'));
  assert.equal(paragraphs[2], 'Payment terms are net 30.');
});

test('sheetsToBlocks emits one block per non-empty row across all sheets', () => {
  const blocks = sheetsToBlocks([
    { sheet: 'Requirements', data: [['ID', 'Requirement'], ['R1', 'SOC 2 Type II required'], [null, null]] },
    { sheet: 'Pricing', data: [['Fixed price', 125000, new Date('2026-12-01T00:00:00Z')]] },
  ]);
  // The 'ID | Requirement' header row is not a requirement and is dropped.
  assert.deepEqual(blocks, [
    'R1 | SOC 2 Type II required',
    'Fixed price | 125000 | 2026-12-01',
  ]);
});

test('sheetsToBlocks keeps header-less sheets and single-row sheets intact', () => {
  const blocks = sheetsToBlocks([
    {
      sheet: 'Q',
      data: [
        ['Q1', 'Provide ISO 45001 safety certification', 'Yes'],
        ['Q2', 'Provide three similar project references', 'Yes'],
      ],
    },
    { sheet: 'Single', data: [['Ref', 'Requirement']] },
  ]);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0], 'Q1 | Provide ISO 45001 safety certification | Yes');
  assert.equal(blocks[2], 'Ref | Requirement');
});

test('extractClauseRef keeps the document clause number and ignores plain quantities', () => {
  assert.equal(extractClauseRef('Section 2.1 The supplier shall accept liability.'), 'Section 2.1');
  assert.equal(extractClauseRef('clause 4 Payment terms apply.'), 'Clause 4');
  assert.equal(extractClauseRef('4.2.1 Bidders must register.'), '4.2.1');
  assert.equal(extractClauseRef('10 days notice is required.'), null);
  assert.equal(extractClauseRef('The contractor must comply.'), null);
});

test('analyzeRfpText preserves real clause numbers and falls back for duplicates', () => {
  const tender = analyzeRfpText(
    {
      ...TRACE_INPUT,
      blocks: [
        { text: 'Section 1.1 The contractor must hold ISO 9001 certification.', page: 3 },
        { text: 'Section 1.1 The bidder must submit a registration certificate.', page: 9 },
        { text: 'The supplier shall provide weekly reports.', page: 9 },
      ],
    },
    INITIAL_RISK_RULES,
    '2026-11-25'
  );
  const refs = tender.requirements.map((r) => r.clauseRef);
  assert.equal(refs[0], 'Section 1.1');
  assert.ok(refs[1].startsWith('REQ-'), 'duplicate real ref falls back to a generated one');
  assert.ok(refs[2].startsWith('REQ-'));
  assert.equal(new Set(refs).size, 3);
});

test('rescanRequirement never overwrites a status a person set', () => {
  const base = makeReq('t', 1, 'pending');
  const rules = INITIAL_RISK_RULES;
  const risky = { ...base, sourceQuote: 'Contractor accepts unlimited liability.', summary: '' };

  const rescanned = rescanRequirement(risky, rules);
  assert.equal(rescanned.status, 'high_risk');

  const humanSet = { ...risky, status: 'compliant' as ComplianceStatus, statusSetByHuman: true };
  assert.equal(rescanRequirement(humanSet, rules).status, 'compliant');

  const humanCleared = { ...risky, status: 'pending' as ComplianceStatus, statusSetByHuman: true };
  assert.equal(rescanRequirement(humanCleared, rules).status, 'pending');
});

test('starter risk rules are construction-specific and fire on typical construction clauses', () => {
  const text = INITIAL_RISK_RULES.map((r) => `${r.name} ${r.keywords.join(' ')} ${r.guidance}`).join(' ');
  assert.doesNotMatch(text, /soc\s*2|hipaa|fedramp|saas|source code/i);

  const cases: [string, string, string][] = [
    ['Contractor shall pay liquidated damages of 0.5% per day of delay.', 'High', 'rule-delay-damages'],
    ['The Contractor bears the risk of all unforeseen ground conditions.', 'High', 'rule-ground-conditions'],
    ['The works shall be fit for purpose and the Contractor assumes design responsibility.', 'High', 'rule-design-responsibility'],
    ['A performance bond of 10% of the contract sum is required before mobilisation.', 'Medium', 'rule-bonds'],
    ['Ten percent retention shall be held until final acceptance.', 'Medium', 'rule-payment-retention'],
  ];
  for (const [clause, severity, ruleId] of cases) {
    const result = evaluateClauseRisk(clause, INITIAL_RISK_RULES);
    const rule = INITIAL_RISK_RULES.find((r) => r.id === ruleId)!;
    assert.equal(result.severity, severity, clause);
    assert.ok(result.riskNote.includes(rule.name), `${clause} -> expected "${rule.name}", got: ${result.riskNote}`);
  }
});

test('starter risk rules have unique ids and only use severities the analyzer acts on', () => {
  const ids = INITIAL_RISK_RULES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(INITIAL_RISK_RULES.every((r) => r.severity === 'High' || r.severity === 'Medium'));
  assert.ok(INITIAL_RISK_RULES.every((r) => r.keywords.length > 0 && r.enabled));
});

test('an unassessed upload scores 0%, not partial credit for pending clauses', () => {
  const tender = makeTender('fresh', '2026-12-30', 100_000, ['pending', 'pending', 'pending', 'pending']);
  assert.equal(getTenderStats(tender).complianceScore, 0);
});

test('analyzeRfpText ignores stray fragments but keeps short real clauses', () => {
  const tender = analyzeRfpText(
    {
      ...TRACE_INPUT,
      blocks: [
        { text: 'St', page: 1 },
        { text: '12', page: 1 },
        { text: 'Net 90 days payment', page: 2 },
        { text: 'The contractor must provide a performance bond.', page: 2 },
      ],
    },
    INITIAL_RISK_RULES,
    '2026-11-25'
  );
  assert.equal(tender.requirements.length, 2);
});

test('removeTenderById removes only the chosen tender and keeps the selection valid', () => {
  const a = makeTender('a', '2026-12-01', 1, ['pending']);
  const b = makeTender('b', '2026-12-02', 1, ['pending']);
  const c = makeTender('c', '2026-12-03', 1, ['pending']);

  const keepSelection = removeTenderById([a, b, c], 'b', 'a');
  assert.deepEqual(keepSelection.tenders.map((t) => t.id), ['a', 'c']);
  assert.equal(keepSelection.activeTenderId, 'a');

  const moveSelection = removeTenderById([a, b, c], 'a', 'a');
  assert.deepEqual(moveSelection.tenders.map((t) => t.id), ['b', 'c']);
  assert.equal(moveSelection.activeTenderId, 'b');

  const removeLast = removeTenderById([a], 'a', 'a');
  assert.deepEqual(removeLast.tenders, []);
  assert.equal(removeLast.activeTenderId, '');

  const unknownId = removeTenderById([a, b], 'zzz', 'a');
  assert.equal(unknownId.tenders.length, 2);
});
