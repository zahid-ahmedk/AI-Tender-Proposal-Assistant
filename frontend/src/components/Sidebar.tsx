﻿import React, { useRef, useState } from 'react';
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
  FolderArchive,
  ChevronDown,
  ChevronLeft,
  LogOut,
  X,
} from 'lucide-react';
import { useDialogFocus } from '../hooks/useDialogFocus';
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
  /** Who is signed in. Shown above Sign Out. */
  userLabel?: { name: string; role: string };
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
      { id: 'evidence', label: 'Company Evidence', icon: FolderArchive },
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
  userLabel,
}: SidebarProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  useDialogFocus(mobileOpen, onCloseMobile, drawerRef);

  // Groups the user has folded. The group holding the active page is never hidden.
  const [foldedGroups, setFoldedGroups] = useState<string[]>([]);
  const toggleGroup = (id: string) =>
    setFoldedGroups((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]));

  const renderNavContent = (isCompact: boolean, isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full bg-gradient-to-b from-sidebar-from to-sidebar-to text-white select-none">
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
            <img src="/logo.svg" alt="" className="w-5 h-5 object-contain" />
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

        {isMobileDrawer && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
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
                  className="group/heading w-full flex items-center justify-between px-2.5 pb-1.5 text-[10.5px] font-semibold tracking-[0.08em] uppercase text-blue-50 hover:text-white transition-colors rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
                          aria-label={
                            isCompact ? (countLabel !== null ? `${item.label}, ${countLabel}` : item.label) : undefined
                          }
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
                                  ? 'bg-rose-600 text-white'
                                  : 'text-blue-50'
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

      {/* Footer: Sign Out */}
      <div className="px-2.5 py-2 border-t border-white/15 shrink-0 space-y-1">
        {userLabel && !isCompact && (
          <div className="px-2.5 pb-1 min-w-0">
            <p className="text-[13px] font-semibold text-white truncate">{userLabel.name}</p>
            <p className="text-[11.5px] text-blue-100 truncate">{userLabel.role}</p>
          </div>
        )}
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
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop & Tablet Locked Sidebar */}
      <div className="relative hidden sm:block shrink-0 h-screen">
        <aside
          id="primary-sidebar"
          aria-label="Primary Sidebar"
          className={`h-full overflow-hidden border-r border-[#1E40AF] transition-[width] duration-200 ${
            collapsed ? 'w-[64px]' : 'w-[240px]'
          }`}
        >
          {renderNavContent(collapsed, false)}
        </aside>

        {/* The only collapse / expand control: always on the sidebar edge, level with the logo */}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          aria-controls="primary-sidebar"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute top-3.5 -right-3.5 z-40 w-7 h-7 inline-flex items-center justify-center rounded-full bg-white text-[#2563EB] border border-[#DBEAFE] shadow-[0_2px_8px_rgba(15,23,42,0.18)] hover:bg-[#2563EB] hover:text-white hover:border-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
        >
          <ChevronLeft
            className={`w-4 h-4 transition-transform duration-200 ${collapsed ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* Mobile Slide-Over Drawer (< 640px) */}
      {mobileOpen && (
        <div
          ref={drawerRef}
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


