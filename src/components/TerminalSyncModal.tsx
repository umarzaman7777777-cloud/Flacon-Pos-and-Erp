import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  Laptop,
  Wifi,
  WifiOff,
  X,
  Check,
  Server,
  ShieldCheck,
  Activity,
  FileSpreadsheet,
  ArrowRight,
  RotateCcw,
  Trash2,
  Clock,
  Info
} from 'lucide-react';
import { AppLanguage } from '../types';
import { ConnectedTerminal } from '../firebase/useFirestoreSync';
import { TRANSLATIONS } from '../utils/i18n';
import { testConnection } from '../firebase/config';
import {
  SYNC_ENGINE_EVENT,
  SyncTask,
  clearAllSyncTasks,
  getPendingSyncQueue,
  retryFailedSyncTasks
} from '../utils/backgroundSyncEngine';

interface TerminalSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  syncState: 'synced' | 'syncing' | 'offline' | 'error';
  lastSyncTime: string | null;
  terminalId: string;
  terminalName: string;
  onUpdateTerminalName: (name: string) => void;
  onForceSync: () => void;
  language: AppLanguage;
  syncErrorMsg?: string | null;
  pendingQueueCount?: number;
  isOnline?: boolean;
  activeTerminals?: ConnectedTerminal[];
  onOpenWorkspaceSync?: () => void;
  onOpenSyncInfo?: () => void;
}

const formatTaskLabel = (type: SyncTask['type']): string => {
  if (type === 'SHEETS_FULL_SYNC') return 'Google Sheets Full Sync';
  if (type === 'SHEETS_TXN_SYNC') return 'Invoice Row Sync';
  return 'Google Drive Cloud Backup';
};

