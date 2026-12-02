import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: React.ReactNode;
  /** Usually a <Button>. */
  action?: React.ReactNode;
  /** "page" fills an empty page; "section" sits inside a view. */
  size?: 'page' | 'section';
}

export function EmptyState({ icon: Icon, title, description, action, size = 'section' }: EmptyStateProps) {
  const isPage = size === 'page';
  return (
    <div
      className={`bg-white border border-[#E2E8F0] rounded-[8px] text-center ${
        isPage ? 'p-12 max-w-lg mx-auto mt-8' : 'p-10'
      }`}
    >
      <Icon
        className={`${isPage ? 'w-9 h-9 mb-3' : 'w-8 h-8 mb-2.5'} text-[#94A3B8] mx-auto`}
        aria-hidden="true"
      />
      <h2 className={`${isPage ? 'text-[16px]' : 'text-[15px]'} font-semibold text-[#0F172A]`}>
        {title}
      </h2>
      {description && (
        <p className="text-[13px] text-[#64748B] mt-1 max-w-md mx-auto">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
