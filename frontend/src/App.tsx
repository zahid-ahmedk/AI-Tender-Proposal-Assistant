import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileSearch, Plus } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VIEW_LABELS } from './components/TopBar';
import type {
  AnswerLibraryEntry,
  AppView,
  RequirementItem,
  RiskDetectionRule,
  TenderRecord,
  UploadRfpInput,
} from './types/tender';
import {
  INITIAL_LIBRARY_ENTRIES,
  INITIAL_RISK_RULES,
  INITIAL_TENDERS,
  TEAM_MEMBERS,
} from './data/seedData';
import { analyzeRfpText, rescanRequirement } from './utils/rfpAnalyzer';
import {
  buildComplianceMatrixCsv,
  calculatePortfolioMetrics,
} from './utils/tenderMetrics';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OverviewView } from './components/OverviewView';
import { UploadRfpModal } from './components/UploadRfpModal';
import { Button } from './components/ui/Button';
import { EmptyState } from './components/ui/EmptyState';
import { ToastViewport, type ToastItem, type ToastTone } from './components/Toast';
import { ConfirmDeleteTenderModal } from './components/ConfirmDeleteTenderModal';
import { removeTenderById } from './utils/tenderActions';
import { useDebouncedLocalStorage } from './hooks/useDebouncedLocalStorage';

// Pages other than the landing Overview load on demand, then are warmed up shortly after start.
const importAnalyzer = () => import('./components/DocumentAnalyzerView');
const DocumentAnalyzerView = lazy(() => importAnalyzer().then((m) => ({ default: m.DocumentAnalyzerView })));
const importMatrix = () => import('./components/ComplianceMatrixView');
const ComplianceMatrixView = lazy(() => importMatrix().then((m) => ({ default: m.ComplianceMatrixView })));
const importLibrary = () => import('./components/AnswerLibraryView');
const AnswerLibraryView = lazy(() => importLibrary().then((m) => ({ default: m.AnswerLibraryView })));
const importTeam = () => import('./components/TeamRulesView');
const TeamRulesView = lazy(() => importTeam().then((m) => ({ default: m.TeamRulesView })));
const importClarifications = () => import('./components/ClarificationsView');
const ClarificationsView = lazy(() => importClarifications().then((m) => ({ default: m.ClarificationsView })));
const importRegister = () => import('./components/TenderRegisterView');
const TenderRegisterView = lazy(() => importRegister().then((m) => ({ default: m.TenderRegisterView })));
const importDeadlines = () => import('./components/DeadlinesView');
const DeadlinesView = lazy(() => importDeadlines().then((m) => ({ default: m.DeadlinesView })));
const importChecklist = () => import('./components/DocumentChecklistView');
const DocumentChecklistView = lazy(() => importChecklist().then((m) => ({ default: m.DocumentChecklistView })));
/** These pages have no visible <h1> of their own, so App supplies a screen-reader-only one. */
const VIEWS_WITHOUT_OWN_H1 = new Set<AppView>(['register', 'analyzer', 'checklist', 'clarifications', 'deadlines']);

const PAGE_PRELOADERS = [
  importAnalyzer,
  importMatrix,
  importLibrary,
  importTeam,
  importClarifications,
  importRegister,
  importDeadlines,
  importChecklist,
];

function ViewFallback() {
  return (
    <div role="status" aria-live="polite" className="space-y-4 animate-pulse">
      <span className="sr-only">Loading…</span>
      <div className="h-7 w-56 bg-[#E2E8F0] rounded-md" />
      <div className="h-4 w-80 max-w-full bg-[#E2E8F0] rounded-md" />
      <div className="h-64 bg-white border border-[#E2E8F0] rounded-[8px]" />
    </div>
  );
}

