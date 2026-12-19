import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileSearch, Plus } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VIEW_LABELS } from './components/TopBar';
import type {
  AnswerLibraryEntry,
  AppView,
  ChecklistItem,
  Clarification,
  Milestone,
  SignOff,
  ReferencedDocument,
  RequirementItem,
  RiskDetectionRule,
  TeamMember,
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
import { usersApi } from './api/auth';
import { canEdit, canManage, ROLE_LABELS, toTeamMembers, type AuthUser } from './api/team';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OverviewView } from './components/OverviewView';
import { UploadRfpModal } from './components/UploadRfpModal';
import { Button } from './components/ui/Button';
import { EmptyState } from './components/ui/EmptyState';
import { ToastViewport, type ToastItem, type ToastTone } from './components/Toast';
import { ConfirmDeleteTenderModal } from './components/ConfirmDeleteTenderModal';
import { StatusCommentModal } from './components/StatusCommentModal';
import { removeTenderById } from './utils/tenderActions';
import { useDebouncedLocalStorage } from './hooks/useDebouncedLocalStorage';
import { API_ENABLED, describeApiError } from './api/client';
import { assessmentApi, checklistApi, clarificationsApi, deadlinesApi, requirementsApi, signOffApi, tendersApi, workflowApi } from './api/endpoints';
import { summariseAssessment } from './api/evidence';
import { diffChecklist, diffReferences } from './api/checklistDiff';
import { diffClarifications, diffMilestones } from './api/workflowDiff';
import { isUuid, statusChangeNeedsComment, toRequirementItem, toRequirementUpdate } from './api/adapters';
import {
  loadAllTenders,
  loadTenderRecord,
  runAnalysis,
  runAssessment,
  runUploadPipeline,
  type PipelineProgress,
} from './api/tenderLoader';

// Pages other than the landing Overview load on demand, then are warmed up shortly after start.
const importAnalyzer = () => import('./components/DocumentAnalyzerView');
const DocumentAnalyzerView = lazy(() => importAnalyzer().then((m) => ({ default: m.DocumentAnalyzerView })));
const importMatrix = () => import('./components/ComplianceMatrixView');
const ComplianceMatrixView = lazy(() => importMatrix().then((m) => ({ default: m.ComplianceMatrixView })));
const importEvidence = () => import('./components/EvidenceLibraryView');
const EvidenceLibraryView = lazy(() => importEvidence().then((m) => ({ default: m.EvidenceLibraryView })));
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
  importEvidence,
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

