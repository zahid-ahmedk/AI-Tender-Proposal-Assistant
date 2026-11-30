import React from 'react';
import { FileSearch, Plus } from 'lucide-react';
import type { TenderRecord } from '../types/tender';
import { formatDeadlineLabel } from '../utils/tenderMetrics';

interface TenderContextBarProps {
  tenders: TenderRecord[];
  activeTender: TenderRecord;
  onSelectTender: (tenderId: string) => void;
  /** Action buttons shown on the right. */
  children?: React.ReactNode;
}

/** Tender picker + one-line summary shared by the checklist and clarification views. */
export function TenderContextBar({
  tenders,
  activeTender,
  onSelectTender,
  children,
}: TenderContextBarProps) {
  return (
    <section className="bg-white border border-[#E2E8F0] rounded-[8px] p-4">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <label htmlFor="context-tender-select" className="sr-only">
            Select tender
          </label>
          <select
            id="context-tender-select"
            value={activeTender.id}
            onChange={(e) => onSelectTender(e.target.value)}
            className="h-9 pl-3 pr-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-[6px] text-[15px] font-semibold text-[#0F172A] max-w-full sm:max-w-[440px] truncate focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
          >
            {tenders.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.refNumber})
              </option>
            ))}
          </select>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#64748B]">
            <span className="font-medium text-[#475569]">{activeTender.issuingAuthority}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Submission {formatDeadlineLabel(activeTender.deadlineDate).toLowerCase()} (
              {activeTender.deadlineDate})
            </span>
            {activeTender.signOff && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center h-[20px] px-2 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] text-[10.5px] font-semibold text-[#047857]">
                  Signed off {activeTender.signOff.signedAt}
                </span>
              </>
            )}
          </div>
        </div>
        {children && <div className="flex items-center gap-2 shrink-0 flex-wrap">{children}</div>}
      </div>
    </section>
  );
}

export function NoTenderState({
  message,
  onOpenUploadModal,
}: {
  message: string;
  onOpenUploadModal: () => void;
}) {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-[8px] p-12 text-center max-w-lg mx-auto mt-8">
      <FileSearch className="w-9 h-9 text-[#94A3B8] mx-auto mb-3" aria-hidden="true" />
      <h2 className="text-[16px] font-semibold text-[#0F172A]">No tenders uploaded yet</h2>
      <p className="text-[13px] text-[#64748B] mt-1">{message}</p>
      <button
        type="button"
        onClick={onOpenUploadModal}
        className="mt-4 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[6px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[13px] font-medium transition-colors"
      >
        <Plus className="w-4 h-4" aria-hidden="true" />
        <span>Upload RFP</span>
      </button>
    </div>
  );
}

export const BUTTON_SECONDARY =
  'inline-flex items-center gap-1.5 h-9 px-3 rounded-[6px] border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[13px] font-medium text-[#0F172A] whitespace-nowrap shrink-0 transition-colors';

export const BUTTON_PRIMARY =
  'inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[6px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors';
