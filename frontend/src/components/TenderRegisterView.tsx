import React, { useMemo, useState } from 'react';
import { BadgeCheck, Download, FileSpreadsheet, FileText, Trash2, Undo2 } from 'lucide-react';
import type { TeamMember, TenderRecord } from '../types/tender';
import { buildScopeSummary } from '../utils/scopeSummary';
import {
  buildDocumentRegister,
  buildMissingRegister,
  buildMissingRegisterCsv,
  getSubmissionBlockers,
  reviewerName,
  signOffTender,
  totalBlockers,
} from '../utils/tenderRegister';
import { formatFileSize } from '../utils/documentParser';
import {
  NoTenderState,
  TenderContextBar,
} from './TenderContextBar';
import { Button } from './ui/Button';
import { Card } from './ui/Card';

interface TenderRegisterViewProps {
  tenders: TenderRecord[];
  activeTender: TenderRecord | undefined;
  teamMembers: TeamMember[];
  onSelectTender: (tenderId: string) => void;
  onUpdateTender: (tenderId: string, patch: Partial<TenderRecord>) => void;
  onInspectClause: (tenderId: string, requirementId?: string) => void;
  onOpenUploadModal: () => void;
  onExportCsv: (csv: string, filename: string) => void;
  onDeleteTender: (tenderId: string) => void;
  /** False for roles that cannot delete tenders or sign off (the server refuses it anyway). */
  canManage?: boolean;
  /** When set, a sign-off is recorded as this person and the reviewer picker is not shown. */
  currentUserId?: string;
}

const FIELD =
  'h-9 px-2.5 bg-white border border-[#E2E8F0] rounded-[6px] text-[13px] text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]';

