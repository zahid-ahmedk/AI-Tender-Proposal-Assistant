import React from 'react';
import { useCountUp } from '../../hooks/useCountUp';
import { Card } from './Card';

/** Whole number that counts up on first render. Screen readers get the final value only. */
export function AnimatedNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const shown = useCountUp(value, 0, 700);
  return (
    <>
      <span aria-hidden="true">
        {shown}
        {suffix}
      </span>
      <span className="sr-only">
        {value}
        {suffix}
      </span>
    </>
  );
}

const ASIDE_TONE = {
  muted: 'text-[#475569]',
  success: 'text-success',
  danger: 'text-danger',
} as const;

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  /** Small text to the right of the value. */
  aside?: React.ReactNode;
  asideTone?: keyof typeof ASIDE_TONE;
  /** Optional bar or mini-chart under the value. */
  visual?: React.ReactNode;
  /** One muted line at the bottom of the card. */
  footer?: React.ReactNode;
}

export function KpiCard({ label, value, aside, asideTone = 'muted', visual, footer }: KpiCardProps) {
  return (
    <Card className="p-4 flex flex-col">
      <div className="text-[12px] font-medium text-[#64748B]">{label}</div>
      <div className="mt-2 flex items-baseline justify-between gap-3">
        <span className="text-[28px] leading-[34px] font-bold tracking-[-0.02em] text-[#0F172A] tabular-nums">
          {value}
        </span>
        {aside && (
          <span className={`text-[12px] font-medium tabular-nums text-right ${ASIDE_TONE[asideTone]}`}>
            {aside}
          </span>
        )}
      </div>
      {visual && <div className="mt-3">{visual}</div>}
      {footer && (
        <div className="mt-auto pt-3 text-[12px] text-[#64748B] tabular-nums truncate">{footer}</div>
      )}
    </Card>
  );
}
