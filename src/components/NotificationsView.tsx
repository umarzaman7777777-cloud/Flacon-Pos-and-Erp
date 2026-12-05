import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Plus,
  CheckCircle,
  AlertTriangle,
  Clock,
  Trash2,
  UploadCloud,
  ExternalLink,
  Check,
  Search,
  CheckCircle2,
  Layers,
  ArrowRight,
  CreditCard,
  Moon,
  Phone,
  RefreshCw,
  X
} from 'lucide-react';
import { Inquiry, RawStockItem, Transaction, AppLanguage, GatePassData, AppState, AppView } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { todayISO, fmt } from '../utils/helpers';
import { extractAllCheques, updateChequeStatusAndAutoReverse } from '../utils/chequeManager';
import {
  NOTIF_SNOOZE_CHANGED_EVENT,
  NotificationSnoozeState,
  getActiveNotificationMuteStatus,
  getNotificationSnoozeState,
  saveNotificationSnoozeState
} from '../utils/mobilePermissions';
import {
  computeBatchAttentionAlerts,
  evaluateAndDispatchWorkshopNotifications,
  evaluateRawStockLevel,
  pushCheque48HourMaturityNotifications
} from '../utils/workshopNotifications';
import { MobilePermissionsCard } from './MobilePermissionsCard';
import { GatePassUploadModal } from './GatePassUploadModal';
import { hapticTap, hapticTransactionComplete } from '../utils/haptics';

interface NotificationsViewProps {
  inquiries: Inquiry[];
  rawStock: RawStockItem[];
  transactions: Transaction[];
  language: AppLanguage;
  companyName?: string;
  state?: AppState;
  onUpdateState?: (newState: AppState) => void;
  onAddInquiry: (inquiry: Omit<Inquiry, 'id' | 'resolved'>) => void;
  onResolveInquiry: (id: string) => void;
  onDeleteInquiry: (id: string) => void;
  onAttachGatePass?: (id: string, gatePass?: GatePassData) => void;
  onNavigate?: (view: AppView, detailId?: string) => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  inquiries,
  rawStock,
  transactions,
  language,
  companyName = 'Falcon Rod Maker',
  state,
  onUpdateState,
  onAddInquiry,
  onResolveInquiry,
  onDeleteInquiry,
  onAttachGatePass,
  onNavigate
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'gatepass' | 'inquiries' | 'stock' | 'cheques' | 'batches'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [party, setParty] = useState('');
  const [phone, setPhone] = useState('');
  const [detail, setDetail] = useState('');
  const [urgency, setUrgency] = useState<'normal' | 'high' | 'urgent'>('high');

  const [snoozeState, setSnoozeState] = useState<NotificationSnoozeState>(() => getNotificationSnoozeState());
  const [isSweeping, setIsSweeping] = useState(false);
  const [sweepFeedback, setSweepFeedback] = useState<string | null>(null);

  // Gate Pass Upload Modal state
  const [uploadTxn, setUploadTxn] = useState<Transaction | null>(null);

  useEffect(() => {
    const syncSnooze = () => setSnoozeState(getNotificationSnoozeState());
    window.addEventListener(NOTIF_SNOOZE_CHANGED_EVENT, syncSnooze);
    window.addEventListener('storage', syncSnooze);
    return () => {
      window.removeEventListener(NOTIF_SNOOZE_CHANGED_EVENT, syncSnooze);
      window.removeEventListener('storage', syncSnooze);
    };
  }, []);

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;
  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Cheque alerts & dishonour protection (includes bounced, overdue, and maturing within 3 days)
  const chequesList = useMemo(() => (state ? extractAllCheques(state) : []), [state]);
  const chequeAlerts = useMemo(
    () =>
      chequesList.filter(c => {
        const matchesStatus =
          c.status === 'overdue' ||
          c.status === 'bounced' ||
          ((c.status === 'pending' || c.status === 'presented') &&
            c.daysRemaining >= 0 &&
            c.daysRemaining <= 3);
        if (!matchesStatus) return false;
        if (!normalizedQuery) return true;
        return `${c.chequeNo} ${c.bankName || ''} ${c.payerParty || ''} ${c.payeeParty || ''} ${c.batchId || ''}`
          .toLowerCase()
          .includes(normalizedQuery);
      }),
    [chequesList, normalizedQuery]
  );

