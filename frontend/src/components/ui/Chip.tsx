import React from 'react';

export type ChipTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

/** Text / soft background / border per tone. Tokens live in index.css. */
const TONES: Record<ChipTone, string> = {
  neutral: 'bg-neutral-soft text-neutral border-neutral-border',
  success: 'bg-success-soft text-success border-success-border',
  warning: 'bg-warning-soft text-warning border-warning-border',
  danger: 'bg-danger-soft text-danger border-danger-border',
  info: 'bg-info-soft text-info border-info-border',
};

const BASE =
  'inline-flex items-center gap-1 h-[22px] px-2 rounded-full border text-[11px] font-semibold tracking-[0.02em] whitespace-nowrap shrink-0';

/** Class string so a button or tab can match chip styling exactly. */
export function chipClasses(tone: ChipTone, extra = '') {
  return `${BASE} ${TONES[tone]} ${extra}`.trim();
}

interface ChipProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: ChipTone;
}

/** Compact pill for status, risk and state labels. Always carries text, never color alone. */
export function Chip({ tone = 'neutral', className = '', ...rest }: ChipProps) {
  return <span className={chipClasses(tone, className)} {...rest} />;
}
