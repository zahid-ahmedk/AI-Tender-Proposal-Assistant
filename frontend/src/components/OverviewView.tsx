import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  AlertTriangle,
  Clock,
  FileText,
  ArrowUpDown,
  Trash2,
} from 'lucide-react';
import type {
  RequirementItem,
  TeamMember,
  TenderRecord,
  TenderStage,
} from '../types/tender';
import {
  calculatePortfolioMetrics,
  formatCurrencyCompact,
  formatCurrencyFull,
  formatDeadlineLabel,
  getDaysRemaining,
  getTenderStats,
  pageLabel,
} from '../utils/tenderMetrics';
import {
  ComplianceProgressBar,
  RiskSeverityBadge,
  TenderStageBadge,
} from './StatusBadge';
import { Card } from './ui/Card';
import { AnimatedNumber, KpiCard } from './ui/KpiCard';

interface OverviewViewProps {
  tenders: TenderRecord[];
  teamMembers: TeamMember[];
  globalSearch: string;
  onInspectTender: (tenderId: string, requirementId?: string) => void;
  onOpenUploadModal: () => void;
  onViewAllEscalations: () => void;
  onDeleteTender: (tenderId: string) => void;
  /** False for roles that cannot delete tenders (the server refuses it anyway). */
  canManage?: boolean;
}

const STAGE_META: Array<{ stage: TenderStage; label: string; bar: string }> = [
  { stage: 'High Risk', label: 'high risk', bar: 'bg-[#F43F5E]' },
  { stage: 'In Review', label: 'in review', bar: 'bg-[#F59E0B]' },
  { stage: 'Ready to Submit', label: 'ready', bar: 'bg-[#10B981]' },
  { stage: 'Extracting', label: 'extracting', bar: 'bg-[#2563EB]' },
];

/** One segment per pipeline stage, sized by tender count. The summary text carries the same numbers. */
function PipelineBar({ counts }: { counts: Record<TenderStage, number> }) {
  const parts = STAGE_META.filter((m) => counts[m.stage] > 0);
  if (parts.length === 0) return null;
  return (
    <div
      role="img"
      aria-label={`Pipeline: ${parts.map((m) => `${counts[m.stage]} ${m.label}`).join(', ')}`}
      className="flex h-[6px] gap-0.5 rounded-full overflow-hidden"
    >
      {parts.map((m) => (
        <div key={m.stage} className={`${m.bar} h-full`} style={{ flexGrow: counts[m.stage], flexBasis: 0 }} />
      ))}
    </div>
  );
}

type StageFilter = 'All' | TenderStage;
type SortField = 'deadline' | 'value' | 'compliance';

