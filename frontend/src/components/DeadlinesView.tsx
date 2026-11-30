import React, { useMemo, useState } from 'react';
import { CalendarPlus, CheckCircle2, Circle, Plus, Trash2, X } from 'lucide-react';
import type { Milestone, MilestoneKind, TenderRecord } from '../types/tender';
import {
  BUCKET_LABELS,
  BUCKET_ORDER,
  buildTimeline,
  getReadiness,
  milestoneKindLabel,
  MILESTONE_KINDS,
  pendingMilestoneSuggestions,
  type DeadlineBucket,
  type TimelineEntry,
} from '../utils/deadlines';
import { formatDeadlineLabel, getDaysRemaining, todayIso } from '../utils/tenderMetrics';
import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  NoTenderState,
  TenderContextBar,
} from './TenderContextBar';

interface DeadlinesViewProps {
  tenders: TenderRecord[];
  activeTender: TenderRecord | undefined;
  onSelectTender: (tenderId: string) => void;
  onUpdateTender: (tenderId: string, patch: Partial<TenderRecord>) => void;
  onInspectClause: (tenderId: string, requirementId?: string) => void;
  onOpenUploadModal: () => void;
}

const BUCKET_TONE: Record<DeadlineBucket, string> = {
  overdue: 'text-[#BE123C]',
  today: 'text-[#B45309]',
  this_week: 'text-[#1D4ED8]',
  later: 'text-[#475569]',
  done: 'text-[#64748B]',
};

const FIELD =
  'h-9 px-2.5 bg-white border border-[#E2E8F0] rounded-[6px] text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#2563EB]';

function Tile({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  tone: string;
  hint?: string;
}) {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-[8px] px-4 py-3">
      <p className="text-[12px] text-[#64748B]">{label}</p>
      <p className={`text-[24px] font-semibold tabular-nums leading-tight mt-0.5 ${tone}`}>{value}</p>
      {hint && <p className="text-[11px] text-[#94A3B8] mt-0.5">{hint}</p>}
    </div>
  );
}

function relativeLabel(daysLeft: number): string {
  if (daysLeft < 0) return `${Math.abs(daysLeft)}d overdue`;
  if (daysLeft === 0) return 'Today';
  if (daysLeft === 1) return 'Tomorrow';
  return `In ${daysLeft} days`;
}

