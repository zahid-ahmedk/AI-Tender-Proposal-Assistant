import React, { useEffect, useMemo, useState } from 'react';
import { FileSearch, Plus } from 'lucide-react';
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
import { DocumentAnalyzerView } from './components/DocumentAnalyzerView';
import { ComplianceMatrixView } from './components/ComplianceMatrixView';
import { AnswerLibraryView } from './components/AnswerLibraryView';
import { TeamRulesView } from './components/TeamRulesView';
import { ClarificationsView } from './components/ClarificationsView';
import { TenderRegisterView } from './components/TenderRegisterView';
import { DeadlinesView } from './components/DeadlinesView';
import { DocumentChecklistView } from './components/DocumentChecklistView';
import { UploadRfpModal } from './components/UploadRfpModal';
import { ConfirmDeleteTenderModal } from './components/ConfirmDeleteTenderModal';
import { removeTenderById } from './utils/tenderActions';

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [tenderPendingDeletion, setTenderPendingDeletion] = useState<TenderRecord | null>(null);
  const [storageFull, setStorageFull] = useState(false);

  // Sync persisted workspace state
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.tenders, JSON.stringify(tenders));
      setStorageFull(false);
    } catch {
      // Browser storage is full or blocked: tell the user instead of losing data silently.
      setStorageFull(true);
    }
  }, [tenders]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.library,
        JSON.stringify(libraryEntries)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [libraryEntries]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.rules, JSON.stringify(riskRules));
    } catch {
      // Ignore storage quota errors
    }
  }, [riskRules]);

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
    const result = removeTenderById(tenders, tenderPendingDeletion.id, activeTenderId);
    setTenders(result.tenders);
    setActiveTenderId(result.activeTenderId);
    setSelectedRequirementId(null);
    setTenderPendingDeletion(null);
  };

  const handleSubmitNewRfp = (input: UploadRfpInput) => {
    const newTender = analyzeRfpText(input, riskRules);
    setTenders((prev) => [newTender, ...prev]);
    setActiveTenderId(newTender.id);
    setSelectedRequirementId(newTender.requirements[0]?.id ?? null);
    setActiveView('analyzer');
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

        <main className="flex-1 min-w-0 overflow-y-auto">
          <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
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
                <div className="bg-white border border-[#E2E8F0] rounded-[8px] p-12 text-center max-w-lg mx-auto mt-8">
                  <FileSearch
                    className="w-9 h-9 text-[#94A3B8] mx-auto mb-3"
                    aria-hidden="true"
                  />
                  <h2 className="text-[16px] font-semibold text-[#0F172A]">
                    No RFP documents uploaded yet
                  </h2>
                  <p className="text-[13px] text-[#64748B] mt-1">
                    Upload a tender package (PDF, DOCX or XLSX) to extract requirements and flag risks.
                  </p>
                  <button
                    type="button"
                    onClick={() => setUploadModalOpen(true)}
                    className="mt-4 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[6px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[13px] font-medium transition-colors"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Upload RFP</span>
                  </button>
                </div>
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
    </div>
  );
}
