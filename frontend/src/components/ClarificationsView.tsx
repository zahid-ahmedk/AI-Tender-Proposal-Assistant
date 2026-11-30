import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Lightbulb,
  MessageSquarePlus,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  Clarification,
  ClarificationCategory,
  ClarificationStatus,
  RiskSeverity,
  TeamMember,
  TenderRecord,
} from '../types/tender';
import {
  buildClarificationSuggestions,
  buildClarificationsCsv,
  CLARIFICATION_CATEGORIES,
  CLARIFICATION_STATUSES,
  createClarification,
  getClarificationSummary,
  setClarificationStatus,
} from '../utils/clarifications';
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  NoTenderState,
  TenderContextBar,
} from './TenderContextBar';

interface ClarificationsViewProps {
  tenders: TenderRecord[];
  activeTender: TenderRecord | undefined;
  teamMembers: TeamMember[];
  onSelectTender: (tenderId: string) => void;
  onUpdateTender: (tenderId: string, patch: Partial<TenderRecord>) => void;
  onInspectClause: (tenderId: string, requirementId?: string) => void;
  onOpenUploadModal: () => void;
  onExportCsv: (csv: string, filename: string) => void;
}

const STATUS_CLASSES: Record<ClarificationStatus, string> = {
  draft: 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]',
  submitted: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
  answered: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
  closed: 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]',
};

const PRIORITY_CLASSES: Record<RiskSeverity, string> = {
  High: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]',
  Medium: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  Low: 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]',
};

const FIELD =
  'w-full bg-white border border-[#E2E8F0] rounded-[6px] px-2.5 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#2563EB]';
const SELECT =
  'h-8 pl-2 pr-7 bg-white border border-[#E2E8F0] rounded-[6px] text-[12.5px] text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]';

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-[8px] px-4 py-3">
      <p className="text-[12px] text-[#64748B]">{label}</p>
      <p className={`text-[24px] font-semibold tabular-nums leading-tight mt-0.5 ${tone}`}>{value}</p>
    </div>
  );
}

/** Text area that saves when focus leaves it, so typing does not rewrite the stored tender on each key. */
function CommitTextarea({
  value,
  onCommit,
  label,
  placeholder,
  rows = 2,
}: {
  value: string;
  onCommit: (next: string) => void;
  label: string;
  placeholder?: string;
  rows?: number;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      aria-label={label}
      value={draft}
      rows={rows}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      className={`${FIELD} resize-y`}
    />
  );
}

