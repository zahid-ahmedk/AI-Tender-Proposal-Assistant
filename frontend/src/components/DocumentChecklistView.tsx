import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FilePlus2,
  FileQuestion,
  RefreshCw,
  Trash2,
  Undo2,
} from 'lucide-react';
import type {
  ChecklistGroup,
  ChecklistItem,
  ChecklistStatus,
  ReferencedDocument,
  TeamMember,
  TenderRecord,
} from '../types/tender';
import {
  buildChecklist,
  CHECKLIST_GROUPS,
  detectReferencedDocuments,
  getChecklistSummary,
  mergeChecklist,
  mergeReferencedDocuments,
} from '../utils/documentChecklist';
import { ComplianceProgressBar } from './StatusBadge';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import {
  NoTenderState,
  TenderContextBar,
} from './TenderContextBar';
import { Card } from './ui/Card';

interface DocumentChecklistViewProps {
  tenders: TenderRecord[];
  activeTender: TenderRecord | undefined;
  teamMembers: TeamMember[];
  onSelectTender: (tenderId: string) => void;
  onUpdateTender: (tenderId: string, patch: Partial<TenderRecord>) => void;
  onInspectClause: (tenderId: string, requirementId?: string) => void;
  onOpenUploadModal: () => void;
  /** API mode: the server re-runs the analysis (keeping people's edits) instead of the browser re-detecting. */
  onRedetect?: (tenderId: string) => void;
}

const STATUS_OPTIONS: Array<{ value: ChecklistStatus; label: string; classes: string }> = [
  { value: 'missing', label: 'Missing', classes: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]' },
  {
    value: 'in_progress',
    label: 'In preparation',
    classes: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
  },
  { value: 'ready', label: 'Ready', classes: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]' },
  {
    value: 'not_applicable',
    label: 'Not applicable',
    classes: 'bg-[#F1F5F9] text-[#64748B] border-[#E2E8F0]',
  },
];

function SourceBadge({ item }: { item: ChecklistItem }) {
  const config = {
    detected: { label: 'Mentioned in tender', classes: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]' },
    standard: {
      label: 'Standard · not found in tender text',
      classes: 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]',
    },
    manual: { label: 'Added manually', classes: 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]' },
  }[item.source];
  return (
    <span
      className={`inline-flex items-center h-[20px] px-2 rounded-full border text-[10.5px] font-semibold whitespace-nowrap ${config.classes}`}
    >
      {config.label}
    </span>
  );
}

function SummaryTile({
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
    <Card className="px-4 py-3">
      <p className="text-[12px] text-[#64748B]">{label}</p>
      <p className={`text-[24px] font-semibold tabular-nums leading-tight mt-0.5 ${tone}`}>{value}</p>
      {hint && <p className="text-[11px] text-[#64748B] mt-0.5">{hint}</p>}
    </Card>
  );
}

