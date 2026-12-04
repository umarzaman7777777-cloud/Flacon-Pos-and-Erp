import React, { useState, useMemo } from 'react';
import {
  RotateCcw,
  Plus,
  Wrench,
  Image as ImageIcon,
  Search,
  X,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  PackageCheck,
  Flame,
  Clock,
  LayoutGrid,
  Table as TableIcon,
  RefreshCw,
  Receipt
} from 'lucide-react';
import { ProductReturn, Factory, Product, Transaction, ScrapBuyer, AppLanguage } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, todayISO, downloadCSV, exportTablePDF } from '../utils/helpers';
import { exportTableJPG } from '../utils/exportManager';
import {
  ReturnLifecycleTimeline,
  computeTurnaroundMs,
  formatDurationMs,
  formatLifecycleStamp
} from './ReturnLifecycleTimeline';
import { LogReturnModal, RETURN_REASON_CHIPS } from './LogReturnModal';
import { computeAllReturnsNetLossGain } from '../utils/returnScrapMath';

interface ProductReturnsViewProps {
  returns: ProductReturn[];
  factories: Factory[];
  products: Product[];
  transactions?: Transaction[];
  scrapBuyers?: ScrapBuyer[];
  language: AppLanguage;
  companyName: string;
  onLogReturn: (entry: Omit<ProductReturn, 'id' | 'status'>) => boolean | void;
  onResolveReturn: (
    id: string,
    resolution: 'reworked' | 'scrapped',
    notes?: string,
    extra?: {
      reworkCost?: number;
      logReworkExpense?: boolean;
      logScrapRecovery?: boolean;
      scrapBuyerName?: string;
      scrapWeightKg?: number;
      scrapRatePerKg?: number;
      scrapAmount?: number;
    }
  ) => void;
  onReopenReturn?: (id: string) => void;
  onDeleteReturn?: (id: string) => void;
}

type ReturnStatusFilter = 'all' | 'pending' | 'reworked' | 'scrapped';
type DateWindow = 'all' | 'today' | '7d' | '30d';
type SortMode = 'pending_first' | 'newest' | 'highest_qty';
type DisplayMode = 'cards' | 'table';

const getReturnProductName = (r: ProductReturn): string =>
  r.productName || r.product || 'Product';

const getReturnQty = (r: ProductReturn): number =>
  Math.max(1, Number(r.qty ?? r.quantity ?? 1) || 1);