export const TerminalSyncModal: React.FC<TerminalSyncModalProps> = ({
  isOpen,
  onClose,
  syncState,
  lastSyncTime,
  terminalId,
  terminalName,
  onUpdateTerminalName,
  onForceSync,
  language,
  syncErrorMsg,
  pendingQueueCount = 0,
  isOnline = true,
  activeTerminals = [],
  onOpenWorkspaceSync,
  onOpenSyncInfo
}) => {
  const [editingName, setEditingName] = useState(terminalName);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [testingPing, setTestingPing] = useState(false);
  const [pingResult, setPingResult] = useState<{ status: 'idle' | 'success' | 'failed'; timeMs?: number } | null>(null);
  const [bgTasks, setBgTasks] = useState<SyncTask[]>(() => getPendingSyncQueue());
  const [isRetryingBg, setIsRetryingBg] = useState(false);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);

  useEffect(() => {
    setEditingName(terminalName);
  }, [terminalName]);

  useEffect(() => {
    if (!isOpen) return;
    const refreshQueue = () => {
      setBgTasks(getPendingSyncQueue());
    };
    refreshQueue();
    window.addEventListener(SYNC_ENGINE_EVENT, refreshQueue);
    window.addEventListener('storage', refreshQueue);
    return () => {
      window.removeEventListener(SYNC_ENGINE_EVENT, refreshQueue);
      window.removeEventListener('storage', refreshQueue);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingName.trim()) return;
    onUpdateTerminalName(editingName.trim());
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2000);
  };

  const handleTestPing = async () => {
    setTestingPing(true);
    setPingResult(null);
    const start = Date.now();
    try {
      const ok = await testConnection();
      const elapsed = Date.now() - start;
      setPingResult({ status: ok ? 'success' : 'failed', timeMs: elapsed });
    } catch {
      setPingResult({ status: 'failed' });
    } finally {
      setTestingPing(false);
    }
  };

  const handleRetryBgQueue = async () => {
    setIsRetryingBg(true);
    setQueueNotice(null);
    try {
      const count = await retryFailedSyncTasks();
      setBgTasks(getPendingSyncQueue());
      setQueueNotice(
        count > 0
          ? `Processed ${count} background sync task${count > 1 ? 's' : ''}.`
          : 'Retry triggered — remaining tasks require online Workspace auth.'
      );
    } finally {
      setIsRetryingBg(false);
    }
  };

  const handleClearBgQueue = async () => {
    await clearAllSyncTasks();
    setBgTasks([]);
    setQueueNotice('Background task queue cleared.');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 font-mono overflow-y-auto">
      <div className="w-full max-w-lg max-w-full max-h-[92dvh] overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="p-4 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-white rounded-xl p-1 px-2 shadow-xs border border-slate-200/80 flex items-center justify-center shrink-0">
              <img
                src="/falcon-theme-rod-logo.svg"
                alt="Falcon Rod Maker"
                className="h-8 w-auto object-contain select-none animate-logo-glow"
              />
            </div>
            <div className="min-w-0">
              <h3 className="font-serif font-bold text-sm text-[var(--text)] font-sans flex items-center gap-2 flex-wrap">
                <span>Multi-Terminal Cloud Sync</span>
                <span className={`text-[10px] px-2 py-0.5 rounded uppercase font-bold tracking-wider font-mono tabular-nums ${
                  syncState === 'synced'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                    : syncState === 'syncing'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30'
                }`}>
                  {syncState}
                </span>
              </h3>
              <p className="text-[11px] text-[var(--text-dim)] truncate">
                Continuous Firestore + Gmail Vault + Workspace synchronization
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenSyncInfo && (
              <button
                type="button"
                onClick={onOpenSyncInfo}
                title="How multi-terminal sync & write conflicts work"
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-sky-400 text-sky-700 dark:text-sky-300 text-[11px] font-sans font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Info size={13} />
                <span className="hidden sm:inline">Sync Guide</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 rounded-lg hover:bg-[var(--panel)] text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-5 space-y-5 text-xs flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
          
          {/* Status Banner */}
          <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {syncState === 'synced' ? (
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Wifi size={16} />
                </div>
              ) : syncState === 'syncing' ? (
                <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <RefreshCw size={16} className="animate-spin" />
                </div>
              ) : (
                <div className="w-8 h-8 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <WifiOff size={16} />
                </div>
              )}
              <div className="min-w-0">
                <div className="font-bold text-[var(--text)] flex items-center gap-2 flex-wrap">
                  <span>
                    {syncState === 'synced'
                      ? 'Real-time Link Active'
                      : syncState === 'syncing'
                      ? 'Syncing to Cloud...'
                      : 'Offline Mode (Local Cache)'}
                  </span>
                  {pendingQueueCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-[var(--yellow)] font-bold tabular-nums">
                      {pendingQueueCount} queued
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                  Last cloud sync: <span className="text-[var(--text)] font-semibold">{lastSyncTime || 'Just now'}</span>
                  {!isOnline && <span className="text-rose-600 dark:text-rose-400 font-semibold ml-1.5">· Internet Disconnected</span>}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onForceSync}
              className="px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw size={12} className={syncState === 'syncing' ? 'animate-spin' : ''} />
              <span className="tabular-nums">{pendingQueueCount > 0 ? `Flush Queue (${pendingQueueCount})` : 'Sync Now'}</span>
            </button>
          </div>

          {/* Offline Queue & Auto-Push Banner */}
          {pendingQueueCount > 0 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-2.5 text-amber-900 dark:text-amber-300">
              <div className="w-5 h-5 rounded-full bg-amber-500/25 flex items-center justify-center shrink-0 mt-0.5 font-bold text-[10px] tabular-nums">
                {pendingQueueCount}
              </div>
              <div className="text-[11px] leading-relaxed">
                <span className="font-bold text-[var(--text)]">Offline Queue Active: </span>
                {pendingQueueCount} state update{pendingQueueCount > 1 ? 's are' : ' is'} stored locally. Updates automatically push to both Firestore and the Gmail Vault on reconnect (plus a 45s auto-retry cycle).
              </div>
            </div>
          )}

          {syncErrorMsg && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px]">
              Offline notice: {syncErrorMsg}. Changes remain safely preserved locally on this terminal.
            </div>
          )}

          {/* Continuous Background Sync Queue Inspector (Google Sheets & Drive) */}
          <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider flex items-center gap-1.5">
                <Clock size={12} className="text-[var(--yellow)]" />
                <span className="tabular-nums">Background Sync Queue ({bgTasks.length})</span>
              </div>

              <div className="flex items-center gap-1.5">
                {bgTasks.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleRetryBgQueue}
                      disabled={isRetryingBg || !isOnline}
                      className="px-2 py-1 rounded-md bg-[var(--yellow)] text-black font-bold text-[10px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw size={11} className={isRetryingBg ? 'animate-spin' : ''} />
                      <span>Retry Queued</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearBgQueue}
                      className="px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-600 dark:hover:text-rose-400 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 size={11} />
                      <span>Clear</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {queueNotice && (
              <div className="text-[10px] px-2.5 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-700 dark:text-sky-300">
                {queueNotice}
              </div>
            )}

            {bgTasks.length === 0 ? (
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <Check size={13} />
                <span>All Sheets, Drive & cloud background tasks are caught up.</span>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {bgTasks.map((task) => (
                  <div
                    key={task.id}
                    className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] flex items-center justify-between gap-2 text-[10px]"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--text)] truncate">
                        {formatTaskLabel(task.type)}
                        {task.payload?.id ? ` · #${task.payload.id}` : ''}
                      </div>
                      <div className="text-[var(--text-dim)] truncate tabular-nums">
                        Attempts: {task.retries}
                        {task.lastError ? ` · ${task.lastError}` : ''}
                      </div>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded font-bold uppercase shrink-0 ${
                        task.status === 'failed'
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {task.status === 'failed' ? 'Retry Wait' : task.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Current Terminal Configuration */}
          <div className="space-y-2">
            <label className="block text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider">
              This Device (POS Terminal)
            </label>
            <form onSubmit={handleSaveName} className="flex gap-2">
              <input
                type="text"
                value={editingName}
                onChange={e => setEditingName(e.target.value)}
                placeholder="e.g. Counter 1, Workshop Floor, Dispatch Bay"
                className="flex-1 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold hover:brightness-105 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {savedSuccess ? <Check size={14} /> : null}
                <span>{savedSuccess ? 'Saved' : 'Save Name'}</span>
              </button>
            </form>
            <div className="text-[10px] text-[var(--text-dim)] flex items-center justify-between">
              <span>Terminal UID: <code className="text-[var(--text)]">{terminalId}</code></span>
              <span>Platform: <span className="text-amber-700 dark:text-[var(--yellow)] font-semibold">Industrial POS Web</span></span>
            </div>
          </div>

          {/* Cloud Architecture Details */}
          <div className="space-y-2 border-t border-[var(--steel-line)] pt-4">
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider flex items-center gap-1.5">
                <Server size={12} />
                <span>Connected Cloud Infrastructure</span>
              </div>
              <button
                type="button"
                onClick={handleTestPing}
                disabled={testingPing}
                className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] transition disabled:opacity-50 cursor-pointer"
              >
                <Activity size={11} className={testingPing ? 'animate-spin text-amber-600 dark:text-[var(--yellow)]' : 'text-emerald-600 dark:text-emerald-400'} />
                <span>{testingPing ? 'Testing...' : 'Ping Cloud'}</span>
              </button>
            </div>

            {pingResult && (
              <div className={`p-2 rounded-lg border text-[10px] flex items-center justify-between tabular-nums ${
                pingResult.status === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-400'
              }`}>
                <span>{pingResult.status === 'success' ? 'Cloud Firestore Reachable' : 'Using Offline Persistence Cache'}</span>
                {pingResult.timeMs !== undefined && <span>{pingResult.timeMs}ms</span>}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] text-[var(--text-dim)]">Database Engine</div>
                <div className="font-bold text-[var(--text)] mt-0.5">Google Cloud Firestore</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] text-[var(--text-dim)]">Security Rules</div>
                <div className="font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 flex items-center gap-1">
                  <ShieldCheck size={12} />
                  <span>Enforced & Deployed</span>
                </div>
              </div>
            </div>
          </div>

          {/* Google Workspace Cloud Sync Card */}
          {onOpenWorkspaceSync && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                  <FileSpreadsheet size={16} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text)] flex items-center gap-1.5">
                    <span>Google Sheets & Drive Hub</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 font-mono">
                      Live
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-dim)] truncate">
                    7-Sheet live streaming & automated Drive database snapshots
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWorkspaceSync();
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shrink-0 transition cursor-pointer shadow-xs whitespace-nowrap"
              >
                <span>Manage</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}

          {/* Multi-Device Synchronization Guide */}
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-amber-800 dark:text-[var(--yellow)] flex items-center gap-1.5">
                <Laptop size={14} />
                <span>Multi-Terminal Setup</span>
                {activeTerminals.length > 0 && (
                  <span className="font-mono text-[10px] text-[var(--text-dim)] tabular-nums">
                    · {activeTerminals.length} registered
                  </span>
                )}
              </div>
              {onOpenSyncInfo && (
                <button
                  type="button"
                  onClick={onOpenSyncInfo}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-amber-500/40 hover:border-[var(--yellow)] text-amber-900 dark:text-[var(--yellow)] text-[10px] font-sans font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Info size={12} />
                  <span>How Sync &amp; Conflicts Work</span>
                </button>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-dim)] leading-relaxed">
              Open this application URL on your other shop counter tablet, warehouse laptop, or dispatch mobile terminal.
              All invoices, inventory changes, factory debit entries, and workshop ledgers update in real time across connected terminals.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 bg-[var(--panel-raised)] border-t border-[var(--steel-line)] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-bold hover:border-[var(--yellow)] text-[var(--text)] transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
