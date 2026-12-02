import React from 'react';
import type {
  ComplianceStatus,
  RiskSeverity,
  TenderStage,
} from '../types/tender';
import { Chip, type ChipTone } from './ui/Chip';

export function ComplianceStatusBadge({ status }: { status: ComplianceStatus }) {
  const config: Record<ComplianceStatus, { label: string; tone: ChipTone }> = {
    compliant: { label: 'Compliant', tone: 'success' },
    pending: { label: 'Pending Review', tone: 'warning' },
    high_risk: { label: 'High Risk', tone: 'danger' },
    processing: { label: 'Processing', tone: 'info' },
  };
  const item = config[status];
  return <Chip tone={item.tone}>{item.label}</Chip>;
}

export function TenderStageBadge({ stage }: { stage: TenderStage }) {
  const tones: Record<TenderStage, ChipTone> = {
    'Ready to Submit': 'success',
    'In Review': 'warning',
    'High Risk': 'danger',
    Extracting: 'info',
  };
  return <Chip tone={tones[stage]}>{stage}</Chip>;
}

/**
 * `unassessed` means the severity is only a default: no rule matched and nobody has reviewed it.
 * It renders neutral, because a green "Low Risk" would read as checked and safe.
 */
export function RiskSeverityBadge({
  severity,
  unassessed = false,
}: {
  severity: RiskSeverity;
  unassessed?: boolean;
}) {
  if (unassessed) return <Chip tone="neutral">Not assessed</Chip>;
  const tones: Record<RiskSeverity, ChipTone> = { Low: 'success', Medium: 'warning', High: 'danger' };
  return <Chip tone={tones[severity]}>{severity} Risk</Chip>;
}

export function ComplianceProgressBar({
  percentage,
  tone = 'auto',
  widthClass = 'w-24',
}: {
  percentage: number;
  tone?: 'auto' | 'blue' | 'emerald' | 'amber' | 'rose';
  widthClass?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percentage)));

  let fillClass = 'bg-[#2563EB]';
  if (tone === 'emerald') fillClass = 'bg-[#10B981]';
  else if (tone === 'amber') fillClass = 'bg-[#F59E0B]';
  else if (tone === 'rose') fillClass = 'bg-[#F43F5E]';
  else if (tone === 'auto') {
    if (clamped >= 85) fillClass = 'bg-[#10B981]';
    else if (clamped >= 60) fillClass = 'bg-[#2563EB]';
    else fillClass = 'bg-[#F59E0B]';
  }

  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`${widthClass} h-[6px] bg-[#E2E8F0] rounded-full overflow-hidden shrink-0`}
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Compliance score ${clamped} percent`}
      >
        <div
          className={`h-full rounded-full transition-all duration-200 ${fillClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span className="text-[12px] font-medium text-[#0F172A] tabular-nums w-9 text-right shrink-0">
        {clamped}%
      </span>
    </div>
  );
}