export const ProductReturnsView: React.FC<ProductReturnsViewProps> = ({
  returns,
  factories,
  products,
  transactions = [],
  scrapBuyers = [],
  language,
  companyName,
  onLogReturn,
  onResolveReturn,
  onReopenReturn,
  onDeleteReturn
}) => {
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [resolveModalItem, setResolveModalItem] = useState<ProductReturn | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductReturn | null>(null);

  // Filters & View State
  const [statusFilter, setStatusFilter] = useState<ReturnStatusFilter>('all');
  const [customerFilter, setCustomerFilter] = useState<string>('all');
  const [reasonFilter, setReasonFilter] = useState<string>('all');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [sortMode, setSortMode] = useState<SortMode>('pending_first');
  const [searchQuery, setSearchQuery] = useState('');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('cards');

  // Resolve Return Form State
  const [resolutionChoice, setResolutionChoice] = useState<'reworked' | 'scrapped'>('reworked');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [reworkCostInput, setReworkCostInput] = useState('');
  const [logReworkToExpense, setLogReworkToExpense] = useState(false);
  const [logScrapToLedger, setLogScrapToLedger] = useState(false);
  const [scrapBuyerNameInput, setScrapBuyerNameInput] = useState('');
  const [scrapWeightInput, setScrapWeightInput] = useState('');
  const [scrapRateInput, setScrapRateInput] = useState('');
  const [scrapAmountInput, setScrapAmountInput] = useState('');

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;
  const today = todayISO();

  const productPriceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.name.trim().toLowerCase(), Number(p.price) || 0);
    }
    return map;
  }, [products]);

  const estimateReturnValue = (r: ProductReturn): number => {
    const pName = getReturnProductName(r).trim().toLowerCase();
    const price = productPriceMap.get(pName) || 0;
    return price * getReturnQty(r);
  };

  // All customer/factory names appearing in factories or historical returns
  const customerOptions = useMemo(() => {
    const set = new Set<string>();
    factories.forEach(f => {
      if (f.name) set.add(f.name);
    });
    returns.forEach(r => {
      if (r.factory) set.add(r.factory);
    });
    set.add('Walk-in Customer');
    return Array.from(set);
  }, [factories, returns]);

  // Unique reasons for filter dropdown
  const reasonFilterOptions = useMemo(() => {
    const set = new Set<string>(RETURN_REASON_CHIPS.slice(0, 3));
    returns.forEach(r => {
      const trimmed = String(r.reason ?? '').trim();
      if (trimmed) set.add(trimmed);
    });
    return Array.from(set);
  }, [returns]);

  const netLossGainSummary = useMemo(
    () => computeAllReturnsNetLossGain(returns, scrapBuyers),
    [returns, scrapBuyers]
  );

  const formatSignedCurrency = (val: number) => {
    if (val > 0) return `+${fmt(val)}`;
    if (val < 0) return `-${fmt(Math.abs(val))}`;
    return fmt(0);
  };

  // KPI Metrics
  const kpiStats = useMemo(() => {
    const totalBatches = returns.length;
    let totalPcs = 0;
    let totalEstValue = 0;
    let totalProcessingCost = 0;
    let processingCostCount = 0;
    let totalReworkCost = 0;

    let pendingCount = 0;
    let pendingPcs = 0;

    let reworkedCount = 0;
    let reworkedPcs = 0;

    let scrappedCount = 0;
    let scrappedPcs = 0;
    let scrappedEstValue = 0;

    for (const r of returns) {
      const q = getReturnQty(r);
      const val = estimateReturnValue(r);
      const procCost = Math.max(0, Number(r.estimatedProcessingCost) || 0);
      const rewCost = Math.max(0, Number(r.reworkCost) || 0);

      totalPcs += q;
      totalEstValue += val;
      if (procCost > 0) {
        totalProcessingCost += procCost;
        processingCostCount++;
      }
      if (rewCost > 0) {
        totalReworkCost += rewCost;
      }

      if (r.status === 'pending') {
        pendingCount++;
        pendingPcs += q;
      } else if (r.resolution === 'reworked') {
        reworkedCount++;
        reworkedPcs += q;
      } else if (r.resolution === 'scrapped') {
        scrappedCount++;
        scrappedPcs += q;
        scrappedEstValue += val;
      }
    }

    const resolvedTotalPcs = reworkedPcs + scrappedPcs;
    const recoveryRate = resolvedTotalPcs > 0 ? Math.round((reworkedPcs / resolvedTotalPcs) * 100) : 0;

    return {
      totalBatches,
      totalPcs,
      totalEstValue,
      totalProcessingCost,
      processingCostCount,
      totalReworkCost,
      pendingCount,
      pendingPcs,
      reworkedCount,
      reworkedPcs,
      scrappedCount,
      scrappedPcs,
      scrappedEstValue,
      recoveryRate
    };
  }, [returns, productPriceMap]);

  // Filtered + Sorted Returns
  const filteredReturns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayMs = new Date(`${today}T00:00:00`).getTime();

    const list = returns.filter(r => {
      if (statusFilter === 'pending' && r.status !== 'pending') return false;
      if (statusFilter === 'reworked' && !(r.status === 'resolved' && r.resolution === 'reworked')) {
        return false;
      }
      if (statusFilter === 'scrapped' && !(r.status === 'resolved' && r.resolution === 'scrapped')) {
        return false;
      }

      if (customerFilter !== 'all' && r.factory !== customerFilter) return false;

      if (reasonFilter !== 'all') {
        const retReason = String(r.reason ?? '').trim().toLowerCase();
        if (retReason !== reasonFilter.toLowerCase()) return false;
      }

      if (dateWindow !== 'all') {
        if (!r.date) return false;
        if (dateWindow === 'today' && r.date !== today) return false;
        if (dateWindow === '7d' || dateWindow === '30d') {
          const ms = Date.parse(`${r.date}T00:00:00`);
          const maxMs = (dateWindow === '7d' ? 7 : 30) * 24 * 60 * 60 * 1000;
          if (isNaN(ms) || todayMs - ms > maxMs || ms > todayMs + 86400000) return false;
        }
      }

      if (q) {
        const haystack = [
          getReturnProductName(r),
          r.factory,
          r.reason,
          r.originalOrderId,
          r.resolutionNotes,
          r.date
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'pending_first') {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return (b.date || '').localeCompare(a.date || '');
      }
      if (sortMode === 'highest_qty') {
        return getReturnQty(b) - getReturnQty(a);
      }
      return (b.date || '').localeCompare(a.date || '');
    });
  }, [returns, statusFilter, customerFilter, reasonFilter, dateWindow, searchQuery, sortMode, today]);

  const hasActiveFilters =
    statusFilter !== 'all' ||
    customerFilter !== 'all' ||
    reasonFilter !== 'all' ||
    dateWindow !== 'all' ||
    searchQuery.trim() !== '' ||
    sortMode !== 'pending_first';

  const resetFilters = () => {
    setStatusFilter('all');
    setCustomerFilter('all');
    setReasonFilter('all');
    setDateWindow('all');
    setSearchQuery('');
    setSortMode('pending_first');
  };

  const openLogModal = () => {
    setLogModalOpen(true);
  };

  const openResolveModal = (item: ProductReturn) => {
    setResolveModalItem(item);
    setResolutionChoice(item.resolution || 'reworked');
    setResolutionNotes(item.resolutionNotes || '');
    setReworkCostInput(
      item.reworkCost
        ? String(item.reworkCost)
        : item.estimatedProcessingCost
        ? String(item.estimatedProcessingCost)
        : ''
    );
    setLogReworkToExpense(false);
    setLogScrapToLedger(false);
    const defaultBuyer = scrapBuyers[0];
    setScrapBuyerNameInput(defaultBuyer?.name || '');
    setScrapWeightInput('');
    setScrapRateInput(defaultBuyer?.defaultRate ? String(defaultBuyer.defaultRate) : '');
    setScrapAmountInput('');
  };

  const handleResolveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveModalItem) return;
    const costNum = parseFloat(reworkCostInput) || 0;
    const scrapAmt =
      parseFloat(scrapAmountInput) ||
      Math.round((parseFloat(scrapWeightInput) || 0) * (parseFloat(scrapRateInput) || 0));

    onResolveReturn(
      resolveModalItem.id,
      resolutionChoice,
      resolutionNotes.trim() || undefined,
      resolutionChoice === 'reworked' && costNum > 0
        ? { reworkCost: costNum, logReworkExpense: logReworkToExpense }
        : resolutionChoice === 'scrapped' && logScrapToLedger && scrapBuyerNameInput && scrapAmt > 0
        ? {
            logScrapRecovery: true,
            scrapBuyerName: scrapBuyerNameInput,
            scrapWeightKg: parseFloat(scrapWeightInput) || undefined,
            scrapRatePerKg: parseFloat(scrapRateInput) || undefined,
            scrapAmount: scrapAmt
          }
        : undefined
    );
    setResolveModalItem(null);
    setResolutionNotes('');
    setReworkCostInput('');
    setLogReworkToExpense(false);
    setLogScrapToLedger(false);
    setScrapWeightInput('');
    setScrapAmountInput('');
  };

  const handleExportCSV = () => {
    const headers = [
      'Date',
      'Product',
      'Quantity',
      'Customer/Workshop',
      'Order Ref',
      'Defect Reason',
      'Est. Processing Cost (Rs)',
      'Status',
      'Resolution',
      'Resolution Notes'
    ];
    const rows = filteredReturns.map(r => [
      r.date,
      getReturnProductName(r),
      getReturnQty(r),
      r.factory || 'Walk-in Customer',
      r.originalOrderId ? `#${r.originalOrderId}` : '—',
      r.reason || '—',
      r.estimatedProcessingCost && r.estimatedProcessingCost > 0 ? r.estimatedProcessingCost : 0,
      r.status,
      r.resolution || '—',
      r.resolutionNotes || '—'
    ]);
    downloadCSV('Product_Returns_Log', headers, rows);
  };

  const handleExportPDF = () => {
    const headers = ['Date', 'Product', 'Qty', 'Customer', 'Reason', 'Est. Cost', 'Status', 'Resolution'];
    const rows = filteredReturns.map(r => [
      r.date,
      getReturnProductName(r),
      String(getReturnQty(r)),
      r.factory || 'Walk-in Customer',
      r.reason || '—',
      r.estimatedProcessingCost && r.estimatedProcessingCost > 0 ? fmt(r.estimatedProcessingCost) : '—',
      r.status,
      r.resolution || '—'
    ]);
    const totalProcCost = filteredReturns.reduce(
      (s, r) => s + (Math.max(0, Number(r.estimatedProcessingCost) || 0)),
      0
    );
    exportTablePDF(
      'Defect & Product Returns Log',
      headers,
      rows,
      'Product_Returns_Log',
      'landscape',
      companyName,
      undefined,
      `Showing ${filteredReturns.length} returns (${filteredReturns.reduce((s, r) => s + getReturnQty(r), 0)} pcs · Est. Processing Cost: ${fmt(totalProcCost)})`
    );
  };

  const handleExportJPG = async () => {
    const headers = ['Date', 'Product', 'Qty', 'Customer', 'Reason', 'Est. Cost', 'Status', 'Resolution'];
    const rows = filteredReturns.map(r => [
      r.date,
      getReturnProductName(r),
      String(getReturnQty(r)),
      r.factory || 'Walk-in Customer',
      r.reason || '—',
      r.estimatedProcessingCost && r.estimatedProcessingCost > 0 ? fmt(r.estimatedProcessingCost) : '—',
      r.status,
      r.resolution || '—'
    ]);
    const totalProcCost = filteredReturns.reduce(
      (s, r) => s + (Math.max(0, Number(r.estimatedProcessingCost) || 0)),
      0
    );
    await exportTableJPG(
      'Defect & Product Returns Log',
      headers,
      rows,
      'Product_Returns_Log',
      companyName,
      'Quality Control & Defect Replacements',
      `Showing ${filteredReturns.length} returns (${filteredReturns.reduce((s, r) => s + getReturnQty(r), 0)} pcs · Est. Processing Cost: ${fmt(totalProcCost)})`
    );
  };

  return (
    <div className="space-y-5 font-mono max-w-full overflow-x-hidden break-words">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3 font-sans">
        <div>
          <h2 className="font-serif font-black text-xl text-[var(--text)]">{t('returns_title')}</h2>
          <p className="text-xs text-[var(--text-dim)]">{t('returns_sub')}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap font-mono">
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            CSV
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            PDF
          </button>
          <button
            type="button"
            onClick={handleExportJPG}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-500 hover:text-black transition cursor-pointer whitespace-nowrap shrink-0"
            title="Export High-Resolution JPG Image"
          >
            <ImageIcon size={13} />
            <span>JPG</span>
          </button>
          <button
            type="button"
            onClick={openLogModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase shadow hover:bg-amber-400 transition active:scale-95 font-sans cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={14} />
            <span>{t('log_return')}</span>
          </button>
        </div>
      </div>

      {/* 5 Interactive KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`text-left p-4 rounded-xl border transition cursor-pointer ${
            statusFilter === 'all'
              ? 'bg-amber-500/10 border-amber-500/60 shadow-sm'
              : 'bg-[var(--panel)] border-[var(--steel-line)] hover:border-[var(--yellow)]/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Total Returned</span>
            <RotateCcw size={13} className="text-amber-700 dark:text-amber-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-[var(--text)] mt-1 tabular-nums">
            {kpiStats.totalPcs.toLocaleString()} pcs
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {kpiStats.totalBatches} batches
            {kpiStats.totalEstValue > 0 ? ` · ~${fmt(kpiStats.totalEstValue)}` : ''}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
          className={`text-left p-4 rounded-xl border transition cursor-pointer ${
            statusFilter === 'pending'
              ? 'bg-amber-500/15 border-amber-500 shadow-sm'
              : kpiStats.pendingCount > 0
              ? 'bg-[var(--panel)] border-amber-500/50 hover:border-amber-500'
              : 'bg-[var(--panel)] border-[var(--steel-line)] hover:border-[var(--yellow)]/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Pending QC</span>
            <Clock size={13} className="text-amber-700 dark:text-amber-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {kpiStats.pendingPcs.toLocaleString()} pcs
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {kpiStats.pendingCount} awaiting inspection
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'reworked' ? 'all' : 'reworked')}
          className={`text-left p-4 rounded-xl border transition cursor-pointer ${
            statusFilter === 'reworked'
              ? 'bg-emerald-500/15 border-emerald-500 shadow-sm'
              : 'bg-[var(--panel)] border-[var(--steel-line)] hover:border-emerald-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Reworked &amp; Restocked</span>
            <PackageCheck size={13} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {kpiStats.reworkedPcs.toLocaleString()} pcs
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {kpiStats.reworkedCount} resolved · {kpiStats.recoveryRate}% recovery
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'scrapped' ? 'all' : 'scrapped')}
          className={`text-left p-4 rounded-xl border transition cursor-pointer ${
            statusFilter === 'scrapped'
              ? 'bg-red-500/15 border-red-500 shadow-sm'
              : 'bg-[var(--panel)] border-[var(--steel-line)] hover:border-red-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Scrapped / Write-Off</span>
            <Flame size={13} className="text-red-700 dark:text-red-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-red-700 dark:text-red-400 mt-1 tabular-nums">
            {kpiStats.scrappedPcs.toLocaleString()} pcs
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {kpiStats.scrappedCount} written off
            {kpiStats.scrappedEstValue > 0 ? ` · ~${fmt(kpiStats.scrappedEstValue)}` : ''}
          </div>
        </button>

        <div className="p-4 rounded-xl border bg-[var(--panel)] border-[var(--steel-line)] col-span-2 md:col-span-1">
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Est. Processing Cost</span>
            <Receipt size={13} className="text-amber-700 dark:text-amber-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-amber-700 dark:text-[var(--yellow)] mt-1 tabular-nums">
            {fmt(kpiStats.totalProcessingCost)}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {kpiStats.processingCostCount > 0
              ? `${kpiStats.processingCostCount} batches tracked`
              : 'Hidden handling & QC cost'}
            {kpiStats.totalReworkCost > 0 ? ` · Rework: ${fmt(kpiStats.totalReworkCost)}` : ''}
          </div>
        </div>
      </div>

      {/* Pending QC Banner */}
      {kpiStats.pendingCount > 0 && statusFilter !== 'pending' && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <AlertTriangle size={16} className="text-amber-700 dark:text-amber-400 shrink-0" />
            <span className="text-[var(--text)] font-sans">
              <strong className="tabular-nums">{kpiStats.pendingCount}</strong> return batch
              {kpiStats.pendingCount > 1 ? 'es' : ''} (<strong className="tabular-nums">{kpiStats.pendingPcs} pcs</strong>) awaiting quality inspection and stock resolution.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
              className="px-3 py-1.5 rounded-lg border border-amber-500/50 bg-[var(--panel)] text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap shrink-0"
            >
              Show Pending ({kpiStats.pendingCount})
            </button>
            <button
              type="button"
              onClick={() => {
                const firstPending = returns.find(r => r.status === 'pending');
                if (firstPending) openResolveModal(firstPending);
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold uppercase hover:bg-amber-400 cursor-pointer whitespace-nowrap shrink-0"
            >
              Inspect Next
            </button>
          </div>
        </div>
      )}

      {/* Search, Status Tabs, Customer Filter & View Mode Toolbar */}
      <div className="p-3 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-0 w-full sm:min-w-[200px]">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search product, customer, defect reason, or order #..."
              className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <select
            value={customerFilter}
            onChange={e => setCustomerFilter(e.target.value)}
            aria-label="Filter by customer or workshop"
            className="w-full sm:w-auto bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] sm:max-w-[200px]"
          >
            <option value="all">All Customers / Workshops</option>
            {customerOptions.map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={reasonFilter}
            onChange={e => setReasonFilter(e.target.value)}
            aria-label="Filter by return reason"
            className="w-full sm:w-auto bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] sm:max-w-[185px]"
          >
            <option value="all">All Reasons</option>
            {reasonFilterOptions.map(rf => (
              <option key={rf} value={rf}>
                {rf}
              </option>
            ))}
          </select>

          <select
            value={dateWindow}
            onChange={e => setDateWindow(e.target.value as DateWindow)}
            aria-label="Filter by date range"
            className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
          >
            <option value="all">All Dates</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>

          <select
            value={sortMode}
            onChange={e => setSortMode(e.target.value as SortMode)}
            aria-label="Sort returns"
            className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
          >
            <option value="pending_first">Pending QC First</option>
            <option value="newest">Newest First</option>
            <option value="highest_qty">Highest Qty</option>
          </select>

          <div className="flex items-center p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <button
              type="button"
              onClick={() => setDisplayMode('cards')}
              className={`p-1.5 rounded-md cursor-pointer transition ${
                displayMode === 'cards'
                  ? 'bg-[var(--yellow)] text-black'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
              title="Card View"
              aria-label="Card View"
            >
              <LayoutGrid size={13} />
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('table')}
              className={`p-1.5 rounded-md cursor-pointer transition ${
                displayMode === 'table'
                  ? 'bg-[var(--yellow)] text-black'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
              title="Compact Table View"
              aria-label="Compact Table View"
            >
              <TableIcon size={13} />
            </button>
          </div>
        </div>

        {/* Status Segmented Tabs + Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: `All (${kpiStats.totalBatches})` },
                { id: 'pending', label: `Pending QC (${kpiStats.pendingCount})` },
                { id: 'reworked', label: `Reworked (${kpiStats.reworkedCount})` },
                { id: 'scrapped', label: `Scrapped (${kpiStats.scrappedCount})` }
              ] as Array<{ id: ReturnStatusFilter; label: string }>
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-[var(--yellow)] text-black'
                    : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="px-2.5 py-1 rounded-lg border border-[var(--steel-line)] text-[11px] font-semibold text-amber-700 dark:text-[var(--yellow)] hover:bg-[var(--panel-raised)] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw size={11} />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Returns Display: Empty / Cards / Table */}
      {filteredReturns.length === 0 ? (
        <div className="text-center py-12 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl text-[var(--text-dim)] text-xs space-y-2">
          <div>
            {hasActiveFilters
              ? 'No product returns match the active filters.'
              : 'No defective returns logged. Quality assurance is optimal.'}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer text-xs"
            >
              Clear Filters
            </button>
          )}
        </div>
      ) : displayMode === 'cards' ? (
        <div className="space-y-3">
          {filteredReturns.map(r => {
            const isPending = r.status === 'pending';
            const isReworked = r.status === 'resolved' && r.resolution === 'reworked';
            const productName = getReturnProductName(r);
            const retQty = getReturnQty(r);
            const estValue = estimateReturnValue(r);

            return (
              <div
                key={r.id}
                className={`bg-[var(--panel)] border rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-sm ${
                  isPending ? 'border-amber-500/40' : 'border-[var(--steel-line)]'
                }`}
              >
                <div className="flex items-start gap-3 flex-1 w-full min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                      isPending
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-400'
                        : isReworked
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                        : 'bg-red-500/15 border-red-500/40 text-red-700 dark:text-red-400'
                    }`}
                  >
                    {isPending ? (
                      <Clock size={16} />
                    ) : isReworked ? (
                      <CheckCircle2 size={16} />
                    ) : (
                      <Flame size={16} />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="font-bold text-sm text-[var(--text)] font-sans">
                        {productName}
                      </span>
                      <span className="text-xs font-bold text-amber-700 dark:text-[var(--yellow)] tabular-nums">
                        · {retQty} pcs
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          isPending
                            ? 'text-amber-700 dark:text-amber-400'
                            : isReworked
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        · {isPending ? 'Pending QC' : isReworked ? 'Reworked & Restocked' : 'Scrapped'}
                      </span>
                      {estValue > 0 && (
                        <span className="text-[11px] text-[var(--text-dim)] tabular-nums">
                          · Est. {fmt(estValue)}
                        </span>
                      )}
                      {r.estimatedProcessingCost && r.estimatedProcessingCost > 0 && (
                        <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                          · Proc. Cost: {fmt(r.estimatedProcessingCost)}
                        </span>
                      )}
                      {(() => {
                        const netInfo = netLossGainSummary.byReturnId.get(r.id);
                        if (!netInfo || (netInfo.estimatedProcessingCost <= 0 && netInfo.recoveredScrapValue <= 0)) {
                          return null;
                        }
                        return (
                          <>
                            {netInfo.recoveredScrapValue > 0 && (
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                · Scrap: {fmt(netInfo.recoveredScrapValue)}
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-bold tabular-nums ${
                                netInfo.outcome === 'gain'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : netInfo.outcome === 'loss'
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-[var(--text-dim)]'
                              }`}
                            >
                              · Net: {formatSignedCurrency(netInfo.netDifference)}
                            </span>
                          </>
                        );
                      })()}
                    </div>

                    <div className="text-xs text-[var(--text-dim)] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>
                        Customer: <strong className="text-[var(--text)]">{r.factory || 'Walk-in Customer'}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Date: {r.date}</span>
                      {r.originalOrderId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-700 dark:text-sky-400">
                            Order #{r.originalOrderId}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="text-xs text-red-700 dark:text-red-400 mt-0.5">
                      Reason: {r.reason || 'Unspecified'}
                    </div>

                    {r.resolution && (
                      <div
                        className={`text-[11px] mt-0.5 ${
                          isReworked
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        Resolution: {r.resolution === 'reworked' ? 'Reworked & Restocked' : 'Scrapped / Write-off'}
                        {r.reworkCost ? ` · Rework Cost: ${fmt(r.reworkCost)}` : ''}
                      </div>
                    )}

                    {r.status === 'resolved' && <ReturnLifecycleTimeline item={r} compact />}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                  {isPending ? (
                    <button
                      type="button"
                      onClick={() => openResolveModal(r)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase shadow hover:bg-amber-400 transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Wrench size={13} />
                      <span>Resolve Return</span>
                    </button>
                  ) : (
                    onReopenReturn && (
                      <button
                        type="button"
                        onClick={() => onReopenReturn(r.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[11px] font-semibold text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer whitespace-nowrap shrink-0"
                        title="Reopen to Pending QC (reverses stock restock if reworked)"
                      >
                        <RefreshCw size={12} />
                        <span>Reopen</span>
                      </button>
                    )
                  )}

                  {onDeleteReturn && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(r)}
                      className="p-1.5 rounded-lg border border-[var(--steel-line)] text-red-700 dark:text-red-400 hover:bg-red-500/10 transition cursor-pointer"
                      title="Delete Return"
                      aria-label={`Delete return for ${productName}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="border border-[var(--steel-line)] rounded-xl overflow-x-auto bg-[var(--panel)] ledger-scroll-container ledger-card-shell">
          <table className="w-full text-left text-xs border-collapse sm:min-w-[820px] ledger-responsive-table">
            <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] uppercase text-[10px] border-b border-[var(--steel-line)]">
              <tr>
                <th className="p-3 whitespace-nowrap">Date</th>
                <th className="p-3">Product</th>
                <th className="p-3 text-right whitespace-nowrap">Qty</th>
                <th className="p-3">Customer / Workshop</th>
                <th className="p-3">Return Reason</th>
                <th className="p-3 text-right whitespace-nowrap">Est. Proc. Cost</th>
                <th className="p-3 whitespace-nowrap">Status &amp; Lifecycle</th>
                <th className="p-3 text-center whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--steel-line)]">
              {filteredReturns.map(r => {
                const isPending = r.status === 'pending';
                const isReworked = r.status === 'resolved' && r.resolution === 'reworked';
                const productName = getReturnProductName(r);
                const retQty = getReturnQty(r);
                const turnaround = formatDurationMs(computeTurnaroundMs(r));
                return (
                  <tr key={r.id} className="hover:bg-[var(--panel-raised)]/50">
                    <td className="p-3 whitespace-nowrap tabular-nums" data-label="Date" data-card-role="header-row">
                      <span>{r.date}</span>
                    </td>
                    <td className="p-3 font-semibold text-[var(--text)] font-sans" data-label="Product" data-card-role="primary">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span>{productName}</span>
                        {r.originalOrderId && (
                          <span className="text-[10px] font-mono text-sky-700 dark:text-sky-400 shrink-0">
                            #{r.originalOrderId}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-right font-bold text-amber-700 dark:text-[var(--yellow)] tabular-nums whitespace-nowrap" data-label="Quantity" data-card-role="metric">
                      <span>{retQty} pcs</span>
                    </td>
                    <td className="p-3 font-sans text-[var(--text)]" data-label="Customer / Workshop" data-card-role="metric">
                      <span>{r.factory || 'Walk-in Customer'}</span>
                    </td>
                    <td className="p-3 text-red-700 dark:text-red-400" data-label="Return Reason" data-card-role="detail">
                      <span>{r.reason || '—'}</span>
                    </td>
                    <td className="p-3 text-right font-semibold text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap" data-label="Est. Proc. Cost" data-card-role="metric">
                      <span>
                        {r.estimatedProcessingCost && r.estimatedProcessingCost > 0
                          ? fmt(r.estimatedProcessingCost)
                          : '—'}
                      </span>
                    </td>
                    <td className="p-3 whitespace-nowrap" data-label="Status & Lifecycle" data-card-role="metric">
                      <div className="text-right sm:text-left">
                        <span
                          className={`text-[11px] font-bold uppercase ${
                            isPending
                              ? 'text-amber-700 dark:text-amber-400'
                              : isReworked
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {isPending ? 'Pending QC' : isReworked ? 'Reworked' : 'Scrapped'}
                        </span>
                        {!isPending && (
                          <div className="text-[10px] text-[var(--text-dim)] tabular-nums mt-0.5">
                            {formatLifecycleStamp(r.loggedAt, r.date)} →{' '}
                            {r.resolvedAt ? formatLifecycleStamp(r.resolvedAt) : 'Done'}
                            {turnaround ? ` (${turnaround})` : ''}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-center whitespace-nowrap" data-label="Actions" data-card-role="actions">
                      <div className="flex items-center justify-end sm:justify-center gap-1.5">
                        {isPending ? (
                          <button
                            type="button"
                            onClick={() => openResolveModal(r)}
                            className="px-2.5 py-1 rounded bg-[var(--yellow)] text-black font-bold text-[11px] uppercase cursor-pointer whitespace-nowrap"
                          >
                            Resolve
                          </button>
                        ) : (
                          onReopenReturn && (
                            <button
                              type="button"
                              onClick={() => onReopenReturn(r.id)}
                              className="px-2 py-1 rounded border border-[var(--steel-line)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
                            >
                              Reopen
                            </button>
                          )
                        )}
                        {onDeleteReturn && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="p-1 rounded text-red-700 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                            title="Delete Return"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Shared Log Return Modal (includes Estimated Processing Cost) */}
      <LogReturnModal
        isOpen={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        products={products}
        factories={factories}
        returns={returns}
        transactions={transactions}
        language={language}
        onLogReturn={onLogReturn}
      />

      {/* Resolve Return Modal */}
      {resolveModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono">
          <div className="w-full max-w-md max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                Resolve Defect Return
              </h3>
              <button
                type="button"
                onClick={() => setResolveModalItem(null)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                aria-label="Close resolve modal"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-dim)] mb-1">
              <strong className="text-[var(--text)]">{getReturnProductName(resolveModalItem)}</strong> (
              <span className="tabular-nums">{getReturnQty(resolveModalItem)} pcs</span>) from{' '}
              <strong className="text-[var(--text)]">{resolveModalItem.factory || 'Walk-in Customer'}</strong>
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs mb-3">
              <span className="text-red-700 dark:text-red-400">
                Reason: {resolveModalItem.reason || 'Unspecified'}
              </span>
              {resolveModalItem.estimatedProcessingCost && resolveModalItem.estimatedProcessingCost > 0 && (
                <span className="text-amber-700 dark:text-amber-400 font-semibold tabular-nums">
                  · Est. Processing Cost: {fmt(resolveModalItem.estimatedProcessingCost)}
                </span>
              )}
            </div>

            <form onSubmit={handleResolveSubmit} className="space-y-3 text-xs">
              <div className="space-y-2">
                <label className="block text-[10px] text-[var(--text-dim)] uppercase">
                  Resolution Decision
                </label>

                <button
                  type="button"
                  onClick={() => setResolutionChoice('reworked')}
                  className={`w-full text-left p-3 rounded-lg border cursor-pointer transition ${
                    resolutionChoice === 'reworked'
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-[var(--steel-line)] bg-[var(--panel-raised)]/40 hover:border-[var(--yellow)]/50'
                  }`}
                >
                  <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                    <PackageCheck size={14} className="text-emerald-700 dark:text-emerald-400" />
                    <span>Rework &amp; Restock (+{getReturnQty(resolveModalItem)} pcs)</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)] mt-0.5 font-sans">
                    Items are repaired or repainted and restored directly into finished goods stock.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setResolutionChoice('scrapped')}
                  className={`w-full text-left p-3 rounded-lg border cursor-pointer transition ${
                    resolutionChoice === 'scrapped'
                      ? 'border-red-500 bg-red-500/10'
                      : 'border-[var(--steel-line)] bg-[var(--panel-raised)]/40 hover:border-red-500/50'
                  }`}
                >
                  <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                    <Flame size={14} className="text-red-700 dark:text-red-400" />
                    <span>Total Write-Off &amp; Scrap</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)] mt-0.5 font-sans">
                    Items are unrecoverable; written off from finished goods and sent to scrap yard.
                  </div>
                </button>
              </div>

              {resolutionChoice === 'reworked' && (
                <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                      Rework Cost (Optional Rs)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={reworkCostInput}
                      onChange={e => setReworkCostInput(e.target.value)}
                      placeholder="e.g. 450 (re-coating / welding cost)"
                      className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-1.5 text-xs text-[var(--text)] tabular-nums"
                    />
                  </div>
                  {parseFloat(reworkCostInput) > 0 && (
                    <label className="flex items-center gap-2 text-[11px] text-[var(--text)] cursor-pointer font-sans">
                      <input
                        type="checkbox"
                        checked={logReworkToExpense}
                        onChange={e => setLogReworkToExpense(e.target.checked)}
                        className="accent-[var(--yellow)]"
                      />
                      <span>Also record {fmt(parseFloat(reworkCostInput))} in Daily Expenses (Repair/Rework)</span>
                    </label>
                  )}
                </div>
              )}

              {resolutionChoice === 'scrapped' && scrapBuyers.length > 0 && (
                <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                  <label className="flex items-center gap-2 text-[11px] text-[var(--text)] cursor-pointer font-sans font-semibold">
                    <input
                      type="checkbox"
                      checked={logScrapToLedger}
                      onChange={e => setLogScrapToLedger(e.target.checked)}
                      className="accent-[var(--yellow)]"
                    />
                    <span>Record recovered scrap sale in Scrap Ledger</span>
                  </label>

                  {logScrapToLedger && (
                    <div className="space-y-2 pt-1">
                      <div>
                        <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                          Scrap Buyer
                        </label>
                        <select
                          value={scrapBuyerNameInput}
                          onChange={e => {
                            const name = e.target.value;
                            setScrapBuyerNameInput(name);
                            const b = scrapBuyers.find(sb => sb.name === name);
                            if (b?.defaultRate) {
                              setScrapRateInput(String(b.defaultRate));
                              const w = parseFloat(scrapWeightInput) || 0;
                              if (w > 0) setScrapAmountInput(String(Math.round(w * b.defaultRate)));
                            }
                          }}
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                        >
                          {scrapBuyers.map(sb => (
                            <option key={sb.name} value={sb.name}>
                              {sb.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                            Weight (kg)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={scrapWeightInput}
                            onChange={e => {
                              const wStr = e.target.value;
                              setScrapWeightInput(wStr);
                              const w = parseFloat(wStr) || 0;
                              const r = parseFloat(scrapRateInput) || 0;
                              if (w > 0 && r > 0) setScrapAmountInput(String(Math.round(w * r)));
                            }}
                            placeholder="kg"
                            className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs text-[var(--text)] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                            Rs / kg
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={scrapRateInput}
                            onChange={e => {
                              const rStr = e.target.value;
                              setScrapRateInput(rStr);
                              const w = parseFloat(scrapWeightInput) || 0;
                              const r = parseFloat(rStr) || 0;
                              if (w > 0 && r > 0) setScrapAmountInput(String(Math.round(w * r)));
                            }}
                            placeholder="Rs/kg"
                            className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs text-[var(--text)] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                            Scrap Value (Rs)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={scrapAmountInput}
                            onChange={e => setScrapAmountInput(e.target.value)}
                            placeholder="Rs"
                            className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
                          />
                        </div>
                      </div>

                      {(() => {
                        const procCost = Math.max(0, Number(resolveModalItem.estimatedProcessingCost) || 0);
                        const recVal = Math.max(0, parseFloat(scrapAmountInput) || 0);
                        if (procCost <= 0 && recVal <= 0) return null;
                        const net = recVal - procCost;
                        return (
                          <div className="text-[11px] font-mono border-t border-[var(--steel-line)] pt-1.5 flex items-center justify-between tabular-nums">
                            <span className="text-[var(--text-dim)]">Projected Net Loss/Gain:</span>
                            <span
                              className={`font-bold ${
                                net > 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : net < 0
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-[var(--text)]'
                              }`}
                            >
                              {formatSignedCurrency(net)}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                  Resolution Notes
                </label>
                <input
                  type="text"
                  value={resolutionNotes}
                  onChange={e => setResolutionNotes(e.target.value)}
                  placeholder="e.g. Sent for re-powder coating & inspected"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)]"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResolveModalItem(null)}
                  className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase text-xs shadow hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                >
                  Save Resolution
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono">
          <div className="w-full max-w-sm bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-500/15 border border-red-500/40 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  Delete Product Return?
                </h3>
                <p className="text-xs text-[var(--text-dim)] mt-1">
                  <strong className="text-[var(--text)]">{getReturnProductName(deleteTarget)}</strong> (
                  {getReturnQty(deleteTarget)} pcs · {deleteTarget.factory || 'Walk-in'}) will be moved to the Recycle Bin.
                  {deleteTarget.status === 'resolved' && deleteTarget.resolution === 'reworked'
                    ? ' Restocked units will be reversed.'
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onDeleteReturn) onDeleteReturn(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="flex-1 py-2 rounded-lg bg-red-600 text-white font-bold text-xs uppercase hover:bg-red-500 cursor-pointer whitespace-nowrap"
              >
                Move to Bin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