export function DeadlinesView({
  tenders,
  activeTender,
  onSelectTender,
  onUpdateTender,
  onInspectClause,
  onOpenUploadModal,
}: DeadlinesViewProps) {
  const today = useMemo(() => todayIso(), []);
  const [showForm, setShowForm] = useState(false);
  const [kind, setKind] = useState<MilestoneKind>('internal_review');
  const [label, setLabel] = useState('');
  const [date, setDate] = useState('');
  const [dismissed, setDismissed] = useState<string[]>([]);

  const milestones = activeTender?.milestones ?? [];
  const timeline = useMemo(
    () => (activeTender ? buildTimeline(activeTender, today) : []),
    [activeTender, today]
  );
  const readiness = useMemo(
    () => (activeTender ? getReadiness(activeTender, today) : null),
    [activeTender, today]
  );
  const suggestions = useMemo(
    () => (activeTender ? pendingMilestoneSuggestions(activeTender, dismissed) : []),
    [activeTender, dismissed]
  );

  if (!activeTender || !readiness) {
    return (
      <NoTenderState
        message="Upload a tender package to track its submission date and key milestones."
        onOpenUploadModal={onOpenUploadModal}
      />
    );
  }

  const tender = activeTender;
  const saveMilestones = (next: Milestone[]) => onUpdateTender(tender.id, { milestones: next });
  const updateMilestone = (id: string, patch: Partial<Milestone>) =>
    saveMilestones(milestones.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;
    saveMilestones([
      ...milestones,
      {
        id: `ms-${Date.now().toString(36)}`,
        kind,
        label: label.trim() || milestoneKindLabel(kind),
        date,
        done: false,
        source: 'manual',
      },
    ]);
    setLabel('');
    setDate('');
    setShowForm(false);
  };

  const grouped = BUCKET_ORDER.map((bucket) => ({
    bucket,
    entries: timeline.filter((t) => t.bucket === bucket),
  })).filter((g) => g.entries.length > 0);

  const submissionTone =
    readiness.daysToSubmission < 0
      ? 'text-[#BE123C]'
      : readiness.daysToSubmission <= 7
        ? 'text-[#B45309]'
        : 'text-[#0F172A]';

  const renderEntry = (entry: TimelineEntry) => {
    const m = entry.milestone;
    const isSubmission = entry.kind === 'submission';
    return (
      <li key={entry.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        {m ? (
          <button
            type="button"
            onClick={() => updateMilestone(m.id, { done: !m.done })}
            aria-label={m.done ? `Mark ${m.label} as not done` : `Mark ${m.label} as done`}
            className="text-[#94A3B8] hover:text-[#047857] transition-colors"
          >
            {m.done ? (
              <CheckCircle2 className="w-5 h-5 text-[#047857]" aria-hidden="true" />
            ) : (
              <Circle className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        ) : (
          <span className="w-5 h-5 rounded-full bg-[#2563EB] shrink-0" aria-hidden="true" />
        )}

        <div className="min-w-0 flex-1">
          <p
            className={`text-[13.5px] font-medium ${
              entry.done ? 'text-[#94A3B8] line-through' : 'text-[#0F172A]'
            }`}
          >
            {entry.label}
          </p>
          <p className="text-[11.5px] text-[#64748B] mt-0.5">
            {isSubmission
              ? 'Final submission deadline'
              : m?.source === 'detected'
                ? 'Found in the tender'
                : 'Added manually'}
            {m?.clauseRef && (
              <>
                <span aria-hidden="true"> · </span>
                <button
                  type="button"
                  onClick={() => onInspectClause(tender.id)}
                  className="font-medium text-[#2563EB] hover:underline"
                >
                  cl. {m.clauseRef}
                  {m.pageNumber ? ` · p. ${m.pageNumber}` : ''}
                </button>
              </>
            )}
          </p>
        </div>

        <span className={`text-[12px] font-medium tabular-nums ${BUCKET_TONE[entry.bucket]}`}>
          {entry.done ? 'Done' : relativeLabel(entry.daysLeft)}
        </span>

        <input
          type="date"
          aria-label={`Date for ${entry.label}`}
          value={entry.date}
          onChange={(e) => {
            if (!e.target.value) return;
            if (isSubmission) onUpdateTender(tender.id, { deadlineDate: e.target.value });
            else if (m) updateMilestone(m.id, { date: e.target.value });
          }}
          className={`${FIELD} w-[150px]`}
        />

        {m ? (
          <button
            type="button"
            onClick={() => saveMilestones(milestones.filter((x) => x.id !== m.id))}
            aria-label={`Delete ${m.label}`}
            className="h-8 w-8 inline-flex items-center justify-center rounded-[6px] text-[#94A3B8] hover:text-[#BE123C] hover:bg-[#FFF1F2] transition-colors"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <span className="w-8" aria-hidden="true" />
        )}
      </li>
    );
  };

  const otherTenders = [...tenders].sort((a, b) => a.deadlineDate.localeCompare(b.deadlineDate));

  return (
    <div className="space-y-5 max-w-[1200px] mx-auto">
      <TenderContextBar tenders={tenders} activeTender={tender} onSelectTender={onSelectTender}>
        <button type="button" onClick={() => setShowForm((v) => !v)} className={BUTTON_PRIMARY}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Add milestone</span>
        </button>
      </TenderContextBar>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile
          label="Days to submission"
          value={readiness.daysToSubmission < 0 ? 'Closed' : readiness.daysToSubmission}
          tone={submissionTone}
          hint={formatDeadlineLabel(tender.deadlineDate, today)}
        />
        <Tile
          label="Documents ready"
          value={`${readiness.documentsReady}/${readiness.documentsApplicable}`}
          tone="text-[#0F172A]"
          hint={
            tender.checklist
              ? `${readiness.documentsOutstanding} still to prepare`
              : 'Checklist not generated'
          }
        />
        <Tile
          label="Open clarifications"
          value={readiness.openClarifications}
          tone="text-[#0F172A]"
          hint={
            readiness.unsentClarifications > 0
              ? `${readiness.unsentClarifications} not sent yet`
              : undefined
          }
        />
        <Tile
          label="Compliance"
          value={`${readiness.compliancePercent}%`}
          tone="text-[#0F172A]"
          hint={
            readiness.highRiskCount > 0
              ? `${readiness.highRiskCount} high-risk ${readiness.highRiskCount === 1 ? 'clause' : 'clauses'}`
              : undefined
          }
        />
      </div>

      {showForm && (
        <form
          onSubmit={handleAdd}
          className="bg-white border border-[#E2E8F0] rounded-[8px] p-4 flex flex-wrap items-end gap-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="ms-kind" className="text-[12px] font-medium text-[#475569]">
              Type
            </label>
            <select
              id="ms-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as MilestoneKind)}
              className={FIELD}
            >
              {MILESTONE_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
            <label htmlFor="ms-label" className="text-[12px] font-medium text-[#475569]">
              Name
            </label>
            <input
              id="ms-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={milestoneKindLabel(kind)}
              className={FIELD}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="ms-date" className="text-[12px] font-medium text-[#475569]">
              Date
            </label>
            <input
              id="ms-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={`${FIELD} w-[160px]`}
            />
          </div>
          <button type="button" onClick={() => setShowForm(false)} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={!date}
            className={`${BUTTON_PRIMARY} disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            Add
          </button>
        </form>
      )}

      {suggestions.length > 0 && (
        <section className="bg-white border border-[#E2E8F0] rounded-[8px]">
          <h2 className="px-4 py-3 text-[13px] font-semibold text-[#0F172A] flex items-center gap-2">
            <CalendarPlus className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            {suggestions.length} {suggestions.length === 1 ? 'date' : 'dates'} found in the tender
          </h2>
          <ul className="divide-y divide-[#F1F5F9] border-t border-[#E2E8F0]">
            {suggestions.map((s) => (
              <li key={s.id} className="px-4 py-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-[#0F172A]">
                    {s.label} <span className="tabular-nums text-[#475569]">· {s.date}</span>
                  </p>
                  <p className="text-[11.5px] text-[#64748B] mt-0.5">
                    cl. {s.clauseRef}
                    {s.pageNumber ? ` · p. ${s.pageNumber}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => saveMilestones([...milestones, { ...s }])}
                  className={BUTTON_SECONDARY}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add to timeline</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDismissed((d) => [...d, s.id])}
                  aria-label={`Dismiss ${s.label} ${s.date}`}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-[6px] text-[#94A3B8] hover:bg-[#F1F5F9]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="space-y-4">
        {grouped.map(({ bucket, entries }) => (
          <section key={bucket} className="bg-white border border-[#E2E8F0] rounded-[8px]">
            <h2
              className={`px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide border-b border-[#E2E8F0] ${BUCKET_TONE[bucket]}`}
            >
              {BUCKET_LABELS[bucket]} <span className="tabular-nums opacity-70">· {entries.length}</span>
            </h2>
            <ul className="divide-y divide-[#F1F5F9]">{entries.map(renderEntry)}</ul>
          </section>
        ))}
      </div>

      {tenders.length > 1 && (
        <section className="bg-white border border-[#E2E8F0] rounded-[8px]">
          <h2 className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-[#475569] border-b border-[#E2E8F0]">
            All tenders by submission date
          </h2>
          <ul className="divide-y divide-[#F1F5F9]">
            {otherTenders.map((t) => {
              const days = getDaysRemaining(t.deadlineDate, today);
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onSelectTender(t.id)}
                    aria-current={t.id === tender.id ? 'true' : undefined}
                    className={`w-full px-4 py-2.5 flex items-center gap-3 text-left hover:bg-[#F8FAFC] ${
                      t.id === tender.id ? 'bg-[#F8FAFC]' : ''
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate text-[13px] text-[#0F172A]">
                      {t.title} <span className="text-[#94A3B8]">({t.refNumber})</span>
                    </span>
                    <span className="text-[12px] tabular-nums text-[#64748B]">{t.deadlineDate}</span>
                    <span
                      className={`text-[12px] font-medium tabular-nums w-[84px] text-right ${
                        days < 0 ? 'text-[#BE123C]' : days <= 7 ? 'text-[#B45309]' : 'text-[#475569]'
                      }`}
                    >
                      {relativeLabel(days)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