export function ClarificationsView({
  tenders,
  activeTender,
  teamMembers,
  onSelectTender,
  onUpdateTender,
  onInspectClause,
  onOpenUploadModal,
  onExportCsv,
}: ClarificationsViewProps) {
  const [filter, setFilter] = useState<'all' | ClarificationStatus>('all');
  const [showForm, setShowForm] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [question, setQuestion] = useState('');
  const [category, setCategory] = useState<ClarificationCategory>('General');
  const [priority, setPriority] = useState<RiskSeverity>('Medium');

  const items = activeTender?.clarifications ?? [];
  const summary = useMemo(() => getClarificationSummary(items), [items]);
  const suggestions = useMemo(
    () => (activeTender ? buildClarificationSuggestions(activeTender, items) : []),
    [activeTender, items]
  );

  if (!activeTender) {
    return (
      <NoTenderState
        message="Upload a tender package to raise and track clarifications with the client."
        onOpenUploadModal={onOpenUploadModal}
      />
    );
  }

  const tender = activeTender;
  const ownerName = (id: string) => teamMembers.find((m) => m.id === id)?.name ?? 'Unassigned';
  const save = (next: Clarification[]) => onUpdateTender(tender.id, { clarifications: next });
  const update = (id: string, patch: Partial<Clarification>) =>
    save(items.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const visible = items.filter((c) => filter === 'all' || c.status === filter);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    save([...items, createClarification(items, { question, category, priority })]);
    setQuestion('');
    setCategory('General');
    setPriority('Medium');
    setShowForm(false);
  };

  const handleExport = () => {
    const csv = buildClarificationsCsv(tender, items, ownerName);
    onExportCsv(csv, `tenderiq-clarifications-${tender.refNumber}.csv`);
  };

  return (
    <div className="space-y-5 max-w-[1200px] mx-auto">
      <TenderContextBar tenders={tenders} activeTender={tender} onSelectTender={onSelectTender}>
        <button
          type="button"
          onClick={handleExport}
          disabled={items.length === 0}
          className={`${BUTTON_SECONDARY} disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>Export CSV</span>
        </button>
        <button type="button" onClick={() => setShowForm((v) => !v)} className={BUTTON_PRIMARY}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New clarification</span>
        </button>
      </TenderContextBar>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SummaryTile label="Total" value={summary.total} tone="text-[#0F172A]" />
        <SummaryTile label="Draft" value={summary.draft} tone="text-[#475569]" />
        <SummaryTile label="Awaiting answer" value={summary.awaitingAnswer} tone="text-[#1D4ED8]" />
        <SummaryTile label="Answered" value={summary.answered} tone="text-[#047857]" />
      </div>

      {showForm && (
        <form
          onSubmit={handleAdd}
          className="bg-white border border-[#E2E8F0] rounded-[8px] p-4 space-y-3"
        >
          <label htmlFor="new-clarification" className="text-[13px] font-semibold text-[#0F172A]">
            Question for the client
          </label>
          <textarea
            id="new-clarification"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={3}
            autoFocus
            className={`${FIELD} resize-y`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ClarificationCategory)}
              className={SELECT}
            >
              {CLARIFICATION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              aria-label="Priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as RiskSeverity)}
              className={SELECT}
            >
              {(['High', 'Medium', 'Low'] as RiskSeverity[]).map((p) => (
                <option key={p} value={p}>
                  {p} priority
                </option>
              ))}
            </select>
            <div className="flex-1" />
            <button type="button" onClick={() => setShowForm(false)} className={BUTTON_SECONDARY}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={!question.trim()}
              className={`${BUTTON_PRIMARY} disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              Add clarification
            </button>
          </div>
        </form>
      )}

      {suggestions.length > 0 && (
        <section className="bg-white border border-[#E2E8F0] rounded-[8px]">
          <button
            type="button"
            onClick={() => setShowSuggestions((v) => !v)}
            aria-expanded={showSuggestions}
            className="w-full flex items-center gap-2 px-4 py-3 text-left"
          >
            <Lightbulb className="w-4 h-4 text-[#B45309]" aria-hidden="true" />
            <span className="text-[13px] font-semibold text-[#0F172A]">
              {suggestions.length} {suggestions.length === 1 ? 'clause' : 'clauses'} worth asking about
            </span>
            <span className="text-[12px] text-[#64748B] ml-auto">
              {showSuggestions ? 'Hide' : 'Show'}
            </span>
          </button>
          {showSuggestions && (
            <ul className="divide-y divide-[#F1F5F9] border-t border-[#E2E8F0]">
              {suggestions.slice(0, 8).map((s) => (
                <li key={s.requirementId} className="px-4 py-3 flex flex-col md:flex-row md:items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-[#0F172A]">{s.question}</p>
                    <p className="text-[11.5px] text-[#64748B] mt-1">
                      <button
                        type="button"
                        onClick={() => onInspectClause(tender.id, s.requirementId)}
                        className="font-medium text-[#2563EB] hover:underline"
                      >
                        cl. {s.clauseRef}
                        {s.pageNumber ? ` · p. ${s.pageNumber}` : ''}
                      </button>
                      <span aria-hidden="true"> · </span>
                      {s.reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      save([
                        ...items,
                        createClarification(items, {
                          question: s.question,
                          category: s.category,
                          priority: s.priority,
                          clauseRef: s.clauseRef,
                          pageNumber: s.pageNumber,
                          requirementId: s.requirementId,
                        }),
                      ])
                    }
                    className={BUTTON_SECONDARY}
                  >
                    <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
                    <span>Add</span>
                  </button>
                </li>
              ))}
              {suggestions.length > 8 && (
                <li className="px-4 py-2 text-[12px] text-[#64748B]">
                  {suggestions.length - 8} more appear once these are added.
                </li>
              )}
            </ul>
          )}
        </section>
      )}

      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
          {([{ value: 'all', label: 'All' }, ...CLARIFICATION_STATUSES] as Array<{
            value: 'all' | ClarificationStatus;
            label: string;
          }>).map((f) => {
            const count = f.value === 'all' ? items.length : summary[f.value];
            const active = filter === f.value;
            return (
              <button
                key={f.value}
                type="button"
                onClick={() => setFilter(f.value)}
                aria-pressed={active}
                className={`h-8 px-3 rounded-full border text-[12.5px] font-medium transition-colors ${
                  active
                    ? 'bg-[#2563EB] border-[#2563EB] text-white'
                    : 'bg-white border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                {f.label} <span className="tabular-nums opacity-80">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {items.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-[8px] p-10 text-center">
          <MessageSquarePlus className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" aria-hidden="true" />
          <h2 className="text-[15px] font-semibold text-[#0F172A]">No clarifications yet</h2>
          <p className="text-[13px] text-[#64748B] mt-1">
            Add a question for the client, or pick one from the suggested clauses.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <p className="text-[13px] text-[#64748B] px-1">No clarifications with this status.</p>
      ) : (
        <ul className="space-y-3">
          {visible.map((c) => {
            const hasReply = c.status !== 'draft';
            return (
              <li key={c.id} className="bg-white border border-[#E2E8F0] rounded-[8px] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-semibold text-[#0F172A] tabular-nums">{c.ref}</span>
                  <span
                    className={`inline-flex items-center h-[20px] px-2 rounded-full border text-[10.5px] font-semibold ${PRIORITY_CLASSES[c.priority]}`}
                  >
                    {c.priority}
                  </span>
                  {c.clauseRef && (
                    <button
                      type="button"
                      onClick={() => onInspectClause(tender.id, c.requirementId)}
                      className="text-[12px] font-medium text-[#2563EB] hover:underline"
                    >
                      cl. {c.clauseRef}
                      {c.pageNumber ? ` · p. ${c.pageNumber}` : ''}
                    </button>
                  )}
                  <div className="flex-1" />
                  <select
                    aria-label={`Status of ${c.ref}`}
                    value={c.status}
                    onChange={(e) =>
                      save(
                        items.map((x) =>
                          x.id === c.id ? setClarificationStatus(x, e.target.value as ClarificationStatus) : x
                        )
                      )
                    }
                    className={`h-8 pl-2.5 pr-7 rounded-[6px] border text-[12.5px] font-medium focus:outline-none focus:ring-2 focus:ring-[#2563EB] ${STATUS_CLASSES[c.status]}`}
                  >
                    {CLARIFICATION_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => save(items.filter((x) => x.id !== c.id))}
                    aria-label={`Delete ${c.ref}`}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-[6px] text-[#94A3B8] hover:text-[#BE123C] hover:bg-[#FFF1F2] transition-colors"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="mt-3">
                  <CommitTextarea
                    label={`Question ${c.ref}`}
                    value={c.question}
                    onCommit={(next) => next.trim() && update(c.id, { question: next.trim() })}
                  />
                </div>

                {hasReply && (
                  <div className="mt-3">
                    <label className="text-[12px] font-medium text-[#475569] mb-1 block">
                      Client response
                    </label>
                    <CommitTextarea
                      label={`Response to ${c.ref}`}
                      value={c.response}
                      placeholder="Paste the client's answer here"
                      onCommit={(next) =>
                        save(
                          items.map((x) => {
                            if (x.id !== c.id) return x;
                            const withText = { ...x, response: next };
                            return next.trim() && x.status === 'submitted'
                              ? setClarificationStatus(withText, 'answered')
                              : withText;
                          })
                        )
                      }
                    />
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-[#64748B]">
                  <select
                    aria-label={`Category of ${c.ref}`}
                    value={c.category}
                    onChange={(e) => update(c.id, { category: e.target.value as ClarificationCategory })}
                    className={SELECT}
                  >
                    {CLARIFICATION_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Owner of ${c.ref}`}
                    value={c.ownerId}
                    onChange={(e) => update(c.id, { ownerId: e.target.value })}
                    className={SELECT}
                  >
                    <option value="">Unassigned</option>
                    {teamMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <span className="tabular-nums">
                    Created {c.createdAt}
                    {c.submittedAt && ` · Submitted ${c.submittedAt}`}
                    {c.answeredAt && ` · Answered ${c.answeredAt}`}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
