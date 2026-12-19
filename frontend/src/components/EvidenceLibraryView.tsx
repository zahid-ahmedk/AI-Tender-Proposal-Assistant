import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FolderArchive, Loader2, Pencil, Trash2, Upload, X } from 'lucide-react';
import { API_ENABLED, describeApiError } from '../api/client';
import { evidenceApi } from '../api/endpoints';
import { EVIDENCE_TYPE_LABELS, EVIDENCE_TYPES, evidenceNeedsPolling, formatDay } from '../api/evidence';
import type { ApiEvidence, ApiEvidenceType } from '../api/types';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';

const FIELD =
  'h-9 px-2.5 bg-white border border-[#E2E8F0] rounded-[6px] text-[13px] text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB] w-full';
const POLL_MS = 2000;
const ACCEPT = '.pdf,.docx,.xlsx';

interface EvidenceLibraryViewProps {
  /** Bid managers and administrators may add, change and remove evidence. Everyone else can read the list. */
  canManage: boolean;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenMatrix: () => void;
}

function StatusCell({ item }: { item: ApiEvidence }) {
  if (item.processingStatus === 'failed') {
    return (
      <span className="inline-flex items-start gap-1.5 text-[12px] text-[#BE123C]">
        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
        <span>{item.errorMessage || 'This file could not be read.'}</span>
      </span>
    );
  }
  if (item.processingStatus !== 'extracted') {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-[12px] text-[#1D4ED8]">
        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        Reading…
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-[#047857]">
      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
      Ready · {item.blockCount} passages{item.pages ? ` · ${item.pages} pages` : ''}
    </span>
  );
}

function Validity({ item }: { item: ApiEvidence }) {
  if (!item.validUntil) return <span className="text-[#94A3B8]">No expiry</span>;
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span className="tabular-nums">{formatDay(item.validUntil)}</span>
      {item.expired && (
        <span className="px-1.5 py-0.5 rounded-[4px] bg-[#FFF1F2] border border-[#FECDD3] text-[11px] font-semibold text-[#BE123C]">Expired</span>
      )}
    </span>
  );
}

export function EvidenceLibraryView({ canManage, onNotify, onOpenMatrix }: EvidenceLibraryViewProps) {
  const [items, setItems] = useState<ApiEvidence[]>([]);
  const [loading, setLoading] = useState(API_ENABLED);
  const [loadError, setLoadError] = useState('');

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<ApiEvidenceType>('certificate');
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState({ title: '', type: 'other' as ApiEvidenceType, validUntil: '', notes: '' });
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { items: list } = await evidenceApi.list();
      setItems(list);
      setLoadError('');
    } catch (error) {
      setLoadError(describeApiError(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (API_ENABLED) void load();
  }, [load]);

  // While a file is being read, refresh the list until it is done.
  const polling = evidenceNeedsPolling(items);
  useEffect(() => {
    if (!polling) return;
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [polling, load]);

  if (!API_ENABLED) {
    return (
      <EmptyState
        size="page"
        icon={FolderArchive}
        title="The evidence library needs the backend"
        description="Company evidence is stored on the server. Set VITE_API_URL in frontend/.env and sign in to use it."
      />
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setFormError('Choose a PDF, DOCX or XLSX file first.');
    setFormError('');
    setUploading(true);
    try {
      await evidenceApi.upload(file, { title, evidenceType: type, validUntil: validUntil || undefined, notes });
      setFile(null);
      setTitle('');
      setValidUntil('');
      setNotes('');
      if (fileInput.current) fileInput.current.value = '';
      onNotify('Added to the library. Reading the document…', 'success');
      await load();
    } catch (error) {
      setFormError(describeApiError(error));
    } finally {
      setUploading(false);
    }
  };

  const startEdit = (item: ApiEvidence) => {
    setConfirmingId(null);
    setEditingId(item.id);
    setEdit({ title: item.title, type: item.evidenceType, validUntil: item.validUntil ?? '', notes: item.notes });
  };

  const saveEdit = async (item: ApiEvidence) => {
    if (!edit.title.trim()) return onNotify('The title cannot be empty.', 'error');
    setBusyId(item.id);
    try {
      await evidenceApi.update(item.id, {
        title: edit.title.trim(),
        evidenceType: edit.type,
        validUntil: edit.validUntil || null,
        notes: edit.notes,
      });
      setEditingId(null);
      await load();
    } catch (error) {
      onNotify(describeApiError(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (item: ApiEvidence) => {
    setBusyId(item.id);
    try {
      await evidenceApi.remove(item.id);
      setConfirmingId(null);
      onNotify(`Removed "${item.title}" from the library.`, 'success');
      await load();
    } catch (error) {
      onNotify(describeApiError(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const usable = items.filter((i) => i.processingStatus === 'extracted').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] leading-[32px] font-semibold tracking-[-0.015em] text-[#0F172A]">Company Evidence</h1>
          <p className="text-[14px] text-[#475569] mt-1 max-w-2xl">
            Certificates, policies, past projects and other documents that prove what your company can do. Upload them once; every
            tender&rsquo;s requirements can then be checked against them from the Compliance Matrix.
          </p>
        </div>
        <Button variant="secondary" onClick={onOpenMatrix}>
          Go to Compliance Matrix
        </Button>
      </div>

      {canManage ? (
        <form onSubmit={submit} aria-label="Add evidence" className="bg-white border border-[#E2E8F0] rounded-[8px] p-4 space-y-3">
          <h2 className="text-[15px] font-semibold text-[#0F172A]">Add a document</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="xl:col-span-2">
              <label htmlFor="ev-file" className="block text-[12px] font-medium text-[#475569] mb-1">File (PDF, DOCX or XLSX)</label>
              <input
                id="ev-file"
                ref={fileInput}
                type="file"
                accept={ACCEPT}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full text-[13px] text-[#475569] file:mr-3 file:h-9 file:px-3 file:rounded-[6px] file:border file:border-[#E2E8F0] file:bg-white file:text-[13px] file:font-medium file:text-[#0F172A] hover:file:bg-[#F8FAFC]"
              />
            </div>
            <div>
              <label htmlFor="ev-title" className="block text-[12px] font-medium text-[#475569] mb-1">Title (optional)</label>
              <input id="ev-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="Defaults to the file name" className={FIELD} />
            </div>
            <div>
              <label htmlFor="ev-type" className="block text-[12px] font-medium text-[#475569] mb-1">Type</label>
              <select id="ev-type" value={type} onChange={(e) => setType(e.target.value as ApiEvidenceType)} className={FIELD}>
                {EVIDENCE_TYPES.map((t) => (
                  <option key={t} value={t}>{EVIDENCE_TYPE_LABELS[t]}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ev-valid" className="block text-[12px] font-medium text-[#475569] mb-1">Valid until (if it expires)</label>
              <input id="ev-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className={FIELD} />
            </div>
            <div className="md:col-span-1 xl:col-span-3">
              <label htmlFor="ev-notes" className="block text-[12px] font-medium text-[#475569] mb-1">Notes (optional)</label>
              <input id="ev-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} placeholder="e.g. Issued by BSI, scope: head office only" className={FIELD} />
            </div>
          </div>
          {formError && <p role="alert" className="text-[12.5px] text-[#BE123C]">{formError}</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={uploading || !file}>
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Upload className="w-4 h-4" aria-hidden="true" />}
              <span>{uploading ? 'Uploading…' : 'Add to library'}</span>
            </Button>
            <p className="text-[12px] text-[#64748B]">Expired or soon-to-expire documents cannot support a &ldquo;compliant&rdquo; result.</p>
          </div>
        </form>
      ) : (
        <p className="text-[13px] text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-[8px] px-4 py-3">
          Only a bid manager or administrator can add, change or remove evidence.
        </p>
      )}

      {loadError && (
        <div role="alert" className="flex items-center justify-between gap-3 bg-[#FFF1F2] border border-[#FECDD3] rounded-[8px] px-4 py-3 text-[13px] text-[#9F1239]">
          <span>{loadError}</span>
          <button type="button" onClick={() => void load()} className="font-semibold underline">Try again</button>
        </div>
      )}

      {loading ? (
        <p role="status" className="text-[13px] text-[#64748B]">Loading the library…</p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={FolderArchive}
          title="No evidence yet"
          description="Add your ISO certificates, health and safety policy, company profile, insurance and past project sheets. Without them, the assessment has nothing to check requirements against."
        />
      ) : (
        <section aria-label="Evidence documents" className="bg-white border border-[#E2E8F0] rounded-[8px] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0] text-[13px] text-[#475569]">
            <strong className="text-[#0F172A] tabular-nums">{items.length}</strong> document{items.length === 1 ? '' : 's'},{' '}
            <strong className="text-[#0F172A] tabular-nums">{usable}</strong> ready to use
          </div>
          <ul className="divide-y divide-[#E2E8F0]">
            {items.map((item) => (
              <li key={item.id} className="p-4">
                {editingId === item.id ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor={`ev-e-title-${item.id}`} className="block text-[12px] font-medium text-[#475569] mb-1">Title</label>
                        <input id={`ev-e-title-${item.id}`} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} className={FIELD} />
                      </div>
                      <div>
                        <label htmlFor={`ev-e-type-${item.id}`} className="block text-[12px] font-medium text-[#475569] mb-1">Type</label>
                        <select id={`ev-e-type-${item.id}`} value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as ApiEvidenceType })} className={FIELD}>
                          {EVIDENCE_TYPES.map((t) => (
                            <option key={t} value={t}>{EVIDENCE_TYPE_LABELS[t]}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor={`ev-e-valid-${item.id}`} className="block text-[12px] font-medium text-[#475569] mb-1">Valid until</label>
                        <input id={`ev-e-valid-${item.id}`} type="date" value={edit.validUntil} onChange={(e) => setEdit({ ...edit, validUntil: e.target.value })} className={FIELD} />
                      </div>
                    </div>
                    <div>
                      <label htmlFor={`ev-e-notes-${item.id}`} className="block text-[12px] font-medium text-[#475569] mb-1">Notes</label>
                      <input id={`ev-e-notes-${item.id}`} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} className={FIELD} />
                    </div>
                    <div className="flex items-center gap-2">
                      <Button size="sm" onClick={() => void saveEdit(item)} disabled={busyId === item.id}>Save</Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditingId(null)}>
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Cancel</span>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-[14px] font-semibold text-[#0F172A]">{item.title}</h3>
                        <span className="px-1.5 py-0.5 rounded-[4px] bg-[#F1F5F9] text-[11px] font-medium text-[#475569]">
                          {EVIDENCE_TYPE_LABELS[item.evidenceType]}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#64748B] mt-0.5 break-all">{item.fileName}</p>
                      {item.notes && <p className="text-[12.5px] text-[#475569] mt-1">{item.notes}</p>}
                      {item.warnings.length > 0 && (
                        <p className="text-[12px] text-[#92400E] mt-1">{item.warnings.join(' ')}</p>
                      )}
                    </div>
                    <div className="flex flex-col lg:items-end gap-1.5 text-[12px] text-[#475569] shrink-0">
                      <StatusCell item={item} />
                      <span>Valid until: <Validity item={item} /></span>
                    </div>
                    {canManage && (
                      <div className="flex items-center gap-2 shrink-0">
                        {confirmingId === item.id ? (
                          <>
                            <span className="text-[12px] text-[#BE123C]">Remove this document and its text?</span>
                            <Button size="sm" variant="danger" onClick={() => void remove(item)} disabled={busyId === item.id}>Remove</Button>
                            <Button size="sm" variant="secondary" onClick={() => setConfirmingId(null)}>Keep</Button>
                          </>
                        ) : (
                          <>
                            <Button size="sm" variant="secondary" onClick={() => startEdit(item)} aria-label={`Edit ${item.title}`}>
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => { setEditingId(null); setConfirmingId(item.id); }} aria-label={`Remove ${item.title}`}>
                              <Trash2 className="w-3.5 h-3.5 text-[#BE123C]" aria-hidden="true" />
                              <span>Remove</span>
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
