import React, { useEffect, useRef, useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface StatusCommentModalProps {
  /** How many requirements the comment will be recorded against. The dialog is hidden when null. */
  count: number | null;
  onCancel: () => void;
  onConfirm: (comment: string) => void;
}

/**
 * Asks the reviewer why a flagged requirement is being marked compliant. The comment is stored with the decision,
 * so a later reader can see who cleared the flag and on what basis.
 */
export function StatusCommentModal({ count, onCancel, onConfirm }: StatusCommentModalProps) {
  const [comment, setComment] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const open = count !== null;

  useDialogFocus(open, onCancel, dialogRef, inputRef);
  useEffect(() => {
    if (open) setComment('');
  }, [open]);

  if (count === null) return null;
  const trimmed = comment.trim();
  const many = count > 1;

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="status-comment-title"
      aria-describedby="status-comment-desc"
    >
      <div className="fixed inset-0 bg-[#0F172A]/45 backdrop-blur-[1px]" onClick={onCancel} aria-hidden="true" />
      <form
        className="relative z-10 w-full max-w-md bg-white border border-[#E2E8F0] rounded-[12px] shadow-[0_10px_25px_-5px_rgba(15,23,42,0.08),0_4px_10px_-2px_rgba(15,23,42,0.04)] p-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) onConfirm(trimmed);
        }}
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
            <MessageSquareText className="w-[18px] h-[18px]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id="status-comment-title" className="text-[16px] font-semibold text-[#0F172A]">
              Why is this compliant?
            </h2>
            <p id="status-comment-desc" className="text-[13px] text-[#475569] mt-1.5 leading-relaxed">
              {many ? `${count} requirements were` : 'This requirement was'} flagged for review. Record the evidence or
              reason for clearing {many ? 'them' : 'it'}. It is saved with the decision.
            </p>
          </div>
        </div>
        <label htmlFor="status-comment-input" className="sr-only">
          Reason for marking compliant
        </label>
        <textarea
          id="status-comment-input"
          ref={inputRef}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={4}
          maxLength={2000}
          className="mt-4 w-full rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white p-3 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
        />
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center h-9 px-3.5 rounded-[6px] border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[13px] font-medium text-[#0F172A] transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!trimmed}
            className="inline-flex items-center h-9 px-3.5 rounded-[6px] bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#94A3B8] disabled:cursor-not-allowed text-white text-[13px] font-medium transition-colors"
          >
            Mark compliant
          </button>
        </div>
      </form>
    </div>
  );
}