  // Batch profit & cheque attention alerts
  const batchAlerts = useMemo(() => {
    if (!state) return [];
    const list = computeBatchAttentionAlerts(state);
    if (!normalizedQuery) return list;
    return list.filter(b => `${b.batchId} ${b.reason}`.toLowerCase().includes(normalizedQuery));
  }, [state, normalizedQuery]);

  // Low stock alerts (supports both kg and pcs cleanly)
  const lowStockAlerts = useMemo(() => {
    return rawStock
      .map(item => ({ item, level: evaluateRawStockLevel(item) }))
      .filter(({ item, level }) => {
        if (!level.isLow) return false;
        if (!normalizedQuery) return true;
        return `${item.name} ${item.supplier || ''}`.toLowerCase().includes(normalizedQuery);
      });
  }, [rawStock, normalizedQuery]);

  // Orders that are confirmed but still awaiting outward gate pass
  const undeliveredConfirmed = useMemo(() => {
    return transactions.filter(txn => {
      if (!(txn.confirmed && !txn.receiptUrl && !txn.gatePass && !txn.gatePassVerified)) return false;
      if (!normalizedQuery) return true;
      return `${txn.id} ${txn.factory || ''} ${txn.itemsSummary || ''} ${txn.batchId || ''}`
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [transactions, normalizedQuery]);

  // Filtered inquiries
  const filteredInquiries = useMemo(() => {
    if (!normalizedQuery) return inquiries;
    return inquiries.filter(inq =>
      `${inq.party} ${inq.phone} ${inq.detail} ${inq.urgency}`.toLowerCase().includes(normalizedQuery)
    );
  }, [inquiries, normalizedQuery]);

  const openInquiriesCount = useMemo(
    () => inquiries.filter(i => !i.resolved).length,
    [inquiries]
  );
  const resolvedInquiriesCount = useMemo(
    () => inquiries.filter(i => i.resolved).length,
    [inquiries]
  );

  const handleQuickChequeAction = (chequeNo: string, newStatus: any) => {
    if (!state || !onUpdateState) return;
    const { newState } = updateChequeStatusAndAutoReverse(
      state,
      chequeNo,
      newStatus,
      undefined,
      'Notifications Hub'
    );
    onUpdateState(newState);
    hapticTransactionComplete();
  };

  const handleRunAlertSweep = async () => {
    if (!state) return;
    setIsSweeping(true);
    setSweepFeedback(null);
    hapticTap();
    try {
      const [chqRes, totalDispatched] = await Promise.all([
        pushCheque48HourMaturityNotifications(chequesList, { force: true }),
        evaluateAndDispatchWorkshopNotifications(state, { triggerReason: 'manual' })
      ]);

      const parts: string[] = [];
      if (chqRes.pushedCount > 0) {
        parts.push(`${chqRes.pushedCount} cheque 48h reminder${chqRes.pushedCount > 1 ? 's' : ''}`);
      }
      if (totalDispatched > 0) {
        parts.push(`${totalDispatched} workshop digest alert${totalDispatched > 1 ? 's' : ''}`);
      }

      if (parts.length > 0) {
        setSweepFeedback(`Dispatched ${parts.join(' & ')} to your device.`);
      } else if (chqRes.blockedReason === 'permission_required' || chqRes.blockedReason === 'permission_denied') {
        setSweepFeedback('Enable notification permission below to receive lockscreen popups; all live alerts remain visible here.');
      } else {
        setSweepFeedback('Workshop & 48h cheque sweep complete — everything up to date.');
      }
    } catch {
      setSweepFeedback('Could not trigger device notification sweep.');
    } finally {
      setIsSweeping(false);
    }
  };

  const handleSnoozeForHours = (hours: number) => {
    hapticTap();
    setSnoozeState(
      saveNotificationSnoozeState({
        snoozeUntil: Date.now() + hours * 60 * 60 * 1000
      })
    );
  };

  const handleResumeNotifications = () => {
    hapticTap();
    setSnoozeState(
      saveNotificationSnoozeState({
        snoozeUntil: null,
        quietHoursEnabled: false
      })
    );
  };

  const handleToggleNightQuiet = () => {
    hapticTap();
    setSnoozeState(
      saveNotificationSnoozeState({
        quietHoursEnabled: !snoozeState.quietHoursEnabled
      })
    );
  };

  const handleResolveAllOpen = () => {
    const open = inquiries.filter(i => !i.resolved);
    if (open.length === 0) return;
    if (state && onUpdateState) {
      onUpdateState({
        ...state,
        inquiries: state.inquiries.map(i => ({ ...i, resolved: true }))
      });
    } else {
      open.forEach(i => onResolveInquiry(i.id));
    }
    hapticTransactionComplete();
  };

  const handleClearResolvedInquiries = () => {
    const resolved = inquiries.filter(i => i.resolved);
    if (resolved.length === 0) return;
    resolved.forEach(i => onDeleteInquiry(i.id));
    hapticTap();
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!party.trim() || !detail.trim()) return;

    onAddInquiry({
      date: todayISO(),
      party: party.trim(),
      phone: phone.trim() || '—',
      detail: detail.trim(),
      urgency
    });

    setParty('');
    setPhone('');
    setDetail('');
    setAddModalOpen(false);
  };

  const handleQuickBypassGatePass = (txn: Transaction) => {
    hapticTransactionComplete();
    if (onAttachGatePass) {
      onAttachGatePass(txn.id);
    }
  };

  const muteStatus = getActiveNotificationMuteStatus();
  const totalAlertsCount =
    undeliveredConfirmed.length +
    lowStockAlerts.length +
    openInquiriesCount +
    chequeAlerts.length +
    batchAlerts.length;

  return (
    <div className="space-y-5 max-w-4xl max-w-full overflow-x-hidden break-words font-mono pb-24 sm:pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3 font-sans">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-700 dark:text-amber-400 shrink-0">
            <Bell size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-serif font-black text-xl text-[var(--text)]">
                {t('inquiries_title')}
              </h2>
              <span className="text-xs text-[var(--text-dim)] font-mono tabular-nums">
                · {totalAlertsCount} Actionable
              </span>
            </div>
            <p className="text-xs text-[var(--text-dim)]">
              Gate dispatch alerts, cheques, batch watch, quiet hours & client inquiries
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {state && (
            <button
              type="button"
              onClick={handleRunAlertSweep}
              disabled={isSweeping}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-bold text-xs transition active:scale-95 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw size={14} className={isSweeping ? 'animate-spin text-amber-600 dark:text-amber-400' : 'text-amber-600 dark:text-amber-400'} />
              <span>{isSweeping ? 'Sweeping...' : 'Check Alerts & 48h Cheques'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs uppercase shadow-xs transition active:scale-95 font-sans cursor-pointer hover:brightness-105 whitespace-nowrap"
          >
            <Plus size={15} />
            <span>{t('add_inquiry')}</span>
          </button>
        </div>
      </div>

      {/* Sweep feedback toast */}
      {sweepFeedback && (
        <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-800 dark:text-sky-300 flex items-center justify-between gap-2">
          <span>{sweepFeedback}</span>
          <button
            type="button"
            onClick={() => setSweepFeedback(null)}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
            aria-label="Dismiss notice"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Quiet Hours & Snooze Control Bar + Search */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
        <div className="md:col-span-5 relative flex items-center">
          <Search size={14} className="absolute left-3 text-[var(--text-dim)] pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Filter alerts by party, cheque #, batch, or stock..."
            className="w-full h-10 pl-9 pr-8 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] focus:border-[var(--yellow)] text-xs text-[var(--text)] outline-none font-sans"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 p-1 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              aria-label="Clear filter"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="md:col-span-7 p-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0 px-1">
            {muteStatus.muted ? (
              <BellOff size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <Bell size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <span className="font-semibold text-[var(--text)] truncate font-sans">
              {muteStatus.reason === 'snoozed' && muteStatus.untilIso
                ? `Snoozed until ${new Date(muteStatus.untilIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : muteStatus.reason === 'quiet_hours'
                ? 'Night Quiet Active (10 PM–7 AM)'
                : 'Device Alerts Active'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => handleSnoozeForHours(1)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                muteStatus.reason === 'snoozed'
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Snooze 1h
            </button>
            <button
              type="button"
              onClick={() => handleSnoozeForHours(3)}
              className="px-2.5 py-1 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
            >
              3h
            </button>
            <button
              type="button"
              onClick={handleToggleNightQuiet}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                snoozeState.quietHoursEnabled
                  ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                  : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <Moon size={11} />
              <span>Night 10PM–7AM</span>
            </button>
            {(muteStatus.muted || snoozeState.quietHoursEnabled) && (
              <button
                type="button"
                onClick={handleResumeNotifications}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
              >
                Resume
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Segmented Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
            activeTab === 'all'
              ? 'bg-[var(--yellow)] text-black shadow-xs'
              : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
          }`}
        >
          <span>All Alerts</span>
          <span className="opacity-75 font-mono">({totalAlertsCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('gatepass')}
          className={`px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
            activeTab === 'gatepass'
              ? 'bg-[var(--yellow)] text-black shadow-xs'
              : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
          }`}
        >
          <Clock size={13} />
          <span>Gate Pass</span>
          <span className="opacity-75 font-mono">({undeliveredConfirmed.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('inquiries')}
          className={`px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
            activeTab === 'inquiries'
              ? 'bg-[var(--yellow)] text-black shadow-xs'
              : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
          }`}
        >
          <Bell size={13} />
          <span>Inquiries</span>
          <span className="opacity-75 font-mono">({filteredInquiries.length})</span>
        </button>

        {lowStockAlerts.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveTab('stock')}
            className={`px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
              activeTab === 'stock'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            <AlertTriangle size={13} />
            <span>Low Stock</span>
            <span className="opacity-80 font-mono">({lowStockAlerts.length})</span>
          </button>
        )}

        {chequeAlerts.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveTab('cheques')}
            className={`px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
              activeTab === 'cheques'
                ? 'bg-[var(--yellow)] text-black shadow-xs'
                : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            <CreditCard size={13} />
            <span>Cheques</span>
            <span className="opacity-80 font-mono">({chequeAlerts.length})</span>
          </button>
        )}

        {batchAlerts.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveTab('batches')}
            className={`px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
              activeTab === 'batches'
                ? 'bg-[var(--yellow)] text-black shadow-xs'
                : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            <Layers size={13} />
            <span>Batch Watch</span>
            <span className="opacity-80 font-mono">({batchAlerts.length})</span>
          </button>
        )}
      </div>

      {/* Dedicated Push Notifications & Mobile Device Permissions Access Hub */}
      <MobilePermissionsCard
        language={language}
        appState={state}
        onNavigate={onNavigate ? (v) => onNavigate(v) : undefined}
      />

      {/* SECTION: PRODUCTION BATCH MARGIN & URGENCY WATCH */}
      {(activeTab === 'all' || activeTab === 'batches') && batchAlerts.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <Layers size={14} />
              <span className="tabular-nums">Batch Margin & Cheque Watch ({batchAlerts.length})</span>
            </span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('batch_tracking')}
                className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline flex items-center gap-1 font-sans cursor-pointer"
              >
                <span>Open Batch Dashboard</span>
                <ArrowRight size={12} />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {batchAlerts.slice(0, activeTab === 'batches' ? 30 : 4).map(alert => (
              <div
                key={alert.batchId}
                className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
                  alert.severity === 'critical'
                    ? 'bg-rose-500/10 border-rose-500/35'
                    : 'bg-amber-500/10 border-amber-500/35'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sm text-[var(--text)]">
                      {alert.batchId}
                    </span>
                    <span className="text-[11px] text-[var(--text-dim)] tabular-nums">
                      {alert.orderCount} order{alert.orderCount > 1 ? 's' : ''} · {alert.totalUnits} pcs
                    </span>
                  </div>
                  <div
                    className={`text-[11px] font-semibold font-sans tabular-nums ${
                      alert.severity === 'critical'
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {alert.reason}
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                    Sales: Rs {fmt(alert.totalValue)} · Cost: Rs {fmt(alert.totalCost)}
                  </div>
                </div>

                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('batch_tracking', alert.batchId)}
                    className="px-3 py-1.5 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-bold text-xs flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <span>Inspect</span>
                    <ArrowRight size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: CHEQUES CLEARANCE & DISHONOUR ALERTS */}
      {(activeTab === 'all' || activeTab === 'cheques') && chequeAlerts.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <CreditCard size={14} />
              <span className="tabular-nums">Cheques Clearance & Dishonour Watch ({chequeAlerts.length})</span>
            </span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('cheques')}
                className="text-[11px] text-amber-700 dark:text-amber-400 hover:underline flex items-center gap-1 font-sans cursor-pointer"
              >
                <span>Open Cheques Registry</span>
                <ArrowRight size={12} />
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {chequeAlerts.map(c => {
              const isBounced = c.status === 'bounced';
              return (
                <div
                  key={c.id}
                  className={`p-3.5 rounded-2xl border text-xs flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    isBounced
                      ? 'bg-rose-500/10 border-rose-500/40'
                      : 'bg-amber-500/10 border-amber-500/40'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isBounced
                          ? 'bg-rose-500/20 text-rose-700 dark:text-rose-400'
                          : 'bg-amber-500/20 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      <CreditCard size={18} />
                    </div>

                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap tabular-nums">
                        <span className="font-bold text-sm text-[var(--text)] font-mono">
                          Chq #{c.chequeNo} ({c.bankName || 'Bank'})
                        </span>
                        <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                          Rs {fmt(c.amount)}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            isBounced
                              ? 'text-rose-700 dark:text-rose-300'
                              : c.status === 'overdue'
                              ? 'text-amber-800 dark:text-amber-300'
                              : 'text-amber-700 dark:text-yellow-300'
                          }`}
                        >
                          {isBounced
                            ? '· BOUNCED · REVERSAL POSTED'
                            : c.status === 'overdue'
                            ? `· OVERDUE BY ${Math.abs(c.daysRemaining)} DAYS`
                            : c.daysRemaining === 0
                            ? '· DUE TODAY'
                            : `· DUE IN ${c.daysRemaining} DAY${c.daysRemaining > 1 ? 'S' : ''}`}
                        </span>
                      </div>

                      <div className="text-xs text-[var(--text-dim)] flex items-center gap-1.5 flex-wrap">
                        <span>Flow:</span>
                        <strong className="text-emerald-700 dark:text-emerald-400">{c.customerLedgerName || c.payerParty}</strong>
                        {c.supplierName && (
                          <>
                            <ArrowRight size={12} />
                            <span>Endorsed to:</span>
                            <strong className="text-sky-700 dark:text-sky-400">{c.supplierName}</strong>
                          </>
                        )}
                        {c.batchId && onNavigate && (
                          <button
                            type="button"
                            onClick={() => onNavigate('batch_tracking', c.batchId)}
                            className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 border border-sky-500/30 text-[10px] font-mono font-bold cursor-pointer"
                            title="Inspect batch run"
                          >
                            {c.batchId}
                          </button>
                        )}
                      </div>

                      {isBounced ? (
                        <p className="text-[11px] text-rose-700 dark:text-rose-300 font-sans">
                          Auto-reversal applied: Customer receivable and raw supplier payable were restored.
                        </p>
                      ) : (
                        <p className="text-[11px] text-amber-800 dark:text-amber-300/90 font-sans tabular-nums">
                          Maturity date: {c.chequeDate}. Confirm whether this cheque cleared or bounced.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-end md:self-center font-sans shrink-0">
                    {!isBounced && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleQuickChequeAction(c.chequeNo, 'cleared')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer shadow-xs whitespace-nowrap"
                        >
                          Mark Cleared
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickChequeAction(c.chequeNo, 'bounced')}
                          className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer shadow-xs whitespace-nowrap"
                        >
                          Mark Bounced
                        </button>
                      </>
                    )}

                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('cheques')}
                        className="p-1.5 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                        title="View in Cheques Management"
                      >
                        <ExternalLink size={15} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 1: ACTIONABLE GATE PASS REQUIRED CARDS */}
      {(activeTab === 'all' || activeTab === 'gatepass') && undeliveredConfirmed.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <Clock size={14} />
              <span className="tabular-nums">Gate Pass Required ({undeliveredConfirmed.length})</span>
            </span>
            <span className="text-[10px] text-[var(--text-dim)] lowercase font-sans">
              upload delivery photo or bilty to complete dispatch
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {undeliveredConfirmed.map(u => (
              <div
                key={u.id}
                className="p-4 rounded-2xl bg-[var(--panel)] border border-amber-500/40 hover:border-amber-500 transition-all space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--steel-line)] pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-black bg-[var(--yellow)] px-2.5 py-0.5 rounded-lg tabular-nums">
                      Order #{u.id}
                    </span>
                    <span className="font-bold text-sm text-[var(--text)] font-sans">
                      {u.factory || 'Walk-in Customer'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs tabular-nums">
                    <span className="text-[var(--text-dim)]">{u.date}</span>
                    <span className="font-bold text-amber-700 dark:text-amber-400">{fmt(u.total)}</span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1 min-w-0">
                    <div className="text-[var(--text)] font-sans line-clamp-1">
                      {u.itemsSummary || `${u.itemCount} items booked`}
                    </div>
                    <div className="text-[11px] text-[var(--text-dim)] font-sans">
                      Awaiting Outward Gate Pass · Requires signed delivery challan or vehicle pass
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setUploadTxn(u)}
                      className="px-3.5 py-2 rounded-xl bg-[var(--yellow)] hover:brightness-105 text-black font-bold text-xs flex items-center gap-1.5 transition active:scale-95 shadow-xs cursor-pointer touch-manipulation whitespace-nowrap"
                    >
                      <UploadCloud size={14} />
                      <span>Attach Gate Pass</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickBypassGatePass(u)}
                      className="px-2.5 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-emerald-500 text-[var(--text-dim)] hover:text-emerald-700 dark:hover:text-emerald-400 text-xs font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                      title="Mark delivery slip verified without photo"
                    >
                      <Check size={14} />
                      <span className="hidden sm:inline">Quick Verify</span>
                    </button>

                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('transactions')}
                        className="p-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
                        title="View in Transactions view"
                      >
                        <ArrowRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 2: LOW STOCK INVENTORY ALERTS */}
      {(activeTab === 'all' || activeTab === 'stock') && lowStockAlerts.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-red-400 uppercase tracking-wider">
            <AlertTriangle size={14} />
            <span className="tabular-nums">Critical Raw Material Inventory Warnings ({lowStockAlerts.length})</span>
          </div>

          <div className="space-y-2">
            {lowStockAlerts.map(({ item, level }) => (
              <div
                key={item.id || item.name}
                className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-rose-500/20 text-rose-700 dark:text-red-400 flex items-center justify-center shrink-0">
                    <AlertTriangle size={16} />
                  </div>
                  <div className="min-w-0">
                    <strong className="text-[var(--text)] text-sm font-sans block truncate">{item.name}</strong>
                    <span className="text-[11px] text-rose-700 dark:text-red-300 tabular-nums">
                      Balance: {level.unitLabel === 'pcs' ? Math.round(level.available) : level.available.toFixed(1)} {level.unitLabel} remaining (Below reorder level: {level.threshold} {level.unitLabel})
                    </span>
                  </div>
                </div>

                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('raw_material')}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs uppercase transition cursor-pointer shrink-0 self-end sm:self-auto whitespace-nowrap"
                  >
                    Order from Mill
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 3: BUYER & WORKSHOP INQUIRIES */}
      {(activeTab === 'all' || activeTab === 'inquiries') && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[var(--text-dim)] uppercase tracking-wider">
            <span className="tabular-nums">Customer Phone Inquiries & Orders Log ({filteredInquiries.length})</span>
            <div className="flex items-center gap-2 font-sans normal-case">
              {openInquiriesCount > 0 && (
                <button
                  type="button"
                  onClick={handleResolveAllOpen}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                >
                  Resolve All Open ({openInquiriesCount})
                </button>
              )}
              {resolvedInquiriesCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearResolvedInquiries}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-600 dark:hover:text-rose-400 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  Clear Resolved ({resolvedInquiriesCount})
                </button>
              )}
            </div>
          </div>

          {filteredInquiries.length === 0 ? (
            <div className="text-center py-12 bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl text-[var(--text-dim)] text-xs space-y-1">
              <p>{normalizedQuery ? 'No inquiries match your search filter.' : 'No active customer inquiries logged.'}</p>
              <p className="text-[11px]">Tap "+ Add Inquiry" above to record customer phone calls or quotes.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredInquiries.map(inq => {
                const phoneDigits = (inq.phone || '').replace(/[^0-9+]/g, '');
                return (
                  <div
                    key={inq.id}
                    className={`bg-[var(--panel)] border rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 transition-all ${
                      inq.resolved
                        ? 'opacity-65 border-[var(--steel-line)]'
                        : 'border-[var(--steel-line)] hover:border-[var(--yellow)]'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center text-amber-700 dark:text-[var(--yellow)] shrink-0">
                        <Bell size={17} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-[var(--text)] font-sans">{inq.party}</span>
                          {phoneDigits.length >= 7 ? (
                            <a
                              href={`tel:${phoneDigits}`}
                              className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400 hover:underline font-mono font-semibold tabular-nums"
                              title="Call customer"
                            >
                              <Phone size={11} />
                              <span>{inq.phone}</span>
                            </a>
                          ) : (
                            <span className="text-xs text-[var(--text-dim)] font-mono">{inq.phone}</span>
                          )}
                          <span
                            className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-md ${
                              inq.urgency === 'urgent'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-red-400 border border-rose-500/35'
                                : inq.urgency === 'high'
                                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-400 border border-amber-500/35'
                                : 'bg-[var(--panel-raised)] text-[var(--text-dim)]'
                            }`}
                          >
                            {inq.urgency}
                          </span>
                          {inq.resolved && (
                            <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 rounded-md flex items-center gap-1">
                              <CheckCircle2 size={11} />
                              <span>Resolved</span>
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-[var(--text)] mt-1 font-sans leading-relaxed">{inq.detail}</div>
                        <div className="text-[10px] text-[var(--text-dim)] mt-1 tabular-nums">Logged: {inq.date}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                      {!inq.resolved && (
                        <button
                          type="button"
                          onClick={() => onResolveInquiry(inq.id)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/45 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-400 text-xs font-bold uppercase transition cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle size={13} />
                          <span>Resolve</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onDeleteInquiry(inq.id)}
                        className="p-1.5 rounded-xl border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-600 dark:hover:text-red-400 hover:border-rose-400/50 transition cursor-pointer"
                        title="Delete inquiry"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Add Inquiry Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4 font-mono overflow-y-auto animate-in fade-in duration-150">
          <div className="w-full max-w-md max-w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 sm:p-6 shadow-2xl">
            <h3 className="font-serif font-bold text-base text-[var(--text)] mb-3 font-sans">{t('add_inquiry')}</h3>
            <form onSubmit={handleAddSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold tracking-wider mb-1">Party / Buyer Name</label>
                <input
                  type="text"
                  required
                  value={party}
                  onChange={e => setParty(e.target.value)}
                  placeholder="e.g. Lahore Electric Store (Kashif Sb)"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold tracking-wider mb-1">Contact Phone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold tracking-wider mb-1">Inquiry Details</label>
                <textarea
                  required
                  rows={3}
                  value={detail}
                  onChange={e => setDetail(e.target.value)}
                  placeholder="Inquired about rate for 500 pcs 24 inch heavy gauge ceiling fan rods..."
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold tracking-wider mb-1">Urgency</label>
                <select
                  value={urgency}
                  onChange={e => setUrgency(e.target.value as any)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                >
                  <option value="normal">Normal</option>
                  <option value="high">High Priority</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-[var(--yellow)] text-black font-bold uppercase text-xs shadow-xs hover:brightness-105 transition cursor-pointer"
                >
                  Save Inquiry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Direct Gate Pass Upload Modal from Notifications */}
      {uploadTxn && (
        <GatePassUploadModal
          transaction={uploadTxn}
          language={language}
          companyName={companyName}
          onClose={() => setUploadTxn(null)}
          onConfirmUpload={(id, gatePass) => {
            if (onAttachGatePass) {
              onAttachGatePass(id, gatePass);
            }
            setUploadTxn(null);
          }}
        />
      )}
    </div>
  );
};
