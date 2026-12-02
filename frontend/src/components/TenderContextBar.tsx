import React from 'react';
import { FileSearch, Plus } from 'lucide-react';
import type { TenderRecord } from '../types/tender';
import { formatDeadlineLabel } from '../utils/tenderMetrics';
import { Button, buttonClasses } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { Card } from './ui/Card';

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
    <Card as="section" className="p-4">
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
    </Card>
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
    <EmptyState
      size="page"
      icon={FileSearch}
      title="No tenders uploaded yet"
      description={message}
      action={
        <Button onClick={onOpenUploadModal}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Upload RFP</span>
        </Button>
      }
    />
  );
}

/** Kept for existing imports; styling now lives in ui/Button. */
export const BUTTON_SECONDARY = buttonClasses('secondary');

export const BUTTON_PRIMARY = buttonClasses('primary');
