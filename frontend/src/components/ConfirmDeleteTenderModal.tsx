import React, { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { TenderRecord } from '../types/tender';

interface ConfirmDeleteTenderModalProps {
  /** The tender awaiting confirmation. The dialog is hidden when null. */
  tender: TenderRecord | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDeleteTenderModal({
  tender,
  onCancel,
  onConfirm,
}: ConfirmDeleteTenderModalProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!tender) return;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tender, onCancel]);

  if (!tender) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="delete-tender-title"
      aria-describedby="delete-tender-desc"
    >
      <div
        className="fixed inset-0 bg-[#0F172A]/45 backdrop-blur-[1px]"
        onClick={onCancel}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md bg-white border border-[#E2E8F0] rounded-[12px] shadow-[0_10px_25px_-5px_rgba(15,23,42,0.08),0_4px_10px_-2px_rgba(15,23,42,0.04)] p-6">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-[#FFF1F2] text-[#BE123C] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-[18px] h-[18px]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id="delete-tender-title" className="text-[16px] font-semibold text-[#0F172A]">
              Delete this tender?
            </h2>
            <p id="delete-tender-desc" className="text-[13px] text-[#475569] mt-1.5 leading-relaxed">
              <span className="font-medium text-[#0F172A] break-words">{tender.title}</span>{' '}
              <span className="font-mono text-[12px]">({tender.refNumber})</span> and its{' '}
              {tender.requirements.length} extracted requirements, checklist, clarifications,
              deadlines and sign-off will be permanently removed. This cannot be undone.
            </p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="inline-flex items-center h-9 px-3.5 rounded-[6px] border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[13px] font-medium text-[#0F172A] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center h-9 px-3.5 rounded-[6px] bg-[#BE123C] hover:bg-[#9F1239] text-white text-[13px] font-medium transition-colors"
          >
            Delete tender
          </button>
        </div>
      </div>
    </div>
  );
}