export function DocumentChecklistView({
  tenders,
  activeTender,
  teamMembers,
  onSelectTender,
  onUpdateTender,
  onInspectClause,
  onOpenUploadModal,
  onRedetect,
}: DocumentChecklistViewProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newGroup, setNewGroup] = useState<ChecklistGroup>('Commercial');

  const items = activeTender?.checklist ?? [];
  const references = activeTender?.referencedDocuments ?? [];
  const summary = useMemo(() => getChecklistSummary(items), [items]);

  if (!activeTender) {
    return (
      <NoTenderState
        message="Upload a tender package and the document checklist is built from it."
        onOpenUploadModal={onOpenUploadModal}
      />
    );
  }

  const tender = activeTender;
  const referenceCheckAvailable = tender.sourceFiles !== undefined;
  const flaggedReferences = references.filter((r) => r.missingFromPackage);
  const unresolvedReferences = flaggedReferences.filter((r) => !r.resolved);
  const matchedReferenceCount = references.length - flaggedReferences.length;

  const saveItems = (next: ChecklistItem[]) => onUpdateTender(tender.id, { checklist: next });

  const updateItem = (id: string, patch: Partial<ChecklistItem>) =>
    saveItems(items.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const updateReference = (id: string, patch: Partial<ReferencedDocument>) =>
    onUpdateTender(tender.id, {
      referencedDocuments: references.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });

  const handleDetect = () => {
    if (onRedetect) {
      onRedetect(tender.id);
      return;
    }
    const detected = buildChecklist(tender.id, tender.sections);
    const patch: Partial<TenderRecord> = { checklist: mergeChecklist(items, detected) };
    if (referenceCheckAvailable) {
      patch.referencedDocuments = mergeReferencedDocuments(
        references,
        detectReferencedDocuments(tender.id, tender.sections, tender.sourceFiles ?? [])
      );
    }
    onUpdateTender(tender.id, patch);
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    saveItems([
      ...items,
      {
        id: `${tender.id}-doc-manual-${Date.now().toString(36)}`,
        name,
        group: newGroup,
        source: 'manual',
        status: 'missing',
        ownerId: teamMembers[0]?.id ?? 'tm-owner',
        note: '',
      },
    ]);
    setNewName('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-4">
      <TenderContextBar tenders={tenders} activeTender={tender} onSelectTender={onSelectTender}>
        <Button variant="secondary" type="button" onClick={handleDetect} >
          <RefreshCw className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
          <span>Re-detect from tender</span>
        </Button>
        <Button type="button" onClick={() => setShowAddForm((v) => !v)} >
          <FilePlus2 className="w-4 h-4" aria-hidden="true" />
          <span>Add document</span>
        </Button>
      </TenderContextBar>

      {showAddForm && (
        <Card as="form"
          onSubmit={handleAddItem}
          className="p-4 flex flex-col sm:flex-row gap-3 sm:items-end"
        >
          <div className="flex-1 min-w-0">
            <label htmlFor="new-doc-name" className="block text-[12px] font-medium text-[#0F172A] mb-1">
              Document name
            </label>
            <input
              id="new-doc-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
              className="w-full h-9 px-3 bg-white border border-[#E2E8F0] rounded-[6px] text-[13px] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>
          <div>
            <label htmlFor="new-doc-group" className="block text-[12px] font-medium text-[#0F172A] mb-1">
              Group
            </label>
            <select
              id="new-doc-group"
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value as ChecklistGroup)}
              className="h-9 pl-3 pr-8 bg-white border border-[#E2E8F0] rounded-[6px] text-[13px] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            >
              {CHECKLIST_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={!newName.trim()} >
              Add
            </Button>
            <Button variant="secondary" type="button" onClick={() => setShowAddForm(false)} >
              Cancel
            </Button>
          </div>
        </Card>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={FileQuestion}
          title="No checklist for this tender yet"
          description="This tender was saved before document checklists existed. Generate one from its extracted clauses."
          action={<Button onClick={handleDetect}>Generate checklist</Button>}
        />
      ) : (
        <>
          {/* Missing documents banner */}
          {summary.outstanding > 0 || unresolvedReferences.length > 0 ? (
            <div
              className="flex items-start gap-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-[8px] px-4 py-3"
              role="status"
            >
              <AlertTriangle className="w-4 h-4 text-[#B45309] mt-0.5 shrink-0" aria-hidden="true" />
              <div className="text-[13px] text-[#92400E]">
                {summary.outstanding > 0 && (
                  <p>
                    <strong>{summary.outstanding}</strong> of {summary.total - summary.notApplicable} required
                    documents are not ready yet.
                  </p>
                )}
                {unresolvedReferences.length > 0 && (
                  <p>
                    <strong>{unresolvedReferences.length}</strong> document
                    {unresolvedReferences.length === 1 ? '' : 's'} referenced in the tender could not be found in the
                    uploaded package.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div
              className="flex items-center gap-3 bg-[#ECFDF5] border border-[#A7F3D0] rounded-[8px] px-4 py-3"
              role="status"
            >
              <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
              <p className="text-[13px] text-[#065F46]">All required documents are ready.</p>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="px-4 py-3">
              <p className="text-[12px] text-[#64748B]">Ready</p>
              <p className="text-[24px] font-semibold tabular-nums leading-tight mt-0.5 text-[#0F172A]">
                {summary.ready}
                <span className="text-[14px] text-[#64748B] font-medium">
                  {' '}
                  / {summary.total - summary.notApplicable}
                </span>
              </p>
              <div className="mt-1.5">
                <ComplianceProgressBar percentage={summary.percentReady} widthClass="w-24 sm:w-32" />
              </div>
            </Card>
            <SummaryTile label="In preparation" value={summary.inProgress} tone="text-[#1D4ED8]" />
            <SummaryTile label="Missing" value={summary.missing} tone={summary.missing > 0 ? 'text-[#BE123C]' : 'text-[#0F172A]'} />
            <SummaryTile
              label="Referenced, not in package"
              value={referenceCheckAvailable ? unresolvedReferences.length : '—'}
              tone={unresolvedReferences.length > 0 ? 'text-[#B45309]' : 'text-[#0F172A]'}
              hint={referenceCheckAvailable ? undefined : 'Re-upload to check'}
            />
          </div>

          {/* Referenced documents not found */}
          {flaggedReferences.length > 0 && (
            <Card as="section" >
              <header className="px-4 py-3 border-b border-[#E2E8F0]">
                <h2 className="text-[14px] font-semibold text-[#0F172A]">
                  Referenced in the tender but not found in the uploaded files
                </h2>
                <p className="text-[12px] text-[#64748B] mt-0.5">
                  No uploaded file name or section heading matches these. Check you received them from the issuing
                  authority.
                  {matchedReferenceCount > 0 &&
                    ` ${matchedReferenceCount} other reference${matchedReferenceCount === 1 ? '' : 's'} matched the package.`}
                </p>
              </header>
              <ul className="divide-y divide-[#F1F5F9]">
                {flaggedReferences.map((ref) => (
                  <li key={ref.id} className="px-4 py-3 flex flex-col md:flex-row md:items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[13px] font-semibold ${ref.resolved ? 'text-[#64748B] line-through' : 'text-[#0F172A]'}`}
                        >
                          {ref.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => onInspectClause(tender.id, ref.requirementId)}
                          className="text-[12px] text-[#2563EB] hover:underline"
                        >
                          cl. {ref.clauseRef}
                          {ref.pageNumber !== null ? ` · p. ${ref.pageNumber}` : ''}
                        </button>
                        {ref.resolved && (
                          <span className="text-[11px] font-medium text-[#047857]">Confirmed</span>
                        )}
                      </div>
                      <p className="text-[12px] text-[#64748B] mt-0.5 line-clamp-2">{ref.quote}</p>
                    </div>
                    <Button variant="secondary"
                      type="button"
                      onClick={() => updateReference(ref.id, { resolved: !ref.resolved })}
                    >
                      {ref.resolved ? (
                        <>
                          <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Undo</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" aria-hidden="true" />
                          <span>I have it / not needed</span>
                        </>
                      )}
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {!referenceCheckAvailable && (
            <p className="text-[12px] text-[#64748B]">
              Referenced-document checks need the uploaded file names, which weren't recorded for this tender. Upload
              it again to enable them.
            </p>
          )}

          {/* Checklist by group */}
          {CHECKLIST_GROUPS.map((group) => {
            const groupItems = items.filter((i) => i.group === group);
            if (groupItems.length === 0) return null;
            return (
              <Card as="section" key={group} >
                <header className="px-4 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] rounded-t-[8px] flex items-center justify-between">
                  <h2 className="text-[13px] font-semibold text-[#0F172A]">{group}</h2>
                  <span className="text-[12px] text-[#64748B] tabular-nums">
                    {groupItems.filter((i) => i.status === 'ready').length} / {groupItems.length} ready
                  </span>
                </header>
                <div className="hidden lg:grid grid-cols-[150px_minmax(0,1fr)_150px_200px_32px] gap-3 px-4 pt-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <span>Status</span>
                  <span>Document</span>
                  <span>Owner</span>
                  <span>Note / location</span>
                  <span />
                </div>
                <ul className="divide-y divide-[#F1F5F9]">
                  {groupItems.map((item) => {
                    const statusConfig = STATUS_OPTIONS.find((o) => o.value === item.status)!;
                    return (
                      <li
                        key={item.id}
                        className="px-4 py-3 grid grid-cols-1 lg:grid-cols-[150px_minmax(0,1fr)_150px_200px_32px] gap-3 lg:items-start"
                      >
                        <div>
                          <label htmlFor={`status-${item.id}`} className="block mb-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] lg:mb-0 lg:sr-only">
                            <span aria-hidden="true" className="lg:hidden">Status</span>
                            <span className="sr-only">Status of {item.name}</span>
                          </label>
                          <select
                            id={`status-${item.id}`}
                            value={item.status}
                            onChange={(e) => updateItem(item.id, { status: e.target.value as ChecklistStatus })}
                            className={`h-8 w-full pl-2.5 pr-6 rounded-[6px] border text-[12px] font-semibold focus:outline-none focus:ring-2 focus:ring-[#2563EB] ${statusConfig.classes}`}
                          >
                            {STATUS_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[13px] font-medium ${item.status === 'not_applicable' ? 'text-[#64748B] line-through' : 'text-[#0F172A]'}`}
                            >
                              {item.name}
                            </span>
                            <SourceBadge item={item} />
                            {item.mandatory && (
                              <span className="inline-flex items-center h-[20px] px-2 rounded-full border text-[10.5px] font-semibold bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]">
                                Mandatory
                              </span>
                            )}
                          </div>
                          {item.evidence && (
                            <p className="text-[12px] text-[#64748B] mt-1 line-clamp-2">
                              <button
                                type="button"
                                onClick={() => onInspectClause(tender.id, item.evidence?.requirementId)}
                                className="text-[#2563EB] hover:underline mr-1"
                              >
                                cl. {item.evidence.clauseRef}
                                {item.evidence.pageNumber !== null ? ` · p. ${item.evidence.pageNumber}` : ''}
                              </button>
                              {item.evidence.quote}
                              {item.evidence.mentions > 1 && ` (+${item.evidence.mentions - 1} more)`}
                            </p>
                          )}
                        </div>

                        <div>
                          <label htmlFor={`owner-${item.id}`} className="block mb-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] lg:mb-0 lg:sr-only">
                            <span aria-hidden="true" className="lg:hidden">Owner</span>
                            <span className="sr-only">Owner of {item.name}</span>
                          </label>
                          <select
                            id={`owner-${item.id}`}
                            value={item.ownerId}
                            onChange={(e) => updateItem(item.id, { ownerId: e.target.value })}
                            className="h-8 w-full pl-2.5 pr-6 bg-white border border-[#E2E8F0] rounded-[6px] text-[12px] text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                          >
                            {teamMembers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor={`note-${item.id}`} className="block mb-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] lg:mb-0 lg:sr-only">
                            <span aria-hidden="true" className="lg:hidden">Note / location</span>
                            <span className="sr-only">Note for {item.name}</span>
                          </label>
                          <input
                            id={`note-${item.id}`}
                            key={`${item.id}-${item.note}`}
                            defaultValue={item.note}
                            onBlur={(e) => {
                              if (e.target.value !== item.note) updateItem(item.id, { note: e.target.value });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            className="h-8 w-full px-2.5 bg-white border border-[#E2E8F0] rounded-[6px] text-[12px] text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                          />
                        </div>

                        <div className="flex lg:justify-end">
                          {item.source === 'manual' && (
                            <button
                              type="button"
                              onClick={() => saveItems(items.filter((i) => i.id !== item.id))}
                              aria-label={`Remove ${item.name}`}
                              className="p-2 lg:p-1.5 rounded-md text-[#64748B] hover:text-[#BE123C] hover:bg-[#FFF1F2] transition-colors"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
}
