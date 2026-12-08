import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  RefreshCw,
  Wifi,
  WifiOff,
  Laptop,
  Smartphone,
  Server,
  ShieldAlert,
  Clock,
  Layers,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  HardDrive,
  Cloud,
  GitCompare
} from 'lucide-react';
import { AppLanguage } from '../types';
import { ConnectedTerminal } from '../firebase/useFirestoreSync';

type SyncGuideSection = 'all' | 'architecture' | 'conflicts' | 'devices';

interface MultiTerminalSyncInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: AppLanguage;
  syncState: 'synced' | 'syncing' | 'offline' | 'error';
  lastSyncTime: string | null;
  terminalId: string;
  terminalName: string;
  activeTerminals?: ConnectedTerminal[];
  pendingQueueCount?: number;
  isOnline?: boolean;
  onForceSync?: () => void;
  onOpenTerminalSettings?: () => void;
}

const formatRelativeLastSeen = (iso: string): string => {
  if (!iso) return 'Unknown';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  const diffSec = Math.max(0, Math.round((Date.now() - parsed) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(parsed).toLocaleDateString();
};

const isTerminalRecentlyActive = (iso: string): boolean => {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return false;
  return Date.now() - parsed <= 5 * 60 * 1000;
};

const guessDeviceKind = (name: string): 'mobile' | 'laptop' => {
  const lower = (name || '').toLowerCase();
  if (/(phone|mobile|android|iphone|tab|tablet|pocket|handheld)/.test(lower)) {
    return 'mobile';
  }
  return 'laptop';
};

export const MultiTerminalSyncInfoModal: React.FC<MultiTerminalSyncInfoModalProps> = ({
  isOpen,
  onClose,
  language,
  syncState,
  lastSyncTime,
  terminalId,
  terminalName,
  activeTerminals = [],
  pendingQueueCount = 0,
  isOnline = true,
  onForceSync,
  onOpenTerminalSettings
}) => {
  const [activeTab, setActiveTab] = useState<SyncGuideSection>('all');
  const isUrdu = language === 'ur';

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const sortedTerminals = useMemo(() => {
    const merged = [...activeTerminals];
    if (!merged.some(t => t.id === terminalId)) {
      merged.unshift({
        id: terminalId,
        name: terminalName,
        lastSeen: new Date().toISOString(),
        role: 'POS Terminal'
      });
    }
    return merged.sort((a, b) => {
      if (a.id === terminalId) return -1;
      if (b.id === terminalId) return 1;
      return Date.parse(b.lastSeen || '0') - Date.parse(a.lastSeen || '0');
    });
  }, [activeTerminals, terminalId, terminalName]);

  const onlineTerminalCount = useMemo(
    () => sortedTerminals.filter(t => t.id === terminalId || isTerminalRecentlyActive(t.lastSeen)).length,
    [sortedTerminals, terminalId]
  );

  if (!isOpen) return null;

  const showArchitecture = activeTab === 'all' || activeTab === 'architecture';
  const showConflicts = activeTab === 'all' || activeTab === 'conflicts';
  const showDevices = activeTab === 'all' || activeTab === 'devices';

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="multi-terminal-sync-info-title"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-3xl max-h-[92dvh] bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
        dir={isUrdu ? 'rtl' : 'ltr'}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-1">
            <h2
              id="multi-terminal-sync-info-title"
              className="font-sans font-bold text-base sm:text-lg text-[var(--text)] leading-snug"
            >
              {isUrdu
                ? 'ملٹی ٹرمینل کلاؤڈ سنک اور کنفلکٹ گائیڈ'
                : 'How Multi-Terminal Sync & Conflict Resolution Work'}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-dim)] font-mono tabular-nums">
              <span
                className={
                  syncState === 'synced'
                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                    : syncState === 'syncing'
                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                    : 'text-rose-700 dark:text-rose-300 font-semibold'
                }
              >
                {syncState === 'synced'
                  ? 'Firestore Live'
                  : syncState === 'syncing'
                  ? 'Syncing...'
                  : 'Offline Queue Mode'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{onlineTerminalCount} active terminal{onlineTerminalCount === 1 ? '' : 's'}</span>
              <span aria-hidden="true">·</span>
              <span>Last sync: {lastSyncTime || 'Just now'}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sync guide"
            className="p-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] hover:border-[var(--yellow)] text-[var(--text-dim)] hover:text-[var(--text)] transition shrink-0 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Segmented Filter Tabs */}
        <div className="px-5 py-2.5 bg-[var(--panel)] border-b border-[var(--steel-line)] flex items-center gap-1.5 overflow-x-auto shrink-0">
          {(
            [
              { id: 'all', label: isUrdu ? 'مکمل تفصیل' : 'All Sections' },
              { id: 'architecture', label: isUrdu ? 'فائر اسٹور کنکشن' : 'Concurrent Access' },
              { id: 'conflicts', label: isUrdu ? 'کنفلکٹ قوانین' : 'Write Conflicts' },
              { id: 'devices', label: isUrdu ? `ڈیوائسز (${sortedTerminals.length})` : `Devices & Rules (${sortedTerminals.length})` }
            ] as const
          ).map(tab => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  selected
                    ? 'bg-[var(--yellow)] text-black shadow-xs'
                    : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content Body */}
        <div className="p-5 sm:p-6 space-y-6 flex-1 min-h-0 overflow-y-auto overscroll-y-contain text-sm text-[var(--text)]">
          {/* Quick Live Telemetry Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
              <div className="text-[11px] text-[var(--text-dim)] flex items-center gap-1.5">
                {isOnline ? (
                  <Wifi size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <WifiOff size={13} className="text-rose-600 dark:text-rose-400 shrink-0" />
                )}
                <span>Connection</span>
              </div>
              <div className="text-xs font-bold text-[var(--text)]">
                {isOnline ? 'Online Stream' : 'Offline Cache'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
              <div className="text-[11px] text-[var(--text-dim)] flex items-center gap-1.5">
                <Clock size={13} className="text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Debounce Window</span>
              </div>
              <div className="text-xs font-bold text-[var(--text)]">1,200 ms / Immediate</div>
            </div>

            <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
              <div className="text-[11px] text-[var(--text-dim)] flex items-center gap-1.5">
                <Layers size={13} className="text-amber-600 dark:text-amber-400 shrink-0" />
                <span>Offline Queue</span>
              </div>
              <div className="text-xs font-bold text-[var(--text)]">
                {pendingQueueCount} / 11 snapshots
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
              <div className="text-[11px] text-[var(--text-dim)] flex items-center gap-1.5">
                <Server size={13} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>Resolution Rule</span>
              </div>
              <div className="text-xs font-bold text-[var(--text)]">Last-Write-Wins</div>
            </div>
          </div>

          {/* Section 1: How Firebase Firestore Enables Concurrent Mobile + Laptop Access */}
          {showArchitecture && (
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--steel-line)] pb-2">
                <h3 className="font-sans font-bold text-sm sm:text-base text-[var(--text)]">
                  01. Concurrent Access Across Mobile & Laptop
                </h3>
                <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                  Real-Time Firestore
                </span>
              </div>

              <p className="text-xs sm:text-[13px] text-[var(--text-dim)] leading-relaxed">
                Your phone and laptop can stay open at the same time because both connect to the same live Google Cloud
                Firestore workspace instead of storing isolated copies. Every change flows through a shared cloud hub:
              </p>

              {/* Visual Mobile <-> Firestore <-> Laptop Flow */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-stretch">
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex flex-col justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-xs text-[var(--text)]">
                    <Smartphone size={15} className="text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>Mobile Terminal</span>
                  </div>
                  <p className="text-xs text-[var(--text-dim)] leading-relaxed">
                    Runs with its own persistent terminal ID, local cache, and 60s heartbeat. Saves locally first, then
                    pushes snapshots upward.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-sky-500/8 border border-sky-500/30 flex flex-col justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-xs text-sky-800 dark:text-sky-300">
                    <Cloud size={15} className="shrink-0" />
                    <span>Cloud Firestore Sync Hub</span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-dim)] space-y-1">
                    <div>· sync_states/falcon_workshop</div>
                    <div>· gmail_umarzaman7777777_gmail_com</div>
                    <div>· falcon_workspace_tokens</div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex flex-col justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-xs text-[var(--text)]">
                    <Laptop size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Laptop / Counter PC</span>
                  </div>
                  <p className="text-xs text-[var(--text-dim)] leading-relaxed">
                    Subscribes via <code className="font-mono text-[var(--text)]">onSnapshot</code>. As soon as mobile
                    writes a newer version, laptop hydrates it automatically.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                  <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Instant Listener + Resume Reconciliation</span>
                  </div>
                  <p className="text-[var(--text-dim)] leading-relaxed">
                    When you unlock your phone, switch browser tabs, or resume the mobile app,{' '}
                    <span className="font-medium text-[var(--text)]">visibilitychange</span> and{' '}
                    <span className="font-medium text-[var(--text)]">focus</span> listeners immediately flush queued
                    writes and check Firestore for updates missed while asleep.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                  <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                    <RefreshCw size={14} className="text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>Shared Google Sheets & Drive Relay</span>
                  </div>
                  <p className="text-[var(--text-dim)] leading-relaxed">
                    Connecting Google Drive or Sheets on one terminal shares the target Spreadsheet ID, Folder ID, and
                    active OAuth token via <code className="font-mono text-[var(--text)]">falcon_workspace_tokens</code>.
                    Standard Google tokens expire roughly hourly and refresh interactively on any device.
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Section 2: How Write Conflicts & Race Conditions Are Handled */}
          {showConflicts && (
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--steel-line)] pb-2">
                <h3 className="font-sans font-bold text-sm sm:text-base text-[var(--text)]">
                  02. How Write Conflicts & Simultaneous Edits Are Handled
                </h3>
                <span className="text-xs font-mono text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0">
                  Version Timestamp Arbitration
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                  <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                    <GitCompare size={14} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>1. Monotonic Version Numbers & Echo Guard</span>
                  </div>
                  <p className="text-[var(--text-dim)] leading-relaxed">
                    Every outgoing write stamps <code className="font-mono text-[var(--text)]">version = max(Date.now(), localVersion + 1)</code>{' '}
                    and its <code className="font-mono text-[var(--text)]">updatedByTerminal</code> ID. Incoming updates
                    only apply when sent by a different terminal with a strictly newer version, and remote updates set an
                    echo guard so devices never ping-pong the same state back.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                  <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                    <Clock size={14} className="text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>2. Critical Immediate Push vs 1.2s Debounce</span>
                  </div>
                  <p className="text-[var(--text-dim)] leading-relaxed">
                    Routine edits wait <span className="font-mono font-semibold text-[var(--text)] tabular-nums">1,200 ms</span>{' '}
                    to batch keystrokes cleanly. High-impact actions—completed POS invoices, factory bookings, deletions,
                    and backups—call <span className="font-semibold text-[var(--text)]">immediate push</span> to shrink
                    the multi-device collision window.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                  <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                    <WifiOff size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>3. Offline Queue & Reconnect Precedence</span>
                  </div>
                  <p className="text-[var(--text-dim)] leading-relaxed">
                    When internet drops or a write fails, up to <span className="font-mono tabular-nums">11</span>{' '}
                    snapshots queue locally and auto-retry every <span className="font-mono tabular-nums">45 s</span>.
                    On reconnect, queued edits push first; if a terminal holds a newer local version than Firestore,
                    local pushes upward.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1.5">
                  <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                    <HardDrive size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>4. 1 MiB Size Guard & Background Safety</span>
                  </div>
                  <p className="text-[var(--text-dim)] leading-relaxed">
                    Firestore limits each document to 1 MiB. If payload size crosses{' '}
                    <span className="font-mono tabular-nums">900 KB</span>, remote sync trims exported image thumbnails
                    while keeping every ledger, order, stock count, and invoice intact. Suspending or hiding a tab flushes
                    changes immediately.
                  </p>
                </div>
              </div>

              {/* Explicit Warning About Last-Write-Wins Overwrite */}
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/35 space-y-2 text-xs">
                <div className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2">
                  <AlertTriangle size={15} className="shrink-0" />
                  <span>Important Conflict Behavior: Unified Snapshot Overwrite (Last-Write-Wins)</span>
                </div>
                <p className="text-amber-950/90 dark:text-amber-200/90 leading-relaxed">
                  Currently, Firestore synchronizes the workshop state as one unified payload rather than per-row locks. If
                  you create Invoice A on mobile while offline (or within the same 1.2-second window) and simultaneously
                  create Invoice B on your laptop, whichever device pushes the higher version timestamp last becomes the
                  active cloud copy—overwriting the parallel edit from the other terminal until manual recovery from Drive
                  or Recycle Bin.
                </p>
              </div>
            </section>
          )}

          {/* Section 3: Live Connected Devices, Sync Scope & Best Practices */}
          {showDevices && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--steel-line)] pb-2">
                <h3 className="font-sans font-bold text-sm sm:text-base text-[var(--text)]">
                  03. Connected Terminals, Sync Scope & Operating Rules
                </h3>
                <span className="text-xs font-mono text-[var(--text-dim)] tabular-nums">
                  {sortedTerminals.length} registered
                </span>
              </div>

              {/* Registered Terminals Table */}
              <div className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[var(--steel-line)] flex items-center justify-between text-[11px] font-mono text-[var(--text-dim)] uppercase tracking-wider">
                  <span>Registered Workshop Terminals (60s Heartbeat)</span>
                  <span className="tabular-nums">{onlineTerminalCount} active now</span>
                </div>
                <div className="divide-y divide-[var(--steel-line)]">
                  {sortedTerminals.map(term => {
                    const isCurrent = term.id === terminalId;
                    const recent = isCurrent || isTerminalRecentlyActive(term.lastSeen);
                    const kind = guessDeviceKind(term.name);
                    return (
                      <div
                        key={term.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {kind === 'mobile' ? (
                            <Smartphone size={15} className="text-sky-600 dark:text-sky-400 shrink-0" />
                          ) : (
                            <Laptop size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text)] truncate">
                              {term.name}
                              {isCurrent && (
                                <span className="ml-1.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                                  · This Device
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-dim)] truncate">
                              ID: {term.id} · {term.role || 'POS Terminal'}
                            </div>
                          </div>
                        </div>

                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div
                            className={`text-[11px] font-semibold ${
                              recent
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-[var(--text-dim)]'
                            }`}
                          >
                            {recent ? 'Active' : 'Idle'}
                          </div>
                          <div className="text-[10px] text-[var(--text-dim)]">
                            {isCurrent ? 'Connected' : formatRelativeLastSeen(term.lastSeen)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* What Syncs vs What Stays Local */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Synced Across Mobile & Laptop
                  </div>
                  <ul className="space-y-1 text-[var(--text-dim)] leading-relaxed list-disc pl-4">
                    <li>Invoices, sales, bookings, and POS cart orders</li>
                    <li>Products, rod BOM recipes, raw stock, and scrap batches</li>
                    <li>Customer khatas, suppliers, painters, and labour ledgers</li>
                    <li>Recycle Bin items, notifications, and Workspace Sheet/Drive links</li>
                  </ul>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                  <div className="font-semibold text-sky-700 dark:text-sky-400">
                    Preserved Locally Per Device
                  </div>
                  <ul className="space-y-1 text-[var(--text-dim)] leading-relaxed list-disc pl-4">
                    <li>Theme, blueprint grid, font/visual settings, and local lock PIN</li>
                    <li>Terminal display name and unique hardware terminal ID</li>
                    <li>Biometric unlock keys & local offline held-bill drafts</li>
                    <li>Large gate-pass uploads (&gt;10 KB) stored in local IndexedDB Vault</li>
                  </ul>
                </div>
              </div>

              {/* Recommended Best Practices */}
              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2 text-xs">
                <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                  <ShieldAlert size={14} className="text-[var(--yellow)] shrink-0" />
                  <span>Safe Multi-Device Practices for Daily Workshop Operations</span>
                </div>
                <ul className="space-y-1 text-[var(--text-dim)] leading-relaxed list-disc pl-4">
                  <li>
                    Keep active POS checkout billing on one primary device at a time; use the second device for live
                    monitoring, stock checks, or switching counters sequentially.
                  </li>
                  <li>
                    After working offline on mobile, wait for the green <strong className="text-[var(--text)]">DB Synced</strong>{' '}
                    status (or tap <strong className="text-[var(--text)]">Sync Now</strong>) before editing ledgers on your laptop.
                  </li>
                  <li>
                    Keep automatic date &amp; time enabled on both mobile and laptop so version timestamps remain accurate.
                  </li>
                </ul>
              </div>
            </section>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 bg-[var(--panel-raised)] border-t border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {onForceSync && (
              <button
                type="button"
                onClick={onForceSync}
                className="px-3.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw size={13} className={syncState === 'syncing' ? 'animate-spin' : ''} />
                <span>{pendingQueueCount > 0 ? `Flush Queue (${pendingQueueCount})` : 'Sync Now'}</span>
              </button>
            )}
            {onOpenTerminalSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTerminalSettings();
                }}
                className="px-3.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-sky-400 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open Terminal Console</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold hover:brightness-105 transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isUrdu ? 'بند کریں' : 'Got It'}
          </button>
        </div>
      </div>
    </div>
  );
};
