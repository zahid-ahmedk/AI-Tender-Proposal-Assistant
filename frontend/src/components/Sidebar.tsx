﻿import React, { useState } from 'react';
import {
  LayoutDashboard,
  FileSearch,
  Table2,
  BookOpenCheck,
  ListChecks,
  MessagesSquare,
  CalendarClock,
  Files,
  ShieldCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
} from 'lucide-react';
import type { AppView } from '../types/tender';

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  highRiskCount: number;
  activeTendersCount: number;
  /** When provided, a Sign Out button is shown at the bottom of the sidebar. */
  onSignOut?: () => void;
}

interface NavItem {
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ id: string; label: string; items: NavItem[] }> = [
  {
    id: 'overview',
    label: 'Overview',
    items: [{ id: 'overview', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    id: 'tender-management',
    label: 'Tender Management',
    items: [
      { id: 'register', label: 'Tender Register', icon: Files },
      { id: 'analyzer', label: 'Document Analyzer', icon: FileSearch },
    ],
  },
  {
    id: 'bid-preparation',
    label: 'Bid Preparation',
    items: [
      { id: 'matrix', label: 'Compliance Matrix', icon: Table2 },
      { id: 'checklist', label: 'Document Checklist', icon: ListChecks },
      { id: 'clarifications', label: 'Clarifications', icon: MessagesSquare },
      { id: 'deadlines', label: 'Deadlines', icon: CalendarClock },
    ],
  },
  {
    id: 'resources',
    label: 'Resources & Settings',
    items: [
      { id: 'library', label: 'Answer Library', icon: BookOpenCheck },
      { id: 'team', label: 'Team & Rules', icon: ShieldCheck },
    ],
  },
];

export function Sidebar({
  activeView,
  onSelectView,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  highRiskCount,
  activeTendersCount,
  onSignOut,
}: SidebarProps) {
  // Groups the user has folded. The group holding the active page is never hidden.
  const [foldedGroups, setFoldedGroups] = useState<string[]>([]);
  const toggleGroup = (id: string) =>
    setFoldedGroups((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]));

  const renderNavContent = (isCompact: boolean, isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#1D4ED8] via-[#2563EB] to-[#1E40AF] text-white select-none">
      {/* Brand Header */}
      <div
        className={`h-14 flex items-center border-b border-white/15 shrink-0 ${
          isCompact ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            onSelectView('overview');
            if (isMobileDrawer) onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-md"
          aria-label="TenderIQ Home"
        >
          <span className="w-7 h-7 rounded-md bg-white flex items-center justify-center shrink-0 overflow-hidden">
            <img src="/logo.jpeg" alt="TenderIQ" className="w-5 h-5 object-contain" />
          </span>
          {!isCompact && (
            <span
              className="text-[16px] font-semibold tracking-[-0.015em] text-white whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              TenderIQ
            </span>
          )}
        </button>

        {isMobileDrawer ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-md text-blue-100 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        ) : !isCompact ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="w-7 h-7 inline-flex items-center justify-center rounded-lg border border-white/40 text-white hover:bg-white/15 hover:border-white/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Primary Navigation */}
      <nav
        aria-label="Main navigation"
        className="flex-1 py-3 px-2.5 overflow-y-auto [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.25)_transparent]"
      >
        {NAV_GROUPS.map((group, groupIndex) => {
          const hasActive = group.items.some((item) => item.id === activeView);
          const folded = !isCompact && foldedGroups.includes(group.id) && !hasActive;
          const listId = `nav-group-${group.id}`;

          return (
            <div key={group.id} className={groupIndex === 0 ? '' : isCompact ? 'mt-2' : 'mt-4'}>
              {isCompact ? (
                groupIndex > 0 && <div className="mx-2 mb-2 h-px bg-white/15" aria-hidden="true" />
              ) : (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={!folded}
                  aria-controls={listId}
                  className="group/heading w-full flex items-center justify-between px-2.5 pb-1.5 text-[10.5px] font-semibold tracking-[0.08em] uppercase text-blue-200/80 hover:text-white transition-colors rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-0 group-hover/heading:opacity-100 focus-visible:opacity-100 transition-all duration-150 ${
                      folded ? '-rotate-90 opacity-100' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              )}

              {!folded && (
                <ul id={listId} className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeView === item.id;
                    const countLabel =
                      item.id === 'overview' && activeTendersCount > 0
                        ? activeTendersCount
                        : item.id === 'matrix' && highRiskCount > 0
                          ? highRiskCount
                          : null;

                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectView(item.id);
                            if (isMobileDrawer) onCloseMobile();
                          }}
                          aria-current={isActive ? 'page' : undefined}
                          title={isCompact ? item.label : undefined}
                          aria-label={item.label}
                          className={`w-full flex items-center rounded-lg text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                            isCompact ? 'justify-center h-10 px-0' : 'justify-between h-9 px-2.5'
                          } ${
                            isActive
                              ? 'bg-white/15 text-white ring-1 ring-inset ring-white/25 shadow-sm'
                              : 'text-blue-50 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-blue-100'}`}
                            />
                            {!isCompact && (
                              <span className="truncate whitespace-nowrap">{item.label}</span>
                            )}
                          </span>

                          {!isCompact && countLabel !== null && (
                            <span
                              className={`text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded ${
                                item.id === 'matrix' && highRiskCount > 0
                                  ? 'bg-rose-500 text-white'
                                  : 'text-blue-100'
                              }`}
                            >
                              {countLabel}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {/* Footer: Sign Out, and the expand button when compact */}
      <div className="px-2.5 py-2 border-t border-white/15 shrink-0 space-y-1">
        {onSignOut && (
          <button
            type="button"
            onClick={() => {
              if (isMobileDrawer) onCloseMobile();
              onSignOut();
            }}
            title={isCompact ? 'Sign Out' : undefined}
            aria-label="Sign Out"
            className={`w-full flex items-center rounded-lg text-[13px] font-medium text-blue-50 hover:text-white hover:bg-white/10 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              isCompact ? 'justify-center h-10' : 'gap-2.5 h-9 px-2.5'
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0 text-blue-100" aria-hidden="true" />
            {!isCompact && <span className="truncate">Sign Out</span>}
          </button>
        )}
        {!isMobileDrawer && isCompact && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="w-7 h-7 inline-flex items-center justify-center rounded-lg border border-white/40 text-white hover:bg-white/15 hover:border-white/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop & Tablet Locked Sidebar */}
      <aside
        aria-label="Primary Sidebar"
        className={`hidden sm:block shrink-0 h-screen overflow-hidden border-r border-[#1E40AF] transition-[width] duration-200 ${
          collapsed ? 'w-[64px]' : 'w-[240px]'
        }`}
      >
        {renderNavContent(collapsed, false)}
      </aside>

      {/* Mobile Slide-Over Drawer (< 640px) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 sm:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[260px] max-w-[82vw] h-full shadow-xl">
            {renderNavContent(false, true)}
          </div>
        </div>
      )}
    </>
  );
}