const STORAGE_KEYS = {
  tenders: 'tenderiq_tenders_v3',
  library: 'tenderiq_library_v2',
  rules: 'tenderiq_rules_v3',
};

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export default function App({ onSignOut }: { onSignOut?: () => void }) {
  const [tenders, setTenders] = useState<TenderRecord[]>(() =>
    readStored(STORAGE_KEYS.tenders, INITIAL_TENDERS)
  );
  const [libraryEntries, setLibraryEntries] = useState<AnswerLibraryEntry[]>(() =>
    readStored(STORAGE_KEYS.library, INITIAL_LIBRARY_ENTRIES)
  );
  const [riskRules, setRiskRules] = useState<RiskDetectionRule[]>(() =>
    readStored(STORAGE_KEYS.rules, INITIAL_RISK_RULES)
  );

  const [activeView, setActiveView] = useState<AppView>('overview');
  const [activeTenderId, setActiveTenderId] = useState<string>(
    () => tenders[0]?.id ?? INITIAL_TENDERS[0]?.id ?? ''
  );
  const [selectedRequirementId, setSelectedRequirementId] = useState<string | null>(
    null
  );
  const [globalSearch, setGlobalSearch] = useState('');
  // Tablet widths (640-1023px) start with the icon rail so content keeps its room.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 640px) and (max-width: 1023px)').matches
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [tenderPendingDeletion, setTenderPendingDeletion] = useState<TenderRecord | null>(null);
  const [storageFull, setStorageFull] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);
  const mainRef = useRef<HTMLElement>(null);

  const pushToast = useCallback((message: string, tone: ToastTone = 'success') => {
    toastId.current += 1;
    const id = toastId.current;
    // Keep at most three on screen; the oldest drops off first.
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
  }, []);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // A new page should start at the top, not at the previous page's scroll position.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [activeView]);

  // Each page gets its own tab/window title so screen-reader users hear where they are.
  useEffect(() => {
    document.title = `${VIEW_LABELS[activeView]} · TenderIQ`;
  }, [activeView]);

  // Persist workspace state (debounced; flushed when the tab is hidden or closed)
  useDebouncedLocalStorage(STORAGE_KEYS.tenders, tenders, (ok) => setStorageFull(!ok));
  useDebouncedLocalStorage(STORAGE_KEYS.library, libraryEntries);
  useDebouncedLocalStorage(STORAGE_KEYS.rules, riskRules);

  // Warm the other pages once the app is idle so navigation doesn't wait on the network.
  useEffect(() => {
    const timer = window.setTimeout(() => PAGE_PRELOADERS.forEach((load) => load().catch(() => {})), 2500);
    return () => window.clearTimeout(timer);
  }, []);

  const activeTender = useMemo(
    () => tenders.find((t) => t.id === activeTenderId) ?? tenders[0],
    [tenders, activeTenderId]
  );

  const portfolioMetrics = useMemo(
    () => calculatePortfolioMetrics(tenders),
    [tenders]
  );

  const handleInspectTender = (tenderId: string, reqId?: string) => {
    setActiveTenderId(tenderId);
    setSelectedRequirementId(reqId ?? null);
    setActiveView('analyzer');
  };

  const handleUpdateRequirement = (
    tenderId: string,
    reqId: string,
    patch: Partial<RequirementItem>
  ) => {
    setTenders((prev) =>
      prev.map((tender) => {
        if (tender.id !== tenderId) return tender;
        return {
          ...tender,
          requirements: tender.requirements.map((req) =>
            req.id === reqId
              ? { ...req, ...patch, ...(patch.status !== undefined ? { statusSetByHuman: true } : {}) }
              : req
          ),
        };
      })
    );
  };

  const handleBulkUpdateRequirements = (
    pairs: Array<{ tenderId: string; reqId: string }>,
    patch: Partial<RequirementItem>
  ) => {
    const keySet = new Set(pairs.map((p) => `${p.tenderId}::${p.reqId}`));
    setTenders((prev) =>
      prev.map((tender) => ({
        ...tender,
        requirements: tender.requirements.map((req) => {
          if (!keySet.has(`${tender.id}::${req.id}`)) return req;
          const cleanPatch: Partial<RequirementItem> = { ...patch };
          if (cleanPatch.responseApproved === undefined) {
            delete cleanPatch.responseApproved;
          }
          return {
            ...req,
            ...cleanPatch,
            ...(cleanPatch.status !== undefined ? { statusSetByHuman: true } : {}),
          };
        }),
      }))
    );
  };

  const handleUpdateTender = (tenderId: string, patch: Partial<TenderRecord>) => {
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? { ...t, ...patch } : t)));
  };

  const handleRequestDeleteTender = (tenderId: string) => {
    setTenderPendingDeletion(tenders.find((t) => t.id === tenderId) ?? null);
  };

  const handleConfirmDeleteTender = () => {
    if (!tenderPendingDeletion) return;
    const deletedTitle = tenderPendingDeletion.title;
    const result = removeTenderById(tenders, tenderPendingDeletion.id, activeTenderId);
    setTenders(result.tenders);
    setActiveTenderId(result.activeTenderId);
    setSelectedRequirementId(null);
    setTenderPendingDeletion(null);
    pushToast(`Deleted "${deletedTitle}"`, 'info');
  };

  const handleSubmitNewRfp = (input: UploadRfpInput) => {
    const newTender = analyzeRfpText(input, riskRules);
    setTenders((prev) => [newTender, ...prev]);
    setActiveTenderId(newTender.id);
    setSelectedRequirementId(newTender.requirements[0]?.id ?? null);
    setActiveView('analyzer');
    pushToast(
      `Analyzed "${newTender.title}": ${newTender.requirements.length} requirements extracted`
    );
  };

  const rescanTenderById = (tender: TenderRecord): TenderRecord => ({
    ...tender,
    requirements: tender.requirements.map((req) => rescanRequirement(req, riskRules)),
  });

  const handleRescanTender = (tenderId: string) => {
    setTenders((prev) =>
      prev.map((t) => (t.id === tenderId ? rescanTenderById(t) : t))
    );
  };

  const handleRescanAllTenders = () => {
    setTenders((prev) => prev.map((t) => rescanTenderById(t)));
    pushToast('Risk rules applied to all tenders');
  };

  const triggerCsvDownload = (csvContent: string, fileName: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast(`Exported ${fileName}`);
  };

  const handleExportTenderCsv = (tender: TenderRecord) => {
    const rows = tender.requirements.map((requirement) => ({
      refNumber: tender.refNumber,
      tenderTitle: tender.title,
      requirement,
      ownerName:
        TEAM_MEMBERS.find((m) => m.id === requirement.ownerId)?.name ?? 'Unassigned',
    }));
    const csv = buildComplianceMatrixCsv(rows);
    triggerCsvDownload(csv, `${tender.refNumber}-compliance-matrix.csv`);
  };

  const handleExportMatrixCsv = (
    rows: Array<{
      tenderTitle: string;
      refNumber: string;
      requirement: RequirementItem;
      ownerName: string;
    }>
  ) => {
    const csv = buildComplianceMatrixCsv(rows);
    triggerCsvDownload(csv, 'tenderiq-compliance-matrix.csv');
  };

  const handleAddLibraryEntry = (
    entry: Omit<AnswerLibraryEntry, 'id' | 'lastVerified' | 'usageCount'>
  ) => {
    const today = new Date().toISOString().slice(0, 10);
    const created: AnswerLibraryEntry = {
      ...entry,
      id: `lib-${Date.now().toString(36)}`,
      lastVerified: today,
      usageCount: 0,
    };
    setLibraryEntries((prev) => [created, ...prev]);
  };

  const handleDeleteLibraryEntry = (id: string) => {
    setLibraryEntries((prev) => prev.filter((e) => e.id !== id));
  };

  const handleUseLibraryEntry = (id: string) => {
    setLibraryEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, usageCount: e.usageCount + 1 } : e))
    );
  };

  const handleToggleRule = (ruleId: string) => {
    setRiskRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
    );
  };

  return (
    <div className="h-screen w-full flex bg-[#F8FAFC] text-[#0F172A] overflow-hidden">
      <a
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-[6px] focus:bg-white focus:px-4 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-[#1D4ED8] focus:shadow-lg focus:ring-2 focus:ring-[#2563EB]"
      >
        Skip to main content
      </a>
      <Sidebar
        activeView={activeView}
        onSelectView={(view) => setActiveView(view)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        highRiskCount={portfolioMetrics.totalHighRiskFlags}
        activeTendersCount={portfolioMetrics.activeTendersCount}
        onSignOut={onSignOut}
      />

      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        <TopBar
          activeView={activeView}
          activeTenderTitle={activeTender?.title}
          searchQuery={globalSearch}
          onSearchChange={setGlobalSearch}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenUploadModal={() => setUploadModalOpen(true)}
        />

        {storageFull && (
          <div
            role="alert"
            className="px-4 sm:px-6 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] text-[13px] text-[#92400E]"
          >
            Browser storage is full, so recent changes will be lost when you reload. Delete tenders
            you no longer need (Overview or Tender Register) to free space.
          </div>
        )}

        <main id="main-content" ref={mainRef} tabIndex={-1} className="flex-1 min-w-0 overflow-y-auto focus:outline-none">
          <div key={activeView} className="tiq-view-in p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
            {VIEWS_WITHOUT_OWN_H1.has(activeView) && <h1 className="sr-only">{VIEW_LABELS[activeView]}</h1>}
            <ErrorBoundary variant="view">
            <Suspense fallback={<ViewFallback />}>
            {activeView === 'overview' && (
              <OverviewView
                tenders={tenders}
                teamMembers={TEAM_MEMBERS}
                globalSearch={globalSearch}
                onInspectTender={handleInspectTender}
                onOpenUploadModal={() => setUploadModalOpen(true)}
                onViewAllEscalations={() => setActiveView('matrix')}
                onDeleteTender={handleRequestDeleteTender}
              />
            )}

            {activeView === 'analyzer' &&
              (activeTender ? (
                <DocumentAnalyzerView
                  tenders={tenders}
                  activeTender={activeTender}
                  selectedRequirementId={selectedRequirementId}
                  teamMembers={TEAM_MEMBERS}
                  libraryEntries={libraryEntries}
                  onSelectTender={(id) => {
                    setActiveTenderId(id);
                    setSelectedRequirementId(null);
                  }}
                  onSelectRequirement={setSelectedRequirementId}
                  onUpdateRequirement={handleUpdateRequirement}
                  onRescanTender={handleRescanTender}
                  onExportTenderCsv={handleExportTenderCsv}
                  onUseLibraryEntry={handleUseLibraryEntry}
                />
              ) : (
                <EmptyState
                  size="page"
                  icon={FileSearch}
                  title="No RFP documents uploaded yet"
                  description="Upload a tender package (PDF, DOCX or XLSX) to extract requirements and flag risks."
                  action={
                    <Button onClick={() => setUploadModalOpen(true)}>
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>Upload RFP</span>
                    </Button>
                  }
                />
              ))}

            {activeView === 'matrix' && (
              <ComplianceMatrixView
                tenders={tenders}
                teamMembers={TEAM_MEMBERS}
                globalSearch={globalSearch}
                onUpdateRequirement={handleUpdateRequirement}
                onBulkUpdateRequirements={handleBulkUpdateRequirements}
                onInspectClause={handleInspectTender}
                onExportCsv={handleExportMatrixCsv}
              />
            )}

            {activeView === 'checklist' && (
              <DocumentChecklistView
                tenders={tenders}
                activeTender={activeTender}
                teamMembers={TEAM_MEMBERS}
                onSelectTender={(id) => setActiveTenderId(id)}
                onUpdateTender={handleUpdateTender}
                onInspectClause={handleInspectTender}
                onOpenUploadModal={() => setUploadModalOpen(true)}
              />
            )}

            {activeView === 'clarifications' && (
              <ClarificationsView
                tenders={tenders}
                activeTender={activeTender}
                teamMembers={TEAM_MEMBERS}
                onSelectTender={(id) => setActiveTenderId(id)}
                onUpdateTender={handleUpdateTender}
                onInspectClause={handleInspectTender}
                onOpenUploadModal={() => setUploadModalOpen(true)}
                onExportCsv={triggerCsvDownload}
              />
            )}

            {activeView === 'deadlines' && (
              <DeadlinesView
                tenders={tenders}
                activeTender={activeTender}
                onSelectTender={(id) => setActiveTenderId(id)}
                onUpdateTender={handleUpdateTender}
                onInspectClause={handleInspectTender}
                onOpenUploadModal={() => setUploadModalOpen(true)}
              />
            )}

            {activeView === 'register' && (
              <TenderRegisterView
                tenders={tenders}
                activeTender={activeTender}
                teamMembers={TEAM_MEMBERS}
                onSelectTender={(id) => setActiveTenderId(id)}
                onUpdateTender={handleUpdateTender}
                onInspectClause={handleInspectTender}
                onOpenUploadModal={() => setUploadModalOpen(true)}
                onExportCsv={triggerCsvDownload}
                onDeleteTender={handleRequestDeleteTender}
              />
            )}

            {activeView === 'library' && (
              <AnswerLibraryView
                entries={libraryEntries}
                teamMembers={TEAM_MEMBERS}
                globalSearch={globalSearch}
                onAddEntry={handleAddLibraryEntry}
                onDeleteEntry={handleDeleteLibraryEntry}
              />
            )}

            {activeView === 'team' && (
              <TeamRulesView
                tenders={tenders}
                teamMembers={TEAM_MEMBERS}
                riskRules={riskRules}
                onToggleRule={handleToggleRule}
                onRescanAll={handleRescanAllTenders}
              />
            )}
            </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>

      <ConfirmDeleteTenderModal
        tender={tenderPendingDeletion}
        onCancel={() => setTenderPendingDeletion(null)}
        onConfirm={handleConfirmDeleteTender}
      />

      <UploadRfpModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onSubmitRfp={handleSubmitNewRfp}
      />

      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