export function OverviewView({
  tenders,
  teamMembers,
  globalSearch,
  onInspectTender,
  onOpenUploadModal,
  onViewAllEscalations,
  onDeleteTender,
  canManage = true,
}: OverviewViewProps) {
  const [stageFilter, setStageFilter] = useState<StageFilter>('All');
  const [sortBy, setSortBy] = useState<SortField>('deadline');

  const portfolio = useMemo(() => calculatePortfolioMetrics(tenders), [tenders]);
  const estimatedCount = tenders.filter((t) => t.winProbability !== null).length;
  const hasWinEstimates = estimatedCount > 0;

  const stageCounts = useMemo(() => {
    const counts: Record<TenderStage, number> = {
      'High Risk': 0,
      'In Review': 0,
      'Ready to Submit': 0,
      Extracting: 0,
    };
    for (const t of tenders) counts[getTenderStats(t).stage] += 1;
    return counts;
  }, [tenders]);
  const pipelineSummary = STAGE_META.filter((m) => stageCounts[m.stage] > 0)
    .map((m) => `${stageCounts[m.stage]} ${m.label}`)
    .join(' · ');

  const nextDeadline = useMemo(() => {
    const upcoming = tenders.filter((t) => getDaysRemaining(t.deadlineDate) >= 0);
    if (upcoming.length === 0) return null;
    return upcoming.reduce((a, b) => (getDaysRemaining(a.deadlineDate) <= getDaysRemaining(b.deadlineDate) ? a : b));
  }, [tenders]);

  const enrichedTenders = useMemo(() => {
    const query = globalSearch.trim().toLowerCase();
    return tenders
      .map((tender) => ({
        tender,
        stats: getTenderStats(tender),
        daysLeft: getDaysRemaining(tender.deadlineDate),
      }))
      .filter(({ tender, stats }) => {
        if (stageFilter !== 'All' && stats.stage !== stageFilter) return false;
        if (!query) return true;
        return (
          tender.title.toLowerCase().includes(query) ||
          tender.issuingAuthority.toLowerCase().includes(query) ||
          tender.refNumber.toLowerCase().includes(query) ||
          tender.sector.toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'deadline') return a.daysLeft - b.daysLeft;
        if (sortBy === 'value') return b.tender.contractValue - a.tender.contractValue;
        return a.stats.complianceScore - b.stats.complianceScore;
      });
  }, [tenders, stageFilter, globalSearch, sortBy]);

  const priorityRisks = useMemo(() => {
    const items: Array<{
      tender: TenderRecord;
      requirement: RequirementItem;
      daysLeft: number;
    }> = [];

    for (const tender of tenders) {
      const daysLeft = getDaysRemaining(tender.deadlineDate);
      for (const req of tender.requirements) {
        // Unassessed low-risk clauses are not escalations, even close to the deadline.
        if (
          req.status === 'high_risk' ||
          (req.status === 'pending' && req.riskSeverity !== 'Low' && daysLeft <= 7)
        ) {
          items.push({ tender, requirement: req, daysLeft });
        }
      }
    }

    return items.sort((a, b) => {
      if (a.requirement.status === 'high_risk' && b.requirement.status !== 'high_risk') {
        return -1;
      }
      if (b.requirement.status === 'high_risk' && a.requirement.status !== 'high_risk') {
        return 1;
      }
      return a.daysLeft - b.daysLeft;
    });
  }, [tenders]);

  const getOwnerName = (id: string) =>
    teamMembers.find((m) => m.id === id)?.name ?? 'Unassigned';

  const filterTabs: StageFilter[] = [
    'All',
    'High Risk',
    'In Review',
    'Ready to Submit',
  ];

  return (
    <div className="space-y-6">
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-brand mb-1">Dashboard</div>
          <h1 className="text-[24px] leading-[32px] font-semibold tracking-[-0.015em] text-[#0F172A]">
            Tender Pipeline Overview
          </h1>
          <p className="text-[14px] text-[#475569] mt-1 max-w-[65ch]">
            Monitor active procurement bids, automated compliance readiness, and legal redline blockers.
          </p>
        </div>
        <div className="text-[12px] text-[#64748B] tabular-nums">
          {portfolio.totalRequirementsCount} extracted clauses across {portfolio.activeTendersCount} tenders
        </div>
      </div>

      {/* KPI strip */}
      <section
        aria-label="Portfolio summary metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <KpiCard
          label="Active Tenders"
          value={<AnimatedNumber value={portfolio.activeTendersCount} />}
          aside={`${formatCurrencyCompact(portfolio.totalPipelineValue)} gross`}
          visual={<PipelineBar counts={stageCounts} />}
          footer={pipelineSummary || 'No tenders yet'}
        />
        <KpiCard
          label="Weighted Pipeline Value"
          value={hasWinEstimates ? formatCurrencyCompact(portfolio.weightedPipelineValue) : '—'}
          aside={hasWinEstimates ? 'Win-adjusted' : 'Not estimated'}
          asideTone={hasWinEstimates ? 'success' : 'muted'}
          footer={`${estimatedCount} of ${tenders.length} ${tenders.length === 1 ? 'tender' : 'tenders'} estimated`}
        />
        <KpiCard
          label="Avg. Compliance Score"
          value={<AnimatedNumber value={portfolio.averageComplianceScore} suffix="%" />}
          visual={
            <div
              className="h-[6px] bg-[#E2E8F0] rounded-full overflow-hidden"
              role="progressbar"
              aria-valuenow={portfolio.averageComplianceScore}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Average compliance score"
            >
              <div
                className="h-full bg-[#2563EB] rounded-full transition-all duration-200"
                style={{ width: `${portfolio.averageComplianceScore}%` }}
              />
            </div>
          }
          footer={`Across ${portfolio.activeTendersCount} ${portfolio.activeTendersCount === 1 ? 'tender' : 'tenders'}`}
        />
        <KpiCard
          label="Due Within 7 Days"
          value={<AnimatedNumber value={portfolio.deadlinesWithin7Days} />}
          aside={`${portfolio.totalHighRiskFlags} high-risk ${portfolio.totalHighRiskFlags === 1 ? 'flag' : 'flags'}`}
          asideTone="danger"
          footer={nextDeadline ? `Next: ${formatDeadlineLabel(nextDeadline.deadlineDate)}` : 'No upcoming deadlines'}
        />
      </section>

      {/* Main 12-Column Grid: 8/4 Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left 8 Columns: Active Tenders Compact Data Table */}
        <Card as="section" aria-label="Active tenders table" className="lg:col-span-8 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-0.5 bg-[#F1F5F9] rounded-[6px]" role="group" aria-label="Filter tenders by status">
              {filterTabs.map((tab) => {
                const active = stageFilter === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStageFilter(tab)}
                    className={`px-2.5 py-1 text-[12px] font-medium rounded-[4px] whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {tab}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
              <label htmlFor="tender-sort-select" className="sr-only">
                Sort tenders
              </label>
              <select
                id="tender-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortField)}
                className="h-8 px-2.5 bg-white border border-[#E2E8F0] rounded-[6px] text-[12px] font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              >
                <option value="deadline">Sort: Soonest Deadline</option>
                <option value="value">Sort: Highest Value</option>
                <option value="compliance">Sort: Lowest Compliance</option>
              </select>
            </div>
          </div>

          {enrichedTenders.length === 0 ? (
            <div className="p-10 text-center">
              <FileText className="w-8 h-8 text-[#94A3B8] mx-auto mb-2.5" aria-hidden="true" />
              <h2 className="text-[15px] font-semibold text-[#0F172A]">
                No matching tenders found
              </h2>
              <p className="text-[13px] text-[#64748B] mt-1 max-w-sm mx-auto">
                Adjust your search or status filter, or upload a new RFP document for automated clause extraction.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (stageFilter !== 'All') setStageFilter('All');
                  else onOpenUploadModal();
                }}
                className="mt-4 inline-flex items-center h-8 px-3 rounded-[6px] bg-white border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[13px] font-medium text-[#0F172A]"
              >
                {stageFilter !== 'All' ? 'Reset Status Filter' : 'Upload First RFP'}
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                    <th scope="col" className="py-2.5 px-4 text-[11px] font-semibold uppercase tracking-[0.03em] text-[#64748B]">
                      Tender &amp; Authority
                    </th>
                    <th scope="col" className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-[0.03em] text-[#64748B] text-right">
                      Value
                    </th>
                    <th scope="col" className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-[0.03em] text-[#64748B]">
                      Compliance
                    </th>
                    <th scope="col" className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-[0.03em] text-[#64748B]">
                      Deadline
                    </th>
                    <th scope="col" className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-[0.03em] text-[#64748B]">
                      Status
                    </th>
                    <th scope="col" className="sticky right-0 bg-[#F8FAFC] py-2.5 px-4 text-[11px] font-semibold uppercase tracking-[0.03em] text-[#64748B] text-right">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {enrichedTenders.map(({ tender, stats, daysLeft }) => (
                    <tr
                      key={tender.id}
                      onClick={() => onInspectTender(tender.id)}
                      className="group cursor-pointer bg-white hover:bg-row-hover focus-within:bg-row-hover transition-colors"
                    >
                      <td className="py-3 px-4 min-w-[200px] shadow-[inset_3px_0_0_0_transparent] group-hover:shadow-[inset_3px_0_0_0_var(--color-brand)] group-focus-within:shadow-[inset_3px_0_0_0_var(--color-brand)] transition-shadow">
                        <button
                          type="button"
                          className="text-left block w-full focus-visible:outline-none focus-visible:underline"
                        >
                          <div className="text-[14px] font-semibold text-[#0F172A] group-hover:text-[#2563EB] transition-colors leading-snug">
                            {tender.title}
                          </div>
                          <div className="text-[12px] text-[#64748B] mt-0.5">{tender.issuingAuthority}</div>
                          <div className="text-[11px] text-[#64748B] mt-0.5 flex items-center gap-1.5">
                            <span className="font-mono">{tender.refNumber}</span>
                            {tender.pageCount ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{tender.pageCount} pp</span>
                              </>
                            ) : null}
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="text-[13px] font-semibold text-[#0F172A] tabular-nums">
                          {formatCurrencyFull(tender.contractValue)}
                        </div>
                        <div className="text-[11px] text-[#64748B] tabular-nums">
                          {tender.winProbability === null
                            ? 'Win prob. —'
                            : `${tender.winProbability}% win prob`}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <ComplianceProgressBar
                          percentage={stats.complianceScore}
                          widthClass="w-20"
                        />
                        <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                          {stats.compliantCount}/{stats.totalRequirements} clauses
                          {stats.highRiskCount > 0 ? ` · ${stats.highRiskCount} risk` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div
                          className={`text-[13px] font-medium tabular-nums ${
                            daysLeft <= 5
                              ? 'text-[#BE123C]'
                              : daysLeft <= 10
                                ? 'text-[#B45309]'
                                : 'text-[#0F172A]'
                          }`}
                        >
                          {formatDeadlineLabel(tender.deadlineDate)}
                        </div>
                        <div className="text-[11px] text-[#64748B] tabular-nums">
                          {tender.deadlineDate}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <TenderStageBadge stage={stats.stage} />
                      </td>
                      <td className="sticky right-0 bg-inherit shadow-[-10px_0_8px_-8px_rgba(15,23,42,0.08)] py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Inspect ${tender.title}`}
                            title="Inspect tender"
                            className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-[6px] border border-[#E2E8F0] bg-white group-hover:border-[#BFDBFE] hover:!bg-[#EFF6FF] text-[#64748B] hover:text-[#1D4ED8] transition-colors shrink-0"
                          >
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteTender(tender.id);
                              }}
                              aria-label={`Delete ${tender.title}`}
                              title="Delete tender"
                              className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-[6px] border border-[#E2E8F0] bg-white hover:bg-[#FFF1F2] hover:border-[#FECDD3] text-[#64748B] hover:text-[#BE123C] transition-colors shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Right 4 Columns: Priority Risk & Deadline Queue */}
        <Card
          as="section"
          aria-label="Priority risk and deadline queue"
          className="lg:col-span-4 overflow-hidden"
        >
          <div className="px-4 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#BE123C]" aria-hidden="true" />
              <h2 className="text-[15px] font-semibold text-[#0F172A]">
                Priority Escalations
              </h2>
            </div>
            <span className="text-[12px] font-medium text-[#64748B] tabular-nums">
              {priorityRisks.length} open
            </span>
          </div>

          {priorityRisks.length === 0 ? (
            <div className="p-6 text-center">
              <p className="text-[13px] font-medium text-[#047857]">
                No unresolved high-risk blockers across active bids.
              </p>
              <p className="text-[12px] text-[#64748B] mt-1">
                All critical legal and near-term submission clauses are cleared.
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[#E2E8F0]">
                {priorityRisks.slice(0, 4).map(({ tender, requirement, daysLeft }) => (
                  <li key={requirement.id}>
                    <button
                      type="button"
                      onClick={() => onInspectTender(tender.id, requirement.id)}
                      className="w-full text-left px-4 py-3.5 hover:bg-row-hover transition-colors block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono font-medium text-[#475569]">
                          {requirement.clauseRef} ·{' '}
                          {pageLabel(requirement.pageNumber)}
                        </span>
                        <RiskSeverityBadge severity={requirement.riskSeverity} />
                      </div>
                      <div className="text-[13px] font-semibold text-[#0F172A] mt-1.5 leading-snug">
                        {requirement.title}
                      </div>
                      <div className="text-[12px] text-[#475569] mt-1 line-clamp-2">
                        {requirement.riskNote}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-[#64748B]">
                        <span className="truncate max-w-[170px]">{tender.title}</span>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums shrink-0">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {getOwnerName(requirement.ownerId)} · {daysLeft}d
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="px-4 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex justify-end">
                <button
                  type="button"
                  onClick={onViewAllEscalations}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[#2563EB] hover:text-[#1D4ED8]"
                >
                  <span>View full compliance matrix</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