export default function App({ onSignOut, currentUser }: { onSignOut?: () => void; currentUser?: AuthUser }) {
  // The team: people from the server when signed in for real, otherwise the demo team.
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(TEAM_MEMBERS);
  // Without a signed-in user (demo mode) nothing is restricted. The server enforces roles either way.
  const mayEdit = !currentUser || canEdit(currentUser.role);
  const mayManage = !currentUser || canManage(currentUser.role);

  // API mode (VITE_API_URL set): tenders come from the backend. Otherwise seed data + localStorage as before.
  const [tenders, setTenders] = useState<TenderRecord[]>(() =>
    API_ENABLED ? [] : readStored(STORAGE_KEYS.tenders, INITIAL_TENDERS)
  );
  const [apiStatus, setApiStatus] = useState<'loading' | 'ready' | 'error'>(API_ENABLED ? 'loading' : 'ready');
  const [apiError, setApiError] = useState('');
  const [pipeline, setPipeline] = useState<{ title: string; progress: PipelineProgress } | null>(null);
  const localOnlyWarned = useRef(false);
  const [libraryEntries, setLibraryEntries] = useState<AnswerLibraryEntry[]>(() =>
    readStored(STORAGE_KEYS.library, INITIAL_LIBRARY_ENTRIES)
  );
  const [riskRules, setRiskRules] = useState<RiskDetectionRule[]>(() =>
    readStored(STORAGE_KEYS.rules, INITIAL_RISK_RULES)
  );

  const [activeView, setActiveView] = useState<AppView>('overview');
  const [activeTenderId, setActiveTenderId] = useState<string>(
    () => (API_ENABLED ? '' : tenders[0]?.id ?? INITIAL_TENDERS[0]?.id ?? '')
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
  /** A "mark compliant" change waiting for the reviewer's comment (API mode). */
  const [pendingComment, setPendingComment] = useState<{
    pairs: Array<{ tenderId: string; reqId: string }>;
    patch: Partial<RequirementItem>;
  } | null>(null);
  /** The tender whose requirements are being checked against company evidence, with the job's progress. */
  const [assessing, setAssessing] = useState<{ tenderId: string; percent: number } | null>(null);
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
  const currentUserId = currentUser?.id;
  const refreshTeam = useCallback(async () => {
    if (!API_ENABLED || !currentUserId) return;
    try {
      const { items } = await usersApi.list();
      setTeamMembers(toTeamMembers(items, currentUserId));
    } catch (error) {
      pushToast(describeApiError(error), 'error');
    }
  }, [currentUserId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void refreshTeam();
  }, [refreshTeam]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [activeView]);

  // Each page gets its own tab/window title so screen-reader users hear where they are.
  useEffect(() => {
    document.title = `${VIEW_LABELS[activeView]} · TenderIQ`;
  }, [activeView]);

  // Persist workspace state (debounced; flushed when the tab is hidden or closed)
  useDebouncedLocalStorage(STORAGE_KEYS.tenders, tenders, (ok) => setStorageFull(!ok), 400, !API_ENABLED);
  useDebouncedLocalStorage(STORAGE_KEYS.library, libraryEntries);
  useDebouncedLocalStorage(STORAGE_KEYS.rules, riskRules);

  // Warm the other pages once the app is idle so navigation doesn't wait on the network.
  useEffect(() => {
    const timer = window.setTimeout(() => PAGE_PRELOADERS.forEach((load) => load().catch(() => {})), 2500);
    return () => window.clearTimeout(timer);
  }, []);

  const refreshTenders = useCallback(async (focusId?: string) => {
    try {
      const list = await loadAllTenders();
      setTenders(list);
      setActiveTenderId((prev) => focusId ?? (list.some((t) => t.id === prev) ? prev : list[0]?.id ?? ''));
      setApiStatus('ready');
      setApiError('');
    } catch (error) {
      setApiStatus('error');
      setApiError(describeApiError(error));
    }
  }, []);

  useEffect(() => {
    if (API_ENABLED) void refreshTenders();
  }, [refreshTenders]);

  /** Re-read one tender from the server and swap it into the list. */
  const reloadTender = useCallback(async (tenderId: string) => {
    try {
      const fresh = await loadTenderRecord(tenderId);
      setTenders((prev) => prev.map((t) => (t.id === tenderId ? fresh : t)));
    } catch (error) {
      pushToast(describeApiError(error), 'error');
    }
  }, [pushToast]);

  /** The server cannot store some edits yet. Tell the person once per session instead of failing silently. */
  const warnSessionOnly = useCallback((what: string) => {
    if (localOnlyWarned.current) return;
    localOnlyWarned.current = true;
    pushToast(`${what} is not saved to the server yet. It will be lost when you reload.`, 'info');
  }, [pushToast]);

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
    patch: Partial<RequirementItem>,
    comment?: string
  ) => {
    if (API_ENABLED && comment === undefined) {
      const current = tenders.find((t) => t.id === tenderId)?.requirements.find((r) => r.id === reqId);
      if (current && statusChangeNeedsComment(current, patch)) {
        setPendingComment({ pairs: [{ tenderId, reqId }], patch });
        return;
      }
    }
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
    if (API_ENABLED) {
      void syncRequirement(tenderId, reqId, patch, comment).then((message) => {
        if (message) pushToast(message, 'error');
      });
    }
  };

  /** Save one requirement edit to the server. Returns an error message, or null on success. */
  const syncRequirement = async (
    tenderId: string,
    reqId: string,
    patch: Partial<RequirementItem>,
    comment?: string
  ): Promise<string | null> => {
    const { body, skipped } = toRequirementUpdate(patch, comment);
    if (skipped.includes('ownerId')) warnSessionOnly('Assigning an owner');
    if (Object.keys(body).length === 0) return null;
    try {
      const saved = toRequirementItem(await requirementsApi.update(reqId, body));
      setTenders((prev) =>
        prev.map((t) =>
          t.id === tenderId
            ? { ...t, requirements: t.requirements.map((r) => (r.id === reqId ? { ...saved, ownerId: skipped.includes('ownerId') ? (patch.ownerId ?? '') : saved.ownerId } : r)) }
            : t
        )
      );
      return null;
    } catch (error) {
      void reloadTender(tenderId); // drop the optimistic change the server refused
      return describeApiError(error);
    }
  };

  const handleBulkUpdateRequirements = (
    pairs: Array<{ tenderId: string; reqId: string }>,
    patch: Partial<RequirementItem>,
    comment?: string
  ) => {
    if (API_ENABLED && comment === undefined) {
      const needs = pairs.some((p) => {
        const current = tenders.find((t) => t.id === p.tenderId)?.requirements.find((r) => r.id === p.reqId);
        return current ? statusChangeNeedsComment(current, patch) : false;
      });
      if (needs) {
        setPendingComment({ pairs, patch });
        return;
      }
    }
    const keySet = new Set(pairs.map((p) => `${p.tenderId}::${p.reqId}`));
    if (API_ENABLED) {
      pairs.forEach((p) => {
        setTenders((prev) =>
          prev.map((t) =>
            t.id !== p.tenderId
              ? t
              : { ...t, requirements: t.requirements.map((r) => (r.id === p.reqId ? { ...r, ...patch, ...(patch.status !== undefined ? { statusSetByHuman: true } : {}) } : r)) }
          )
        );
      });
      void Promise.all(pairs.map((p) => syncRequirement(p.tenderId, p.reqId, patch, comment))).then((results) => {
        const failures = results.filter((m): m is string => m !== null);
        if (failures.length > 0) {
          pushToast(`${failures.length} of ${pairs.length} changes were not saved: ${failures[0]}`, 'error');
        }
      });
      return;
    }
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

  /** Save checklist edits (status, owner, note, add, remove) to the server, one call per changed item. */
  const syncChecklist = async (tenderId: string, before: ChecklistItem[], after: ChecklistItem[]) => {
    const changes = diffChecklist(before, after);
    if (changes.ownerNotSaved) warnSessionOnly('Assigning an owner');
    let failure: string | null = null;
    const remember = (error: unknown) => {
      failure = failure ?? describeApiError(error);
    };
    await Promise.all([
      ...changes.updates.map((u) => checklistApi.update(u.id, u.body).catch(remember)),
      ...changes.removedIds.map((id) => checklistApi.remove(id).catch(remember)),
      ...changes.added.map((item) =>
        checklistApi
          .create(tenderId, { name: item.name, group: item.group })
          .then(() => undefined)
          .catch(remember)
      ),
    ]);
    if (failure) pushToast(failure, 'error');
    // Re-read so locally created items get their real server ids, and refused edits are dropped from the screen.
    if (failure || changes.added.length > 0) await reloadTender(tenderId);
  };

  const syncReferences = async (tenderId: string, before: ReferencedDocument[], after: ReferencedDocument[]) => {
    const toggled = diffReferences(before, after);
    const results = await Promise.allSettled(toggled.map((t) => checklistApi.updateReference(t.id, { resolved: t.resolved })));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) {
      pushToast(describeApiError(failed.reason), 'error');
      await reloadTender(tenderId);
    }
  };

  /** Run the server calls for one edit. Any failure is shown once and the screen is reloaded from the server. */
  const runSaves = async (tenderId: string, calls: Array<Promise<unknown>>, alwaysReload = false) => {
    const results = await Promise.allSettled(calls);
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) pushToast(describeApiError(failed.reason), 'error');
    if (failed || alwaysReload) await reloadTender(tenderId);
  };

  const syncClarifications = (tenderId: string, before: Clarification[], after: Clarification[]) => {
    const changes = diffClarifications(before, after);
    if (changes.ownerNotSaved) warnSessionOnly('Assigning an owner');
    return runSaves(
      tenderId,
      [
        ...changes.updates.map((u) => clarificationsApi.update(u.id, u.body)),
        ...changes.removedIds.map((id) => clarificationsApi.remove(id)),
        ...changes.added.map((a) => workflowApi.createClarification(tenderId, a.body)),
      ],
      changes.added.length > 0 // new items get their real id and CL-number from the server
    );
  };

  const syncMilestones = (tenderId: string, before: Milestone[], after: Milestone[]) => {
    const changes = diffMilestones(before, after);
    return runSaves(
      tenderId,
      [
        ...changes.updates.map((u) => deadlinesApi.update(u.id, u.body)),
        ...changes.removedIds.map((id) => deadlinesApi.remove(id)),
        ...changes.added.map((a) => deadlinesApi.create(tenderId, a.body)),
      ],
      changes.added.length > 0
    );
  };

  const syncSignOff = (tenderId: string, signOff: SignOff | undefined) =>
    runSaves(
      tenderId,
      [signOff ? signOffApi.create(tenderId, { note: signOff.note, openItems: signOff.openItems }) : signOffApi.revoke(tenderId)],
      true // show the server's record (who and when), not the screen's guess
    );

  const handleUpdateTender = (tenderId: string, patch: Partial<TenderRecord>) => {
    setTenders((prev) => prev.map((t) => (t.id === tenderId ? { ...t, ...patch } : t)));
    if (!API_ENABLED) return;

    // Fields the backend stores. Everything else stays on this screen only for now.
    const body: Record<string, unknown> = {};
    const serverKeys = ['title', 'issuingAuthority', 'sector', 'refNumber', 'contractValue', 'currency', 'deadlineDate', 'executiveSummary', 'winProbability'] as const;
    for (const key of serverKeys) {
      if (key in patch) body[key] = patch[key] === '' ? null : patch[key];
    }
    if ('leadOwnerId' in patch) {
      if (patch.leadOwnerId === '') body.leadOwnerId = null;
      else if (isUuid(patch.leadOwnerId)) body.leadOwnerId = patch.leadOwnerId;
      else warnSessionOnly('The lead owner');
    }
    if (patch.checklist || patch.referencedDocuments) {
      const current = tenders.find((t) => t.id === tenderId);
      if (current && patch.checklist) void syncChecklist(tenderId, current.checklist ?? [], patch.checklist);
      if (current && patch.referencedDocuments) void syncReferences(tenderId, current.referencedDocuments ?? [], patch.referencedDocuments);
    }
    if ('clarifications' in patch || 'milestones' in patch || 'signOff' in patch) {
      const current = tenders.find((t) => t.id === tenderId);
      if (current && patch.clarifications) void syncClarifications(tenderId, current.clarifications ?? [], patch.clarifications);
      if (current && patch.milestones) void syncMilestones(tenderId, current.milestones ?? [], patch.milestones);
      if (current && 'signOff' in patch) void syncSignOff(tenderId, patch.signOff);
    }

    if (Object.keys(body).length > 0) {
      tendersApi.update(tenderId, body).catch((error) => {
        pushToast(describeApiError(error), 'error');
        void reloadTender(tenderId);
      });
    }
  };

  const handleRequestDeleteTender = (tenderId: string) => {
    setTenderPendingDeletion(tenders.find((t) => t.id === tenderId) ?? null);
  };

  const handleConfirmDeleteTender = () => {
    if (!tenderPendingDeletion) return;
    const deletedTitle = tenderPendingDeletion.title;
    if (API_ENABLED) {
      // Only remove it from the screen once the server has actually deleted it.
      const id = tenderPendingDeletion.id;
      setTenderPendingDeletion(null);
      tendersApi
        .remove(id)
        .then(() => {
          const removed = removeTenderById(tenders, id, activeTenderId);
          setTenders(removed.tenders);
          setActiveTenderId(removed.activeTenderId);
          setSelectedRequirementId(null);
          pushToast(`Deleted "${deletedTitle}"`, 'info');
        })
        .catch((error) => {
          pushToast(describeApiError(error), 'error');
          void refreshTenders(); // a tender already gone on the server (404) must leave the list too
        });
      return;
    }
    const result = removeTenderById(tenders, tenderPendingDeletion.id, activeTenderId);
    setTenders(result.tenders);
    setActiveTenderId(result.activeTenderId);
    setSelectedRequirementId(null);
    setTenderPendingDeletion(null);
    pushToast(`Deleted "${deletedTitle}"`, 'info');
  };

  const handleSubmitNewRfp = (input: UploadRfpInput) => {
    if (API_ENABLED) {
      void runApiUpload(input);
      return;
    }
    const newTender = analyzeRfpText(input, riskRules);
    setTenders((prev) => [newTender, ...prev]);
    setActiveTenderId(newTender.id);
    setSelectedRequirementId(newTender.requirements[0]?.id ?? null);
    setActiveView('analyzer');
    pushToast(
      `Analyzed "${newTender.title}": ${newTender.requirements.length} requirements extracted`
    );
  };

  const runApiUpload = async (input: UploadRfpInput) => {
    const files = input.files ?? [];
    if (files.length === 0) {
      pushToast('No files were attached to upload.', 'error');
      return;
    }
    setPipeline({ title: input.title, progress: { stage: 'creating' } });
    try {
      const result = await runUploadPipeline(input, files, (progress) => setPipeline({ title: input.title, progress }));
      await refreshTenders(result.tenderId);
      setSelectedRequirementId(null);
      setActiveView('analyzer');
      pushToast(`Analyzed "${input.title}"`);
      if (result.warnings.length > 0) {
        pushToast(`${result.warnings.length} warning(s), e.g. ${result.warnings[0]}`, 'info');
      }
    } catch (error) {
      pushToast(describeApiError(error), 'error');
      await refreshTenders(); // the tender may exist on the server even though a later step failed
    } finally {
      setPipeline(null);
    }
  };

  const rescanTenderById = (tender: TenderRecord): TenderRecord => ({
    ...tender,
    requirements: tender.requirements.map((req) => rescanRequirement(req, riskRules)),
  });

  const handleRescanTender = (tenderId: string) => {
    if (API_ENABLED) {
      const title = tenders.find((t) => t.id === tenderId)?.title ?? 'Tender';
      setPipeline({ title, progress: { stage: 'analyzing', percent: 0 } });
      runAnalysis(tenderId, (progress) => setPipeline({ title, progress }))
        .then(() => reloadTender(tenderId))
        .then(() => pushToast('Analysis re-run. Your edits were kept.'))
        .catch((error) => pushToast(describeApiError(error), 'error'))
        .finally(() => setPipeline(null));
      return;
    }
    setTenders((prev) =>
      prev.map((t) => (t.id === tenderId ? rescanTenderById(t) : t))
    );
  };

  const handleRunAssessment = (tenderId: string) => {
    if (!API_ENABLED || assessing) return;
    setAssessing({ tenderId, percent: 0 });
    runAssessment(tenderId, (percent) => setAssessing({ tenderId, percent }))
      .then(() => reloadTender(tenderId))
      .then(async () => {
        try {
          const summary = await assessmentApi.latest(tenderId);
          pushToast(summariseAssessment(summary), 'success');
          for (const warning of summary.warnings.slice(0, 2)) pushToast(warning, 'info');
        } catch {
          pushToast('Assessment finished.');
        }
      })
      .catch((error) => {
        const message = describeApiError(error);
        pushToast(
          error instanceof Error && 'code' in error && (error as { code?: string }).code === 'no_evidence'
            ? `${message}. Add documents under Company Evidence first.`
            : message,
          'error'
        );
      })
      .finally(() => setAssessing(null));
  };

  const handleRescanAllTenders = () => {
    if (API_ENABLED) {
      pushToast('Risk rules are applied by the server analysis. Open a tender and choose Rescan.', 'info');
      return;
    }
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
        teamMembers.find((m) => m.id === requirement.ownerId)?.name ?? 'Unassigned',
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
    <div className="relative h-screen w-full flex bg-[#F8FAFC] text-[#0F172A] overflow-hidden">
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
        userLabel={currentUser ? { name: currentUser.fullName, role: ROLE_LABELS[currentUser.role] } : undefined}
      />

      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        <TopBar
          activeView={activeView}
          activeTenderTitle={activeTender?.title}
          searchQuery={globalSearch}
          onSearchChange={setGlobalSearch}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenUploadModal={() => setUploadModalOpen(true)}
          canUpload={mayManage}
        />

        {!mayEdit && (
          <div role="status" className="px-4 sm:px-6 py-2 bg-[#F1F5F9] border-b border-[#E2E8F0] text-[13px] text-[#475569]">
            You have read-only access. Ask an administrator if you need to make changes.
          </div>
        )}

        {API_ENABLED && apiStatus === 'loading' && (
          <div role="status" className="px-4 sm:px-6 py-2.5 bg-[#EFF6FF] border-b border-[#BFDBFE] text-[13px] text-[#1E40AF]">
            Loading tenders from the server…
          </div>
        )}
        {API_ENABLED && apiStatus === 'error' && (
          <div role="alert" className="px-4 sm:px-6 py-2.5 bg-[#FEF2F2] border-b border-[#FECACA] text-[13px] text-[#991B1B] flex items-center gap-3">
            <span>{apiError || 'Cannot reach the server.'}</span>
            <button type="button" onClick={() => { setApiStatus('loading'); void refreshTenders(); }} className="font-semibold underline">
              Try again
            </button>
          </div>
        )}
        {pipeline && (
          <div role="status" aria-live="polite" className="px-4 sm:px-6 py-2.5 bg-[#EFF6FF] border-b border-[#BFDBFE] text-[13px] text-[#1E40AF]">
            <strong className="font-semibold">{pipeline.title}:</strong>{' '}
            {{
              creating: 'creating the tender…',
              uploading: 'uploading files…',
              reading: 'reading the documents…',
              analyzing: 'extracting requirements…',
              loading: 'loading results…',
            }[pipeline.progress.stage]}
            {pipeline.progress.percent !== undefined && pipeline.progress.stage === 'analyzing' ? ` ${pipeline.progress.percent}%` : ''}
          </div>
        )}

        {storageFull && (
          <div
            role="alert"
            className="px-4 sm:px-6 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] text-[13px] text-[#92400E]"
          >
            Browser storage is full, so recent changes will be lost when you reload. Delete tenders
            you no longer need (Overview or Tender Register) to free space.
          </div>
        )}

        {/* relative: keeps absolutely positioned screen-reader labels (sr-only) inside this scroll area instead of stretching the whole page */}
        <main id="main-content" ref={mainRef} tabIndex={-1} className="relative flex-1 min-w-0 overflow-y-auto focus:outline-none">
          <div key={activeView} className="tiq-view-in p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
            {VIEWS_WITHOUT_OWN_H1.has(activeView) && <h1 className="sr-only">{VIEW_LABELS[activeView]}</h1>}
            <ErrorBoundary variant="view">
            <Suspense fallback={<ViewFallback />}>
            {activeView === 'overview' && (
              <OverviewView
                tenders={tenders}
                teamMembers={teamMembers}
                globalSearch={globalSearch}
                onInspectTender={handleInspectTender}
                onOpenUploadModal={() => setUploadModalOpen(true)}
                onViewAllEscalations={() => setActiveView('matrix')}
                onDeleteTender={handleRequestDeleteTender}
                canManage={mayManage}
              />
            )}

            {activeView === 'analyzer' &&
              (activeTender ? (
                <DocumentAnalyzerView
                  tenders={tenders}
                  activeTender={activeTender}
                  selectedRequirementId={selectedRequirementId}
                  teamMembers={teamMembers}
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
                teamMembers={teamMembers}
                globalSearch={globalSearch}
                onUpdateRequirement={handleUpdateRequirement}
                onBulkUpdateRequirements={handleBulkUpdateRequirements}
                onInspectClause={handleInspectTender}
                onExportCsv={handleExportMatrixCsv}
                canAssess={API_ENABLED && mayManage}
                assessing={assessing}
                onRunAssessment={handleRunAssessment}
                onOpenEvidence={() => setActiveView('evidence')}
              />
            )}

            {activeView === 'checklist' && (
              <DocumentChecklistView
                tenders={tenders}
                activeTender={activeTender}
                teamMembers={teamMembers}
                onSelectTender={(id) => setActiveTenderId(id)}
                onUpdateTender={handleUpdateTender}
                onInspectClause={handleInspectTender}
                onOpenUploadModal={() => setUploadModalOpen(true)}
                onRedetect={API_ENABLED ? handleRescanTender : undefined}
              />
            )}

            {activeView === 'clarifications' && (
              <ClarificationsView
                tenders={tenders}
                activeTender={activeTender}
                teamMembers={teamMembers}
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
                teamMembers={teamMembers}
                onSelectTender={(id) => setActiveTenderId(id)}
                onUpdateTender={handleUpdateTender}
                onInspectClause={handleInspectTender}
                onOpenUploadModal={() => setUploadModalOpen(true)}
                onExportCsv={triggerCsvDownload}
                onDeleteTender={handleRequestDeleteTender}
                canManage={mayManage}
                currentUserId={currentUser?.id}
              />
            )}

            {activeView === 'evidence' && (
              <EvidenceLibraryView canManage={mayManage} onNotify={pushToast} onOpenMatrix={() => setActiveView('matrix')} />
            )}

            {activeView === 'library' && (
              <AnswerLibraryView
                entries={libraryEntries}
                teamMembers={teamMembers}
                globalSearch={globalSearch}
                onAddEntry={handleAddLibraryEntry}
                onDeleteEntry={handleDeleteLibraryEntry}
              />
            )}

            {activeView === 'team' && (
              <TeamRulesView
                tenders={tenders}
                teamMembers={teamMembers}
                riskRules={riskRules}
                onToggleRule={handleToggleRule}
                onRescanAll={handleRescanAllTenders}
                currentUser={currentUser}
                onUsersChanged={refreshTeam}
              />
            )}
            </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>

      <StatusCommentModal
        count={pendingComment ? pendingComment.pairs.length : null}
        onCancel={() => setPendingComment(null)}
        onConfirm={(comment) => {
          if (!pendingComment) return;
          const { pairs, patch } = pendingComment;
          setPendingComment(null);
          handleBulkUpdateRequirements(pairs, patch, comment);
        }}
      />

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