function Section({
  title,
  hint,
  actions,
  children,
}: {
  title: string;
  hint?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card as="section" >
      <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold text-[#0F172A]">{title}</h2>
          {hint && <p className="text-[12px] text-[#64748B] mt-0.5">{hint}</p>}
        </div>
        {actions}
      </div>
      {children}
    </Card>
  );
}

export function TenderRegisterView({
  tenders,
  activeTender,
  teamMembers,
  onSelectTender,
  onUpdateTender,
  onInspectClause,
  onOpenUploadModal,
  onExportCsv,
  onDeleteTender,
  canManage = true,
  currentUserId,
}: TenderRegisterViewProps) {
  const [reviewerId, setReviewerId] = useState(currentUserId ?? '');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const scope = useMemo(() => (activeTender ? buildScopeSummary(activeTender) : []), [activeTender]);
  const register = useMemo(() => (activeTender ? buildDocumentRegister(activeTender) : []), [activeTender]);
  const missing = useMemo(() => (activeTender ? buildMissingRegister(activeTender) : []), [activeTender]);
  const blockers = useMemo(() => (activeTender ? getSubmissionBlockers(activeTender) : []), [activeTender]);

  if (!activeTender) {
    return (
      <NoTenderState
        message="Upload a tender package to see its scope, document register and open items."
        onOpenUploadModal={onOpenUploadModal}
      />
    );
  }

  const tender = activeTender;
  const ownerName = (id: string) => teamMembers.find((m) => m.id === id)?.name ?? 'Unassigned';
  const open = totalBlockers(blockers);
  const signOff = tender.signOff;
  const statedFacts = scope.filter((f) => f.value !== null).length;

  const handleSignOff = (e: React.FormEvent) => {
    e.preventDefault();
    const result = signOffTender(tender, { reviewerId, note });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError('');
    setNote('');
    onUpdateTender(tender.id, { signOff: result.signOff });
  };

  return (
    <div className="space-y-5 max-w-[1200px] mx-auto">
      <TenderContextBar tenders={tenders} activeTender={tender} onSelectTender={onSelectTender}>
        {canManage && <Button variant="secondary"
          type="button"
          onClick={() => onDeleteTender(tender.id)}
          className="hover:!bg-[#FFF1F2] hover:!border-[#FECDD3] hover:text-[#BE123C]"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
          <span>Delete tender</span>
        </Button>}
      </TenderContextBar>

      <Section
        title="Scope summary"
        hint={`${statedFacts} of ${scope.length} points found in the tender text. Check each against the source clause.`}
      >
        <dl className="divide-y divide-[#F1F5F9]">
          {scope.map((f) => (
            <div key={f.key} className="px-4 py-3 grid grid-cols-1 md:grid-cols-[180px_1fr] gap-x-4 gap-y-1">
              <dt className="text-[12.5px] font-medium text-[#475569]">{f.label}</dt>
              <dd className="min-w-0">
                {f.value ? (
                  <>
                    <p className="text-[13px] text-[#0F172A] whitespace-pre-line">{f.value}</p>
                    {f.clauseRef && (
                      <button
                        type="button"
                        onClick={() => onInspectClause(tender.id, f.requirementId)}
                        className="mt-0.5 text-[11.5px] font-medium text-[#2563EB] hover:underline"
                      >
                        cl. {f.clauseRef}
                        {f.pageNumber ? ` · p. ${f.pageNumber}` : ''}
                      </button>
                    )}
                  </>
                ) : (
                  <p className="text-[13px] text-[#64748B]">Not stated in the tender text</p>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section
        title="RFP document register"
        hint={`${register.length} ${register.length === 1 ? 'file' : 'files'} in the package`}
      >
        {register.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-[#64748B]">
            No file list was saved for this tender. Upload the package again to build the register.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="text-[11.5px] uppercase tracking-wide text-[#64748B] border-b border-[#E2E8F0]">
                  <th scope="col" className="px-4 py-2 font-semibold">File</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Type</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Size</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Pages</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Covers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {register.map((row) => {
                  const Icon = row.kind === 'xlsx' ? FileSpreadsheet : FileText;
                  return (
                    <tr key={row.name}>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-2 text-[#0F172A] font-medium">
                          <Icon className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                          <span className="break-all">{row.name}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 uppercase text-[#475569]">{row.kind === 'unknown' ? '-' : row.kind}</td>
                      <td className="px-4 py-2.5 tabular-nums text-[#475569]">
                        {row.size === null ? '-' : formatFileSize(row.size)}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-[#475569]">{row.pages ?? '-'}</td>
                      <td className="px-4 py-2.5 text-[#475569]">
                        {row.covers.length ? row.covers.join(', ') : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title="Missing-document register"
        hint={
          missing.length === 0
            ? 'Nothing outstanding.'
            : `${missing.length} ${missing.length === 1 ? 'item' : 'items'} outstanding. Update status on the Document Checklist.`
        }
        actions={
          <Button variant="secondary"
            type="button"
            disabled={missing.length === 0}
            onClick={() =>
              onExportCsv(
                buildMissingRegisterCsv(tender, missing, ownerName),
                `tenderiq-missing-documents-${tender.refNumber}.csv`
              )
            }
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export CSV</span>
          </Button>
        }
      >
        {missing.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="text-[11.5px] uppercase tracking-wide text-[#64748B] border-b border-[#E2E8F0]">
                  <th scope="col" className="px-4 py-2 font-semibold">Document</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Type</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Owner</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {missing.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2.5 text-[#0F172A] font-medium">
                      {row.name}
                      {row.mandatory && (
                        <span className="ml-2 inline-flex items-center h-[20px] px-2 rounded-full border text-[10.5px] font-semibold bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]">
                          Mandatory
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[#475569]">{row.type}</td>
                    <td className="px-4 py-2.5 text-[#475569]">{row.status}</td>
                    <td className="px-4 py-2.5 text-[#475569]">{row.ownerId ? ownerName(row.ownerId) : '-'}</td>
                    <td className="px-4 py-2.5">
                      {row.clauseRef ? (
                        <button
                          type="button"
                          onClick={() => onInspectClause(tender.id, row.requirementId)}
                          className="text-[12px] font-medium text-[#2563EB] hover:underline"
                        >
                          cl. {row.clauseRef}
                          {row.pageNumber ? ` · p. ${row.pageNumber}` : ''}
                        </button>
                      ) : (
                        <span className="text-[#64748B]">Standard item</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title="Submission sign-off"
        hint="A named reviewer confirms the bid before it is released to the client."
      >
        <div className="p-4 space-y-4">
          {blockers.length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label="Open items">
              {blockers.map((b) => (
                <li
                  key={b.key}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] text-[12px] text-[#B45309]"
                >
                  <span className="font-semibold tabular-nums">{b.count}</span> {b.label}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-[#047857]">No open items.</p>
          )}

          {signOff ? (
            <div className="flex flex-wrap items-center gap-3 rounded-[8px] border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3">
              <BadgeCheck className="w-5 h-5 text-[#047857] shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-[#065F46]">
                  Signed off by {reviewerName(teamMembers, signOff.reviewerId)} on {signOff.signedAt}
                </p>
                <p className="text-[12px] text-[#047857]">
                  {signOff.openItems === 0
                    ? 'No open items at sign-off.'
                    : `${signOff.openItems} open ${signOff.openItems === 1 ? 'item' : 'items'} at sign-off.`}
                  {signOff.note && ` ${signOff.note}`}
                </p>
              </div>
              {canManage && (
                <Button variant="secondary"
                  type="button"
                  onClick={() => onUpdateTender(tender.id, { signOff: undefined })}
                >
                  <Undo2 className="w-4 h-4" aria-hidden="true" />
                  <span>Withdraw sign-off</span>
                </Button>
              )}
            </div>
          ) : !canManage ? (
            <p className="text-[13px] text-[#475569]">Only a bid manager or administrator can sign off a tender.</p>
          ) : (
            <form onSubmit={handleSignOff} className="flex flex-wrap items-end gap-3">
              {currentUserId ? (
                <p className="text-[12.5px] text-[#475569] self-center">
                  Signing off as <span className="font-semibold text-[#0F172A]">{reviewerName(teamMembers, currentUserId)}</span>
                </p>
              ) : (
              <div className="flex flex-col gap-1">
                <label htmlFor="signoff-reviewer" className="text-[12px] font-medium text-[#475569]">
                  Reviewer
                </label>
                <select
                  id="signoff-reviewer"
                  value={reviewerId}
                  onChange={(e) => {
                    setReviewerId(e.target.value);
                    setError('');
                  }}
                  className={`${FIELD} min-w-[200px]`}
                >
                  <option value="">Choose reviewer</option>
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              )}
              <div className="flex flex-col gap-1 flex-1 min-w-[240px]">
                <label htmlFor="signoff-note" className="text-[12px] font-medium text-[#475569]">
                  Note {open > 0 ? '(required while items are open)' : '(optional)'}
                </label>
                <input
                  id="signoff-note"
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value);
                    setError('');
                  }}
                  className={FIELD}
                />
              </div>
              <Button type="submit" >
                <BadgeCheck className="w-4 h-4" aria-hidden="true" />
                <span>Sign off</span>
              </Button>
              {error && (
                <p role="alert" className="w-full text-[12.5px] text-[#BE123C]">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </Section>
    </div>
  );
}
