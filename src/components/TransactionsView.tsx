import React, { useState, useMemo, useEffect } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine
} from 'recharts';
import {
  CreditCard,
  Check,
  Trash2,
  Search,
  Download,
  FileDown,
  FileText,
  Printer,
  Image as ImageIcon,
  Eye,
  ShieldCheck,
  ShieldAlert,
  UploadCloud,
  Lock,
  List,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  Package,
  DollarSign,
  Clock,
  ExternalLink,
  Info,
  Barcode,
  Copy,
  CheckCheck,
  Truck,
  Tag,
  Hash,
  Calculator,
  History,
  Boxes,
  Scale,
  ArrowRight,
  Calendar,
  Factory,
  AlertTriangle,
  TrendingUp,
  Layers,
  Sparkles,
  Milestone,
  CheckCircle2,
  ArrowUpRight,
  Filter,
  Zap,
  Activity,
  X,
  PlusCircle,
  ArrowUpDown,
  Building,
  QrCode,
  MessageCircle,
  MessageSquare
} from 'lucide-react';
import {
  Transaction,
  AppLanguage,
  CustomerPayment,
  GatePassData,
  RawSupplier,
  RawStockItem,
  Product,
  Expense,
  ProductionProjectCostEstimate,
  Factory as FactoryAccount
} from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, downloadCSV } from '../utils/helpers';
import { openExportModal } from '../utils/exportSettingsHelper';
import { exportPayloadWithCustomizerPDF } from './ExportCustomizerModal';
import { TransactionPdfModal } from './TransactionPdfModal';
import { GatePassUploadModal } from './GatePassUploadModal';
import { GatePassViewerModal } from './GatePassViewerModal';
import { UnifiedGateReceiptsModal } from './UnifiedGateReceiptsModal';
import { OrderDetailsModal } from './OrderDetailsModal';
import { ThermalPrintLogModal } from './ThermalPrintLogModal';
import { BatchPrintQueueModal } from './BatchPrintQueueModal';
import { BatchLabelModal } from './BatchLabelModal';
import { getNextGateSequence } from '../utils/gateSequenceManager';
import { printThermalReceiptDocument, parseTransactionItems } from '../utils/transactionPdf';
import { exportSingleTransactionJPG } from '../utils/exportManager';
import {
  getPrintLogs,
  subscribeToPrintLogs,
  getPrintSummaryMap,
  ThermalPrintLogEntry
} from '../utils/printLogManager';
import {
  computeBatchProfitabilityDataset,
  resolveEffectiveBatchId
} from '../utils/batchProfitability';
import { shareOrderOnWhatsApp, resolveOrderClientContact } from '../utils/whatsappShare';
import {
  formatMultiplePendingOrdersSms,
  resolveFactorySmsTarget,
  shareCustomTextViaSms,
  shareOrderViaSms
} from '../utils/smsShare';
import { hapticTap } from '../utils/haptics';

interface TransactionsViewProps {
  transactions: Transaction[];
  customerPayments: CustomerPayment[];
  factories?: FactoryAccount[];
  rawSuppliers?: RawSupplier[];
  rawStock?: RawStockItem[];
  products?: Product[];
  expenses?: Expense[];
  productionProjects?: ProductionProjectCostEstimate[];
  language: AppLanguage;
  companyName: string;
  onConfirmOrder: (id: string) => void;
  onRecordPayment: (txnId: string, amount: number, method: string, detail: string) => void;
  onAttachGatePass: (id: string, gatePass?: GatePassData) => void;
  onNilOrder: (id: string) => void;
  onDeleteTransaction: (id: string) => void;
  onBookNewOrder?: () => void;
  onOpenTaxReportModal?: () => void;
}

type BatchPriorityLevel = 'urgent' | 'normal' | 'backlog';
type BatchSortMode = 'urgent_first' | 'normal_first' | 'backlog_first' | 'newest';

const BATCH_PRIORITY_META: Record<
  BatchPriorityLevel,
  { label: 'Urgent' | 'Normal' | 'Backlog'; badgeClass: string }
> = {
  urgent: {
    label: 'Urgent',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35'
  },
  normal: {
    label: 'Normal',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30'
  },
  backlog: {
    label: 'Backlog',
    badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35'
  }
};

const getBatchPriorityRank = (priority: BatchPriorityLevel, mode: BatchSortMode): number => {
  if (mode === 'backlog_first') {
    return priority === 'backlog' ? 0 : priority === 'urgent' ? 1 : 2;
  }
  if (mode === 'normal_first') {
    return priority === 'normal' ? 0 : priority === 'urgent' ? 1 : 2;
  }
  return priority === 'urgent' ? 0 : priority === 'normal' ? 1 : 2;
};

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  transactions,
  customerPayments,
  factories = [],
  rawSuppliers = [],
  rawStock = [],
  products = [],
  expenses = [],
  productionProjects = [],
  language,
  companyName,
  onConfirmOrder,
  onRecordPayment,
  onAttachGatePass,
  onNilOrder,
  onDeleteTransaction,
  onBookNewOrder,
  onOpenTaxReportModal
}) => {
  const [activeMainTab, setActiveMainTab] = useState<'orders' | 'batch_history'>('orders');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [batchSearchTerm, setBatchSearchTerm] = useState<string>('');
  const [trendMetricMode, setTrendMetricMode] = useState<'per_order' | 'cumulative'>('per_order');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'pending' | 'with_gp' | 'awaiting_gp' | 'ready_confirm'>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [customerFilter, setCustomerFilter] = useState<string>('all');
  const [batchFilter, setBatchFilter] = useState<string>('all');
  const [batchSortBy, setBatchSortBy] = useState<BatchSortMode>('urgent_first');
  const [dateRangeFilter, setDateRangeFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [sortBy, setSortBy] = useState<
    'newest' | 'oldest' | 'highest_total' | 'highest_due' | 'order_id' | 'priority_urgent' | 'priority_normal' | 'priority_backlog'
  >('newest');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [expandedBatchRowIds, setExpandedBatchRowIds] = useState<Set<string>>(new Set());
  const [copiedBatchText, setCopiedBatchText] = useState<{ id: string; field: string } | null>(null);
  
  // Modals state
  const [inspectOrderTxn, setInspectOrderTxn] = useState<Transaction | null>(null);
  const [paymentModalTxn, setPaymentModalTxn] = useState<Transaction | null>(null);
  const [selectedPdfTxn, setSelectedPdfTxn] = useState<Transaction | null>(null);
  const [batchLabelTxn, setBatchLabelTxn] = useState<Transaction | null>(null);
  const [uploadGatePassTxn, setUploadGatePassTxn] = useState<Transaction | null>(null);
  const [viewGatePassTxn, setViewGatePassTxn] = useState<Transaction | null>(null);
  const [deleteConfirmTxn, setDeleteConfirmTxn] = useState<Transaction | null>(null);
  const [isUnifiedReceiptsOpen, setIsUnifiedReceiptsOpen] = useState(false);
  const [isPrintLogOpen, setIsPrintLogOpen] = useState(false);
  const [isBatchPrintModalOpen, setIsBatchPrintModalOpen] = useState(false);
  const [showBatchSelectPrompt, setShowBatchSelectPrompt] = useState(false);
  const [selectedTxnIds, setSelectedTxnIds] = useState<Set<string>>(() => new Set());
  const [printLogs, setPrintLogs] = useState<ThermalPrintLogEntry[]>(() => getPrintLogs());
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payDetail, setPayDetail] = useState('');
  const [exportingJpgId, setExportingJpgId] = useState<string | null>(null);
  const [bulkExportSuccess, setBulkExportSuccess] = useState(false);
  const [whatsappSentId, setWhatsappSentId] = useState<string | null>(null);
  const [smsSentId, setSmsSentId] = useState<string | null>(null);

  const handleShareWhatsAppOrder = async (
    txn: Transaction,
    variant: 'order' | 'invoice' = 'order'
  ) => {
    hapticTap();
    try {
      await shareOrderOnWhatsApp({
        transaction: txn,
        customerPayments,
        companyName,
        factories,
        variant
      });
      setWhatsappSentId(txn.id);
      setTimeout(() => {
        setWhatsappSentId(prev => (prev === txn.id ? null : prev));
      }, 2200);
    } catch (err) {
      console.warn('WhatsApp share error:', err);
    }
  };

  const handleShareSmsOrder = async (
    txn: Transaction,
    variant: 'order' | 'invoice' = 'order'
  ) => {
    hapticTap();
    try {
      await shareOrderViaSms({
        transaction: txn,
        customerPayments,
        companyName,
        factories,
        variant
      });
      setSmsSentId(txn.id);
      setTimeout(() => {
        setSmsSentId(prev => (prev === txn.id ? null : prev));
      }, 2200);
    } catch (err) {
      console.warn('SMS share error:', err);
    }
  };

  const [bulkSmsSent, setBulkSmsSent] = useState(false);

  const handleSharePendingSummarySms = async (targetTxns: Transaction[]) => {
    if (targetTxns.length === 0) return;
    hapticTap();
    try {
      const explicitCustomer =
        customerFilter !== 'all' && customerFilter !== '__WALK_IN__'
          ? customerFilter
          : (() => {
              const uniqueNames = Array.from(
                new Set(targetTxns.map(t => (t.factory || '').trim()).filter(Boolean))
              );
              return uniqueNames.length === 1 ? uniqueNames[0] : undefined;
            })();
      const message = formatMultiplePendingOrdersSms({
        transactions: targetTxns,
        customerPayments,
        customerLabel: explicitCustomer,
        companyName
      });
      const { smsTarget } = resolveFactorySmsTarget(explicitCustomer, factories);
      await shareCustomTextViaSms({ message, smsTarget });
      setBulkSmsSent(true);
      setTimeout(() => setBulkSmsSent(false), 2500);
    } catch (err) {
      console.warn('Bulk pending SMS share error:', err);
    }
  };

  useEffect(() => subscribeToPrintLogs(setPrintLogs), []);

  // Open specific order details or filter batch/tracking if navigated via receipt/label QR code
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const paramOrderId = url.searchParams.get('orderId');
      const paramBatchId = url.searchParams.get('batchId');
      const paramTracking = url.searchParams.get('tracking');
      if (!paramOrderId && !paramBatchId && !paramTracking) return;

      const matched = transactions.find(
        t =>
          (paramOrderId && t.id === paramOrderId) ||
          (paramTracking && t.trackingNumber === paramTracking) ||
          (paramBatchId && t.batchId === paramBatchId)
      );

      if (matched) {
        setInspectOrderTxn(matched);
      }
      if (paramBatchId || paramTracking) {
        setSearchTerm(paramBatchId || paramTracking || '');
      }

      if (matched || paramBatchId || paramTracking) {
        url.searchParams.delete('orderId');
        url.searchParams.delete('batchId');
        url.searchParams.delete('tracking');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // Ignore malformed URL environments
    }
  }, [transactions]);

  const printSummaryMap = useMemo(() => getPrintSummaryMap(printLogs), [printLogs]);

  const profitabilityDataset = useMemo(
    () =>
      computeBatchProfitabilityDataset({
        transactions,
        products,
        rawSuppliers,
        rawStock,
        expenses,
        productionProjects
      }),
    [transactions, products, rawSuppliers, rawStock, expenses, productionProjects]
  );

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const getPaidInfo = (txn: Transaction) => {
    const pays = customerPayments.filter(p => p.txnId === txn.id);
    const recordedPaid = pays.reduce((sum, p) => sum + p.amount, 0);
    // Avoid double-counting when txn.paid is already marked true after full customerPayments settlement
    const amountPaid = txn.paid ? Math.max(recordedPaid, txn.total) : Math.min(txn.total, recordedPaid);
    const due = Math.max(0, txn.total - amountPaid);
    const isPaid = due <= 0;
    const isPartial = amountPaid > 0 && due > 0;
    return {
      amountPaid,
      due,
      status: isPaid ? 'Paid' : isPartial ? 'Partial' : 'Unpaid'
    };
  };

  const parseTxnTimestamp = (txn: Transaction) => {
    if (!txn.date) return 0;
    let baseMs = 0;
    if (txn.date.includes('/')) {
      const [d, m, y] = txn.date.split('/').map(Number);
      baseMs = new Date(y, (m || 1) - 1, d || 1).getTime();
    } else {
      const parsed = new Date(txn.date).getTime();
      baseMs = Number.isNaN(parsed) ? 0 : parsed;
    }
    if (txn.time && txn.time.includes(':')) {
      const [hh, mm] = txn.time.split(':').map(v => parseInt(v, 10) || 0);
      baseMs += (hh * 60 + mm) * 60 * 1000;
    }
    return baseMs;
  };

  const customerOptions = useMemo(() => {
    const names = new Set<string>();
    let hasWalkIn = false;
    transactions.forEach(t => {
      const label = (t.factory || '').trim();
      if (label) {
        names.add(label);
      } else {
        hasWalkIn = true;
      }
    });
    const list = Array.from(names).sort((a, b) => a.localeCompare(b));
    return { list, hasWalkIn };
  }, [transactions]);

  const { batchMetadataMap, batchOptions, batchPriorityCounts } = useMemo(() => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const aggMap = new Map<
      string,
      {
        batchId: string;
        count: number;
        totalValue: number;
        latestTimestamp: number;
        pendingCount: number;
        readyConfirmCount: number;
        awaitingGatePassCount: number;
        unpaidDue: number;
        explicitPriority: BatchPriorityLevel | null;
      }
    >();

    for (const txn of transactions) {
      const bId = resolveEffectiveBatchId(txn);
      if (!bId) continue;
      const ts = parseTxnTimestamp(txn);
      const paidInfo = getPaidInfo(txn);
      const noteLower = (txn.batchNotes || '').toLowerCase();
      const notePriority: BatchPriorityLevel | null = noteLower.includes('urgent')
        ? 'urgent'
        : noteLower.includes('backlog')
        ? 'backlog'
        : noteLower.includes('normal')
        ? 'normal'
        : null;

      const existing = aggMap.get(bId);
      if (existing) {
        existing.count += 1;
        existing.totalValue += txn.total || 0;
        if (ts > existing.latestTimestamp) existing.latestTimestamp = ts;
        if (!txn.confirmed) existing.pendingCount += 1;
        if (txn.receiptUrl && !txn.confirmed) existing.readyConfirmCount += 1;
        if (!txn.receiptUrl) existing.awaitingGatePassCount += 1;
        existing.unpaidDue += paidInfo.due;
        if (notePriority && !existing.explicitPriority) existing.explicitPriority = notePriority;
      } else {
        aggMap.set(bId, {
          batchId: bId,
          count: 1,
          totalValue: txn.total || 0,
          latestTimestamp: ts,
          pendingCount: txn.confirmed ? 0 : 1,
          readyConfirmCount: txn.receiptUrl && !txn.confirmed ? 1 : 0,
          awaitingGatePassCount: txn.receiptUrl ? 0 : 1,
          unpaidDue: paidInfo.due,
          explicitPriority: notePriority
        });
      }
    }

    const metaMap = new Map<
      string,
      { batchId: string; count: number; totalValue: number; latestTimestamp: number; priority: BatchPriorityLevel }
    >();
    const counts: Record<BatchPriorityLevel, number> = { urgent: 0, normal: 0, backlog: 0 };

    for (const entry of aggMap.values()) {
      const ageDays = entry.latestTimestamp > 0 ? Math.max(0, (now - entry.latestTimestamp) / dayMs) : 0;
      let priority: BatchPriorityLevel = 'normal';
      if (
        entry.explicitPriority === 'urgent' ||
        entry.readyConfirmCount > 0 ||
        (entry.pendingCount > 0 && ageDays <= 3) ||
        (entry.unpaidDue > 0 && entry.awaitingGatePassCount > 0 && ageDays <= 3)
      ) {
        priority = 'urgent';
      } else if (
        entry.explicitPriority === 'backlog' ||
        entry.pendingCount > 0 ||
        (entry.awaitingGatePassCount > 0 && ageDays > 3)
      ) {
        priority = 'backlog';
      } else if (entry.explicitPriority === 'normal') {
        priority = 'normal';
      }

      counts[priority] += 1;
      metaMap.set(entry.batchId, {
        batchId: entry.batchId,
        count: entry.count,
        totalValue: entry.totalValue,
        latestTimestamp: entry.latestTimestamp,
        priority
      });
    }

    const sortedList = Array.from(metaMap.values()).sort((a, b) => {
      if (batchSortBy !== 'newest') {
        const rankDiff =
          getBatchPriorityRank(a.priority, batchSortBy) -
          getBatchPriorityRank(b.priority, batchSortBy);
        if (rankDiff !== 0) return rankDiff;
      }
      if (b.latestTimestamp !== a.latestTimestamp) return b.latestTimestamp - a.latestTimestamp;
      return b.batchId.localeCompare(a.batchId);
    });

    return {
      batchMetadataMap: metaMap,
      batchOptions: sortedList,
      batchPriorityCounts: counts
    };
  }, [transactions, customerPayments, batchSortBy]);

  const handleBatchSortChange = (mode: BatchSortMode) => {
    setBatchSortBy(mode);
    if (mode === 'urgent_first') setSortBy('priority_urgent');
    else if (mode === 'normal_first') setSortBy('priority_normal');
    else if (mode === 'backlog_first') setSortBy('priority_backlog');
    else setSortBy('newest');
  };

  const resetAllFilters = () => {
    setStatusFilter('all');
    setPaymentFilter('all');
    setCustomerFilter('all');
    setBatchFilter('all');
    setDateRangeFilter('all');
    setSearchTerm('');
  };

  const todayIsoDate = new Date().toISOString().split('T')[0];

  const filteredTxns = useMemo(() => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    const filtered = transactions.filter(txn => {
      // Search query
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matches =
          txn.id.toLowerCase().includes(q) ||
          (txn.factory && txn.factory.toLowerCase().includes(q)) ||
          txn.itemsSummary.toLowerCase().includes(q) ||
          (txn.sizes && txn.sizes.toLowerCase().includes(q)) ||
          (txn.gateSequenceNo && txn.gateSequenceNo.toLowerCase().includes(q)) ||
          (txn.batchId && txn.batchId.toLowerCase().includes(q)) ||
          (txn.trackingNumber && txn.trackingNumber.toLowerCase().includes(q)) ||
          (txn.itemBatches && txn.itemBatches.toLowerCase().includes(q)) ||
          (txn.itemTrackingNumbers && txn.itemTrackingNumbers.toLowerCase().includes(q));
        if (!matches) return false;
      }

      // Customer / Workshop filter
      if (customerFilter !== 'all') {
        if (customerFilter === '__WALK_IN__') {
          if (txn.factory && txn.factory.trim()) return false;
        } else if ((txn.factory || '').trim() !== customerFilter) {
          return false;
        }
      }

      // Batch ID or Priority Tier filter
      if (batchFilter !== 'all') {
        const bId = resolveEffectiveBatchId(txn);
        if (batchFilter === '__PRIORITY_URGENT__') {
          if (batchMetadataMap.get(bId)?.priority !== 'urgent') return false;
        } else if (batchFilter === '__PRIORITY_NORMAL__') {
          if (batchMetadataMap.get(bId)?.priority !== 'normal') return false;
        } else if (batchFilter === '__PRIORITY_BACKLOG__') {
          if (batchMetadataMap.get(bId)?.priority !== 'backlog') return false;
        } else if (bId !== batchFilter) {
          return false;
        }
      }

      // Date window filter
      if (dateRangeFilter !== 'all') {
        if (dateRangeFilter === 'today') {
          if (txn.date !== todayIsoDate) return false;
        } else {
          const txnMs = parseTxnTimestamp(txn);
          const daysLimit = dateRangeFilter === '7d' ? 7 : 30;
          if (!txnMs || now - txnMs > daysLimit * dayMs) return false;
        }
      }

      // Order / Dispatch Status filter
      if (statusFilter === 'confirmed' && !txn.confirmed) return false;
      if (statusFilter === 'pending' && !!txn.confirmed) return false;
      if (statusFilter === 'awaiting_gp' && !!txn.receiptUrl) return false;
      if (statusFilter === 'with_gp' && !txn.receiptUrl) return false;
      if (statusFilter === 'ready_confirm' && (!txn.receiptUrl || !!txn.confirmed)) return false;

      // Paid / Unpaid state filter
      if (paymentFilter !== 'all') {
        const info = getPaidInfo(txn);
        if (paymentFilter === 'unpaid' && info.due <= 0) return false;
        if (paymentFilter === 'paid' && info.status !== 'Paid') return false;
      }

      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === 'priority_urgent' || sortBy === 'priority_normal' || sortBy === 'priority_backlog') {
        const mode: BatchSortMode =
          sortBy === 'priority_backlog'
            ? 'backlog_first'
            : sortBy === 'priority_normal'
            ? 'normal_first'
            : 'urgent_first';
        const pA = batchMetadataMap.get(resolveEffectiveBatchId(a))?.priority || 'normal';
        const pB = batchMetadataMap.get(resolveEffectiveBatchId(b))?.priority || 'normal';
        const rankDiff = getBatchPriorityRank(pA, mode) - getBatchPriorityRank(pB, mode);
        if (rankDiff !== 0) return rankDiff;
      }
      if (sortBy === 'oldest') return parseTxnTimestamp(a) - parseTxnTimestamp(b);
      if (sortBy === 'highest_total') return (b.total || 0) - (a.total || 0);
      if (sortBy === 'highest_due') return getPaidInfo(b).due - getPaidInfo(a).due;
      if (sortBy === 'order_id') return b.id.localeCompare(a.id, undefined, { numeric: true });
      // 'newest' (and tie-breaker after batch priority)
      const diff = parseTxnTimestamp(b) - parseTxnTimestamp(a);
      return diff !== 0 ? diff : b.id.localeCompare(a.id, undefined, { numeric: true });
    });

    return sorted;
  }, [transactions, customerPayments, batchMetadataMap, searchTerm, customerFilter, batchFilter, dateRangeFilter, statusFilter, paymentFilter, sortBy, todayIsoDate]);

  // Summary Metrics (All transactions)
  const totalBookedCount = transactions.length;
  const totalBookedValue = transactions.reduce((sum, t) => sum + t.total, 0);
  const confirmedCount = transactions.filter(t => !!t.confirmed).length;
  const pendingCount = transactions.filter(t => !t.confirmed).length;
  const awaitingCount = transactions.filter(t => !t.receiptUrl).length;
  const awaitingValue = transactions.filter(t => !t.receiptUrl).reduce((sum, t) => sum + t.total, 0);
  const readyToConfirmTxns = transactions.filter(t => !!t.receiptUrl && !t.confirmed);
  const readyToConfirmCount = readyToConfirmTxns.length;
  const verifiedCount = transactions.filter(t => !!t.receiptUrl).length;
  const totalDueValue = transactions.reduce((sum, t) => sum + getPaidInfo(t).due, 0);
  const totalCollectedValue = Math.max(0, totalBookedValue - totalDueValue);
  const collectionRatePercent = totalBookedValue > 0 ? Math.round((totalCollectedValue / totalBookedValue) * 100) : 100;
  const unpaidCount = transactions.filter(t => getPaidInfo(t).due > 0).length;
  const paidCount = transactions.filter(t => getPaidInfo(t).status === 'Paid').length;
  const hasActiveFilters =
    statusFilter !== 'all' ||
    paymentFilter !== 'all' ||
    customerFilter !== 'all' ||
    batchFilter !== 'all' ||
    dateRangeFilter !== 'all' ||
    searchTerm.trim().length > 0;

  const selectedTransactions = useMemo(
    () => transactions.filter(txn => selectedTxnIds.has(txn.id)),
    [transactions, selectedTxnIds]
  );

  const selectedFilteredCount = useMemo(
    () => filteredTxns.filter(txn => selectedTxnIds.has(txn.id)).length,
    [filteredTxns, selectedTxnIds]
  );

  const allFilteredSelected = filteredTxns.length > 0 && selectedFilteredCount === filteredTxns.length;

  const selectedTotalValue = useMemo(
    () => selectedTransactions.reduce((sum, txn) => sum + (txn.total || 0), 0),
    [selectedTransactions]
  );

  const toggleSelectTxn = (id: string) => {
    setSelectedTxnIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    setShowBatchSelectPrompt(false);
  };

  const toggleSelectAllFiltered = () => {
    setSelectedTxnIds(prev => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredTxns.forEach(t => next.delete(t.id));
      } else {
        filteredTxns.forEach(t => next.add(t.id));
      }
      return next;
    });
    setShowBatchSelectPrompt(false);
  };

  const selectUnprintedFiltered = () => {
    const unprinted = filteredTxns.filter(t => !printSummaryMap[t.id]);
    if (unprinted.length === 0) return;
    setSelectedTxnIds(prev => {
      const next = new Set(prev);
      unprinted.forEach(t => next.add(t.id));
      return next;
    });
    setShowBatchSelectPrompt(false);
  };

  const selectTodaysFiltered = () => {
    const todayStr = new Date().toISOString().split('T')[0];
    const todays = filteredTxns.filter(t => t.date === todayStr);
    if (todays.length === 0) return;
    setSelectedTxnIds(prev => {
      const next = new Set(prev);
      todays.forEach(t => next.add(t.id));
      return next;
    });
    setShowBatchSelectPrompt(false);
  };

  const unprintedFilteredCount = useMemo(
    () => filteredTxns.filter(t => !printSummaryMap[t.id]).length,
    [filteredTxns, printSummaryMap]
  );

  const todaysFilteredCount = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    return filteredTxns.filter(t => t.date === todayStr).length;
  }, [filteredTxns]);

  const handleBatchPrintClick = () => {
    if (selectedTransactions.length > 0) {
      setShowBatchSelectPrompt(false);
      setIsBatchPrintModalOpen(true);
    } else {
      setShowBatchSelectPrompt(prev => !prev);
    }
  };

  // Dynamic metrics for the summary row (dynamically calculated from currently filtered transactions)
  const dynamicSummary = useMemo(() => {
    let totalQty = 0;
    let aggregateValue = 0;
    let totalPaid = 0;
    let totalDue = 0;
    let deliveredCount = 0;
    let pendingPassCount = 0;
    let totalRawCost = 0;
    let totalOverheadCost = 0;
    let totalNetProfit = 0;
    const uniqueBatchIds = new Set<string>();

    for (const txn of filteredTxns) {
      aggregateValue += (txn.total || 0);
      totalQty += (txn.itemCount || 1);
      const paidInfo = getPaidInfo(txn);
      totalPaid += paidInfo.amountPaid;
      totalDue += paidInfo.due;
      if (txn.receiptUrl) {
        deliveredCount++;
      } else {
        pendingPassCount++;
      }
      const pRow = profitabilityDataset.byTxnId[txn.id];
      if (pRow) {
        totalRawCost += pRow.rawMaterialCost;
        totalOverheadCost += pRow.productionOverhead;
        totalNetProfit += pRow.netProfit;
        uniqueBatchIds.add(pRow.batchId);
      }
    }

    const aggregateProfitMargin = aggregateValue > 0 ? (totalNetProfit / aggregateValue) * 100 : 0;

    return {
      totalOrders: filteredTxns.length,
      isFiltered: filteredTxns.length !== transactions.length,
      allOrdersCount: transactions.length,
      totalQty,
      aggregateValue,
      totalPaid,
      totalDue,
      deliveredCount,
      pendingPassCount,
      totalRawCost,
      totalOverheadCost,
      totalNetProfit,
      aggregateProfitMargin,
      uniqueBatchCount: uniqueBatchIds.size
    };
  }, [filteredTxns, transactions.length, customerPayments, profitabilityDataset]);

  const handleOpenPayModal = (txn: Transaction) => {
    const info = getPaidInfo(txn);
    setPaymentModalTxn(txn);
    setPayAmount(String(info.due));
    setPayMethod('Cash');
    setPayDetail('');
  };

  const handleSavePayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalTxn) return;
    const amt = parseFloat(payAmount);
    if (!amt || amt <= 0) return;
    onRecordPayment(paymentModalTxn.id, amt, payMethod, payDetail);
    setPaymentModalTxn(null);
  };

  const handleExportCSV = () => {
    const headers = [
      'Order ID',
      'Batch ID',
      'Date',
      'Time',
      'Customer/Factory',
      'Items',
      'Total (Rs)',
      'Raw Material Cost (Rs)',
      'Production Overhead (Rs)',
      'Batch Profitability (Rs)',
      'Status',
      'Due (Rs)',
      'Gate Pass'
    ];
    const rows = filteredTxns.map(t => {
      const info = getPaidInfo(t);
      const bId = resolveEffectiveBatchId(t);
      const batchProf = profitabilityDataset.byBatchId[bId];
      const txnProf = profitabilityDataset.byTxnId[t.id];
      return [
        t.id,
        bId,
        t.date,
        t.time,
        t.factory || 'Walk-in',
        t.itemsSummary.replace(/\n/g, '; '),
        t.total,
        batchProf?.rawMaterialCost ?? txnProf?.rawMaterialCost ?? 0,
        batchProf?.productionOverhead ?? txnProf?.productionOverhead ?? 0,
        batchProf?.netProfit ?? txnProf?.netProfit ?? 0,
        info.status,
        info.due,
        t.receiptUrl ? 'Verified & In Sales' : 'Awaiting Gate Pass'
      ];
    });
    downloadCSV('Orders_Booked_Ledger', headers, rows);
  };

  const handleExportSelectedCSV = () => {
    if (selectedTransactions.length === 0) return;
    const headers = [
      'Order ID',
      'Batch ID',
      'Date',
      'Time',
      'Customer/Factory',
      'Items',
      'Total (Rs)',
      'Paid (Rs)',
      'Due (Rs)',
      'Status',
      'Gate Pass'
    ];
    const rows = selectedTransactions.map(t => {
      const info = getPaidInfo(t);
      const bId = resolveEffectiveBatchId(t);
      return [
        t.id,
        bId,
        t.date,
        t.time,
        t.factory || 'Walk-in',
        t.itemsSummary.replace(/\n/g, '; '),
        t.total,
        info.amountPaid,
        info.due,
        info.status,
        t.receiptUrl ? 'Verified & In Sales' : 'Awaiting Gate Pass'
      ];
    });
    downloadCSV(`Selected_Orders_${selectedTransactions.length}`, headers, rows);
  };

  const selectedReadyToConfirm = useMemo(
    () => selectedTransactions.filter(t => !!t.receiptUrl && !t.confirmed),
    [selectedTransactions]
  );

  const handleConfirmReadyOrders = (targetList: Transaction[]) => {
    targetList.forEach(t => {
      if (t.receiptUrl && !t.confirmed) {
        onConfirmOrder(t.id);
      }
    });
  };

  const handleExportPDF = () => {
    const headers = ['ID', 'Batch ID', 'Date', 'Factory', 'Items', 'Total', 'Batch P/L', 'Due', 'Gate Pass'];
    const rows = filteredTxns.map(t => {
      const info = getPaidInfo(t);
      const bId = resolveEffectiveBatchId(t);
      const batchProf = profitabilityDataset.byBatchId[bId];
      const net = batchProf?.netProfit ?? 0;
      return [
        t.id,
        bId,
        t.date,
        t.factory || 'Walk-in',
        t.itemsSummary.replace(/\n/g, ' '),
        fmt(t.total),
        `${net >= 0 ? '+' : '-'}${fmt(Math.abs(net))} (${(batchProf?.marginPercent ?? 0).toFixed(1)}%)`,
        fmt(info.due),
        t.receiptUrl ? 'Verified' : 'Awaiting'
      ];
    });
    openExportModal({
      title: 'Order Booked Report',
      headers,
      rows,
      filename: 'Order_Booked_Report',
      companyName,
      subtitle: 'Authorized Sales, Batch Profitability & Order Ledger',
      defaultFormat: 'pdf',
      initialOrientation: 'landscape'
    });
  };

  const handleBulkExportOrders = () => {
    if (filteredTxns.length === 0) return;
    const headers = ['Order #', 'Batch / Priority', 'Date', 'Factory', 'Items', 'Total', 'Paid', 'Due', 'Gate Pass'];
    const rows = filteredTxns.map(txn => {
      const info = getPaidInfo(txn);
      const bId = resolveEffectiveBatchId(txn);
      const priorityKey = batchMetadataMap.get(bId)?.priority || 'normal';
      const priorityLabel = BATCH_PRIORITY_META[priorityKey].label;
      return [
        `#${txn.id}`,
        `${bId} (${priorityLabel})`,
        txn.date,
        txn.factory || 'Walk-in',
        txn.itemsSummary.replace(/\n/g, ' '),
        fmt(txn.total),
        fmt(info.amountPaid),
        fmt(info.due),
        txn.receiptUrl ? (txn.gateSequenceNo || 'Verified') : 'Awaiting'
      ];
    });

    const scopeTags: string[] = [];
    if (batchFilter !== 'all') {
      scopeTags.push(
        batchFilter === '__PRIORITY_URGENT__'
          ? 'Priority: Urgent'
          : batchFilter === '__PRIORITY_NORMAL__'
          ? 'Priority: Normal'
          : batchFilter === '__PRIORITY_BACKLOG__'
          ? 'Priority: Backlog'
          : `Batch: ${batchFilter}`
      );
    }
    if (customerFilter !== 'all') {
      scopeTags.push(customerFilter === '__WALK_IN__' ? 'Walk-in Customers' : customerFilter);
    }
    if (dateRangeFilter !== 'all') {
      scopeTags.push(`Range: ${dateRangeFilter.toUpperCase()}`);
    }

    const filterSuffix = scopeTags.length > 0 ? ` · ${scopeTags.join(' · ')}` : '';
    const balanceFooterText = `Bulk Filtered Orders: ${filteredTxns.length} · Gross Value: ${fmt(
      dynamicSummary.aggregateValue
    )} · Collected: ${fmt(dynamicSummary.totalPaid)} · Balance Due: ${fmt(dynamicSummary.totalDue)}`;

    exportPayloadWithCustomizerPDF({
      title: `Bulk Orders Export (${filteredTxns.length})${filterSuffix}`,
      headers,
      rows,
      filename: `Bulk_Orders_Export_${filteredTxns.length}_Orders_${todayIsoDate}`,
      companyName,
      subtitle: 'Bulk Filtered Production Orders & Dispatch Ledger',
      balanceFooterText,
      defaultFormat: 'pdf',
      initialOrientation: 'landscape'
    });

    setBulkExportSuccess(true);
    setTimeout(() => setBulkExportSuccess(false), 2200);
  };

  const handleExportJPG = () => {
    const headers = ['ID', 'Batch ID', 'Date', 'Factory', 'Items Summary', 'Total (PKR)', 'Batch P/L', 'Due (PKR)', 'Gate Pass'];
    const rows = filteredTxns.map(t => {
      const info = getPaidInfo(t);
      const bId = resolveEffectiveBatchId(t);
      const batchProf = profitabilityDataset.byBatchId[bId];
      const net = batchProf?.netProfit ?? 0;
      return [
        t.id,
        bId,
        t.date,
        t.factory || 'Walk-in',
        t.itemsSummary.replace(/\n/g, ' '),
        fmt(t.total),
        `${net >= 0 ? '+' : '-'}${fmt(Math.abs(net))} (${(batchProf?.marginPercent ?? 0).toFixed(1)}%)`,
        fmt(info.due),
        t.receiptUrl ? 'Verified' : 'Awaiting'
      ];
    });
    openExportModal({
      title: 'Order Booked Report',
      headers,
      rows,
      filename: 'Order_Booked_Report',
      companyName,
      subtitle: 'Authorized Sales, Batch Profitability & Order Ledger',
      defaultFormat: 'jpg',
      initialOrientation: 'landscape'
    });
  };

  const toggleRowExpand = (id: string) => {
    setExpandedRowId(prev => (prev === id ? null : id));
  };

  const toggleBatchDetails = (id: string) => {
    setExpandedBatchRowIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleCopyBatchText = (text: string, id: string, field: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text);
    }
    setCopiedBatchText({ id, field });
    setTimeout(() => {
      setCopiedBatchText(prev => (prev?.id === id && prev?.field === field ? null : prev));
    }, 2000);
  };

  const getBatchInfo = (txn: Transaction) => {
    const cleanDate = (txn.date || '').replace(/[^0-9]/g, '').slice(2, 8) || '261025';
    const cleanId = (txn.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0001';
    const effectiveBatchId = txn.batchId || `BAT-${cleanDate}-${cleanId}`;
    const trackingPrefix = (txn.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'ORD';
    const effectiveTrackingNumber = txn.trackingNumber || `TRK-${trackingPrefix}-${txn.gateSequence ? 'G' + txn.gateSequence : 'LOG'}`;
    const parsedItems = parseTransactionItems(txn);
    const itemsWithBatch = parsedItems.map((it, idx) => {
      const lineBatchId = it.batchId || `${effectiveBatchId}-L${idx + 1}`;
      const lineTrackingNumber = it.trackingNumber || `${effectiveTrackingNumber}-${String(idx + 1).padStart(2, '0')}`;
      return {
        ...it,
        lineBatchId,
        lineTrackingNumber,
      };
    });
    return {
      effectiveBatchId,
      effectiveTrackingNumber,
      itemsWithBatch,
    };
  };

  const jumpToBatchHistory = (bId: string) => {
    setSelectedBatchId(bId);
    setActiveMainTab('batch_history');
  };

  // Group all transactions by production lot / batch ID
  const { batchList, batchMap } = useMemo(() => {
    const map = new Map<string, {
      batchId: string;
      transactions: Transaction[];
      totalRods: number;
      totalValue: number;
      startDate: string;
      endDate: string;
      factories: Set<string>;
      materialsSummary: Record<string, { weightKg: number; pieces: number; unit: string }>;
    }>();

    for (const txn of transactions) {
      const bInfo = getBatchInfo(txn);
      const bId = txn.batchId || bInfo.effectiveBatchId;
      if (!bId) continue;

      if (!map.has(bId)) {
        map.set(bId, {
          batchId: bId,
          transactions: [],
          totalRods: 0,
          totalValue: 0,
          startDate: txn.date,
          endDate: txn.date,
          factories: new Set(),
          materialsSummary: {},
        });
      }

      const bEntry = map.get(bId)!;
      bEntry.transactions.push(txn);
      bEntry.totalValue += (txn.total || 0);
      if (txn.factory) bEntry.factories.add(txn.factory);

      const parsedItems = parseTransactionItems(txn);
      for (const item of parsedItems) {
        const qty = item.qty || 1;
        bEntry.totalRods += qty;

        const matchedProduct = products.find(p =>
          p.name.toLowerCase() === item.name.toLowerCase() ||
          item.name.toLowerCase().includes(p.name.toLowerCase()) ||
          p.name.toLowerCase().includes(item.name.toLowerCase())
        );

        if (matchedProduct && matchedProduct.recipe && matchedProduct.recipe.length > 0) {
          for (const rec of matchedProduct.recipe) {
            const mat = rec.material;
            if (!bEntry.materialsSummary[mat]) {
              bEntry.materialsSummary[mat] = { weightKg: 0, pieces: 0, unit: rec.weightPerUnit ? 'kg' : 'pcs' };
            }
            if (rec.weightPerUnit) {
              bEntry.materialsSummary[mat].weightKg += rec.weightPerUnit * qty;
              bEntry.materialsSummary[mat].unit = 'kg';
            }
            if (rec.itemsPerUnit) {
              bEntry.materialsSummary[mat].pieces += rec.itemsPerUnit * qty;
              if (!rec.weightPerUnit) bEntry.materialsSummary[mat].unit = 'pcs';
            }
          }
        } else {
          const lower = (item.name + ' ' + (item.size || txn.sizes || '')).toLowerCase();
          let pipeKg = 0.85;
          if (lower.includes('12"') || lower.includes('12 inch') || lower.includes('12-heavy')) pipeKg = 0.6;
          else if (lower.includes('18"') || lower.includes('18 inch') || lower.includes('18-deluxe')) pipeKg = 0.8;
          else if (lower.includes('24"') || lower.includes('24 inch') || lower.includes('24-standard')) pipeKg = 1.1;
          else if (lower.includes('30"') || lower.includes('30 inch')) pipeKg = 1.4;
          else if (lower.includes('36"') || lower.includes('36 inch') || lower.includes('36-industrial')) pipeKg = 1.8;
          else if (lower.includes('48"') || lower.includes('48 inch')) pipeKg = 2.4;
          else if (lower.includes('pedestal')) pipeKg = 1.25;

          const pipeMat = lower.includes('heavy') ? 'M.S. Heavy Pipe' : 'M.S. Steel Pipe';
          if (!bEntry.materialsSummary[pipeMat]) {
            bEntry.materialsSummary[pipeMat] = { weightKg: 0, pieces: 0, unit: 'kg' };
          }
          bEntry.materialsSummary[pipeMat].weightKg += pipeKg * qty;

          const boltMat = 'Safety Bolt & Cotter Pin';
          if (!bEntry.materialsSummary[boltMat]) {
            bEntry.materialsSummary[boltMat] = { weightKg: 0, pieces: 0, unit: 'pcs' };
          }
          bEntry.materialsSummary[boltMat].pieces += 1 * qty;

          const bushingMat = 'Rubber Bushing';
          if (!bEntry.materialsSummary[bushingMat]) {
            bEntry.materialsSummary[bushingMat] = { weightKg: 0, pieces: 0, unit: 'pcs' };
          }
          bEntry.materialsSummary[bushingMat].pieces += 1 * qty;
        }
      }
    }

    for (const entry of map.values()) {
      entry.transactions.sort((a, b) => {
        const parseD = (dStr: string) => {
          if (!dStr) return 0;
          if (dStr.includes('/')) {
            const [d, m, y] = dStr.split('/').map(Number);
            return new Date(y, m - 1, d).getTime();
          }
          return new Date(dStr).getTime();
        };
        const timeA = parseD(a.date);
        const timeB = parseD(b.date);
        if (timeA !== timeB) return timeA - timeB;
        return a.id.localeCompare(b.id);
      });
      if (entry.transactions.length > 0) {
        entry.startDate = entry.transactions[0].date;
        entry.endDate = entry.transactions[entry.transactions.length - 1].date;
      }
    }

    const list = Array.from(map.values());
    return { batchList: list, batchMap: map };
  }, [transactions, products]);

  // Selected batch object
  const currentBatch = useMemo(() => {
    if (!selectedBatchId && batchList.length > 0) {
      return batchList[0];
    }
    return batchMap.get(selectedBatchId) || batchList[0] || null;
  }, [selectedBatchId, batchList, batchMap]);

  // Timeline progression with step-by-step cumulative tracking
  const timelineMilestones = useMemo(() => {
    if (!currentBatch) return [];

    let cumRods = 0;
    let cumValue = 0;
    const cumMaterials: Record<string, { weightKg: number; pieces: number; unit: string }> = {};

    return currentBatch.transactions.map((txn, idx) => {
      const parsed = parseTransactionItems(txn);
      let orderRods = 0;
      const orderMaterials: Record<string, { weightKg: number; pieces: number; unit: string }> = {};

      for (const item of parsed) {
        const qty = item.qty || 1;
        orderRods += qty;

        const matchedProduct = products.find(p =>
          p.name.toLowerCase() === item.name.toLowerCase() ||
          item.name.toLowerCase().includes(p.name.toLowerCase()) ||
          p.name.toLowerCase().includes(item.name.toLowerCase())
        );

        if (matchedProduct && matchedProduct.recipe && matchedProduct.recipe.length > 0) {
          for (const rec of matchedProduct.recipe) {
            const mat = rec.material;
            if (!orderMaterials[mat]) orderMaterials[mat] = { weightKg: 0, pieces: 0, unit: rec.weightPerUnit ? 'kg' : 'pcs' };
            if (!cumMaterials[mat]) cumMaterials[mat] = { weightKg: 0, pieces: 0, unit: rec.weightPerUnit ? 'kg' : 'pcs' };

            if (rec.weightPerUnit) {
              const w = rec.weightPerUnit * qty;
              orderMaterials[mat].weightKg += w;
              orderMaterials[mat].unit = 'kg';
              cumMaterials[mat].weightKg += w;
              cumMaterials[mat].unit = 'kg';
            }
            if (rec.itemsPerUnit) {
              const pcs = rec.itemsPerUnit * qty;
              orderMaterials[mat].pieces += pcs;
              cumMaterials[mat].pieces += pcs;
              if (!rec.weightPerUnit) {
                orderMaterials[mat].unit = 'pcs';
                cumMaterials[mat].unit = 'pcs';
              }
            }
          }
        } else {
          const lower = (item.name + ' ' + (item.size || txn.sizes || '')).toLowerCase();
          let pipeKg = 0.85;
          if (lower.includes('12"') || lower.includes('12 inch') || lower.includes('12-heavy')) pipeKg = 0.6;
          else if (lower.includes('18"') || lower.includes('18 inch') || lower.includes('18-deluxe')) pipeKg = 0.8;
          else if (lower.includes('24"') || lower.includes('24 inch') || lower.includes('24-standard')) pipeKg = 1.1;
          else if (lower.includes('30"') || lower.includes('30 inch')) pipeKg = 1.4;
          else if (lower.includes('36"') || lower.includes('36 inch') || lower.includes('36-industrial')) pipeKg = 1.8;
          else if (lower.includes('48"') || lower.includes('48 inch')) pipeKg = 2.4;
          else if (lower.includes('pedestal')) pipeKg = 1.25;

          const pipeMat = lower.includes('heavy') ? 'M.S. Heavy Pipe' : 'M.S. Steel Pipe';
          if (!orderMaterials[pipeMat]) orderMaterials[pipeMat] = { weightKg: 0, pieces: 0, unit: 'kg' };
          if (!cumMaterials[pipeMat]) cumMaterials[pipeMat] = { weightKg: 0, pieces: 0, unit: 'kg' };
          orderMaterials[pipeMat].weightKg += pipeKg * qty;
          cumMaterials[pipeMat].weightKg += pipeKg * qty;

          const boltMat = 'Safety Bolt & Cotter Pin';
          if (!orderMaterials[boltMat]) orderMaterials[boltMat] = { weightKg: 0, pieces: 0, unit: 'pcs' };
          if (!cumMaterials[boltMat]) cumMaterials[boltMat] = { weightKg: 0, pieces: 0, unit: 'pcs' };
          orderMaterials[boltMat].pieces += 1 * qty;
          cumMaterials[boltMat].pieces += 1 * qty;

          const bushingMat = 'Rubber Bushing';
          if (!orderMaterials[bushingMat]) orderMaterials[bushingMat] = { weightKg: 0, pieces: 0, unit: 'pcs' };
          if (!cumMaterials[bushingMat]) cumMaterials[bushingMat] = { weightKg: 0, pieces: 0, unit: 'pcs' };
          orderMaterials[bushingMat].pieces += 1 * qty;
          cumMaterials[bushingMat].pieces += 1 * qty;
        }
      }

      cumRods += orderRods;
      cumValue += (txn.total || 0);

      const snapshotCumMaterials = JSON.parse(JSON.stringify(cumMaterials));

      return {
        milestoneIndex: idx + 1,
        transaction: txn,
        parsedItems: parsed,
        orderRods,
        orderMaterials,
        cumulativeRods: cumRods,
        cumulativeValue: cumValue,
        cumulativeMaterials: snapshotCumMaterials,
      };
    });
  }, [currentBatch, products]);

  // Compare batch materials against live rawStock
  const rawStockComparison = useMemo(() => {
    if (!currentBatch) return [];

    const result = [];
    const matKeys = Object.keys(currentBatch.materialsSummary);

    for (const matKey of matKeys) {
      const usage = currentBatch.materialsSummary[matKey];
      const stockItem = rawStock.find(r => {
        const rName = r.name.toLowerCase();
        const mName = matKey.toLowerCase();
        return rName.includes(mName) || mName.includes(rName.split(' ')[0]);
      });

      const isWeight = usage.unit === 'kg';
      const consumedAmount = isWeight ? usage.weightKg : usage.pieces;
      const liveStock = stockItem
        ? (isWeight ? (stockItem.weight ?? 0) : ((stockItem as any).quantity ?? stockItem.items ?? 0))
        : 0;

      const totalPool = liveStock + consumedAmount;
      const utilizationRate = totalPool > 0 ? (consumedAmount / totalPool) * 100 : 0;
      const remainingAfterBatch = Math.max(0, liveStock);

      result.push({
        materialName: matKey,
        unit: usage.unit,
        consumed: consumedAmount,
        liveStock,
        remainingAfterBatch,
        utilizationRate,
        reorderLevel: stockItem?.reorderLevel || (isWeight ? 100 : 150),
        stockCategory: stockItem?.category || (isWeight ? 'Raw Material' : 'Fittings'),
      });
    }

    return result;
  }, [currentBatch, rawStock]);

  const filteredBatches = useMemo(() => {
    if (!batchSearchTerm.trim()) return batchList;
    const q = batchSearchTerm.toLowerCase();
    return batchList.filter(b => {
      const matchesId = b.batchId.toLowerCase().includes(q);
      const matchesFactory = Array.from(b.factories).some(f => f.toLowerCase().includes(q));
      const matchesOrders = b.transactions.some(t => t.id.toLowerCase().includes(q) || t.itemsSummary.toLowerCase().includes(q));
      return matchesId || matchesFactory || matchesOrders;
    });
  }, [batchList, batchSearchTerm]);

  // Recharts Line Chart Trend Data: Material usage progression across orders in the batch
  const materialTrendChartData = useMemo(() => {
    if (!timelineMilestones || timelineMilestones.length === 0) return [];

    return timelineMilestones.map(m => {
      const txn = m.transaction;
      let pipeKg = 0;
      let bolts = 0;
      let bushings = 0;

      for (const [matName, usage] of Object.entries(m.orderMaterials)) {
        const lower = matName.toLowerCase();
        if (lower.includes('pipe') || usage.unit === 'kg') {
          pipeKg += usage.weightKg;
        } else if (lower.includes('bolt') || lower.includes('cotter')) {
          bolts += usage.pieces;
        } else if (lower.includes('bushing') || lower.includes('rubber')) {
          bushings += usage.pieces;
        }
      }

      let cumPipeKg = 0;
      let cumBolts = 0;
      let cumBushings = 0;

      for (const [cMatName, cUsage] of Object.entries(m.cumulativeMaterials)) {
        const lower = cMatName.toLowerCase();
        const u = cUsage as { weightKg: number; pieces: number; unit: string };
        if (lower.includes('pipe') || u.unit === 'kg') {
          cumPipeKg += u.weightKg;
        } else if (lower.includes('bolt') || lower.includes('cotter')) {
          cumBolts += u.pieces;
        } else if (lower.includes('bushing') || lower.includes('rubber')) {
          cumBushings += u.pieces;
        }
      }

      const pipePerRod = m.orderRods > 0 ? Number((pipeKg / m.orderRods).toFixed(2)) : 0;

      return {
        orderId: `#${txn.id}`,
        milestone: `M${m.milestoneIndex}`,
        label: `M#${m.milestoneIndex} (${txn.id})`,
        customer: txn.factory || 'Walk-in Customer',
        date: txn.date,
        time: txn.time,
        rods: m.orderRods,
        pipeKg: Number(pipeKg.toFixed(1)),
        boltsPcs: bolts,
        bushingsPcs: bushings,
        cumPipeKg: Number(cumPipeKg.toFixed(1)),
        cumBoltsPcs: cumBolts,
        cumBushingsPcs: cumBushings,
        pipePerRod,
      };
    });
  }, [timelineMilestones]);

  // Spike detection and consumption analysis
  const spikeAnalysis = useMemo(() => {
    if (materialTrendChartData.length === 0) return null;

    const maxPipeOrder = [...materialTrendChartData].sort((a, b) => b.pipeKg - a.pipeKg)[0];
    const avgPipe = materialTrendChartData.reduce((sum, d) => sum + d.pipeKg, 0) / materialTrendChartData.length;
    const maxIntensityOrder = [...materialTrendChartData].sort((a, b) => b.pipePerRod - a.pipePerRod)[0];

    const hasSpike = materialTrendChartData.some(d => d.pipeKg > avgPipe * 1.15 && materialTrendChartData.length > 1);

    return {
      maxPipeOrder,
      avgPipe: Number(avgPipe.toFixed(1)),
      maxIntensityOrder,
      hasSpike,
    };
  }, [materialTrendChartData]);

  const handleExportBatchReport = () => {
    if (!currentBatch) return;

    const headers = [
      'Record Type',
      'Ref / Step',
      'Date / Spec',
      'Entity / Material',
      'Warehouse / Qty',
      'Consumption Drawn',
      'Cumulative Lot Tally',
      'Status / Total (PKR)'
    ];

    const rows: (string | number)[][] = [];

    // Part 1: Cumulative Raw Material Consumption & Live Stock Reconciliation
    rows.push([
      '=== PART 1: RAW MATERIAL USAGE ===',
      'RAW MATERIAL RECONCILIATION',
      'Unit',
      'Warehouse Category',
      'Live Available Stock',
      'Batch Draw (Consumed)',
      'Remaining Balance (Draw %)',
      'Stock Deduction Status'
    ]);

    for (const m of rawStockComparison) {
      const isWeight = m.unit === 'kg';
      const liveStr = isWeight ? `${m.liveStock.toFixed(1)} kg` : `${m.liveStock} pcs`;
      const consumedStr = isWeight ? `${m.consumed.toFixed(1)} kg` : `${m.consumed} pcs`;
      const remainStr = isWeight ? `${m.remainingAfterBatch.toFixed(1)} kg` : `${m.remainingAfterBatch} pcs`;

      rows.push([
        '[RAW MATERIAL]',
        m.materialName,
        m.unit,
        m.stockCategory,
        liveStr,
        `-${consumedStr}`,
        `${remainStr} (${m.utilizationRate.toFixed(1)}% lot draw)`,
        'Verified In Stock'
      ]);
    }

    // Part 2: Chronological Batch Orders Timeline
    rows.push([
      '=== PART 2: ORDER TIMELINE ===',
      'CHRONOLOGICAL PRODUCTION SEQUENCE',
      'Date & Time',
      'Factory / Workshop',
      'Finished Down Rods',
      'Order Material Draw',
      'Running Milestone Total',
      'Order Amount & Gate Pass'
    ]);

    for (const m of timelineMilestones) {
      const txn = m.transaction;
      const paidInfo = getPaidInfo(txn);
      const isDelivered = !!txn.receiptUrl;

      const orderMatStr = Object.entries(m.orderMaterials)
        .map(([k, v]) => {
          const shortName = k.replace('M.S. ', '').replace(' & Cotter Pin', '').replace(' & Canopy Rings', '');
          return `${shortName}: +${v.unit === 'kg' ? v.weightKg.toFixed(1) + 'kg' : v.pieces + 'pcs'}`;
        })
        .join(', ');

      const cumMatStr = Object.entries(m.cumulativeMaterials)
        .map(([k, v]) => {
          const u = v as { weightKg: number; pieces: number; unit: string };
          const shortName = k.replace('M.S. ', '').replace(' & Cotter Pin', '').replace(' & Canopy Rings', '');
          return `${shortName}: ${u.unit === 'kg' ? u.weightKg.toFixed(1) + 'kg' : u.pieces + 'pcs'}`;
        })
        .join(', ');

      rows.push([
        `Milestone #${m.milestoneIndex}`,
        `Order #${txn.id}`,
        `${txn.date} ${txn.time}`,
        txn.factory || 'Walk-in Customer',
        `${m.orderRods} rods (${txn.itemsSummary.replace(/\n/g, '; ')})`,
        `+${orderMatStr}`,
        `Cum: ${m.cumulativeRods} rods | ${cumMatStr}`,
        `${fmt(txn.total)} (${paidInfo.status} · ${isDelivered ? 'Pass Verified' : 'Awaiting Pass'})`
      ]);
    }

    const totalSteelPipe = currentBatch.materialsSummary['M.S. Steel Pipe']
      ? `${currentBatch.materialsSummary['M.S. Steel Pipe'].weightKg.toFixed(1)} kg`
      : `${(currentBatch.totalRods * 0.9).toFixed(1)} kg`;

    const summaryFooter = `BATCH PRODUCTION SUMMARY: Batch ${currentBatch.batchId} | ${currentBatch.totalRods} Total Down Rods | Aggregate Value: ${fmt(currentBatch.totalValue)} | Total Raw Steel Consumed: ${totalSteelPipe} | Orders Processed: ${currentBatch.transactions.length} | Workshops Served: ${Array.from(currentBatch.factories).join(', ') || 'Direct Factory Work'}`;

    openExportModal({
      title: `Batch Production & Material Usage Report — ${currentBatch.batchId}`,
      headers,
      rows,
      filename: `Batch_${currentBatch.batchId}_Material_and_Timeline_Report`,
      companyName,
      subtitle: `Production Lot ${currentBatch.batchId} • Cumulative Raw Stock Reconciliation & Chronological Order Timeline`,
      balanceFooterText: summaryFooter,
      defaultFormat: 'pdf',
      initialOrientation: 'landscape'
    });
  };

  const renderBatchDetailsSection = (txn: Transaction, isDelivered: boolean) => {
    const batchInfo = getBatchInfo(txn);
    const masterBatchCopied = copiedBatchText?.id === txn.id && copiedBatchText?.field === 'master_batch';
    const masterTrackingCopied = copiedBatchText?.id === txn.id && copiedBatchText?.field === 'master_tracking';
    const allCodesCopied = copiedBatchText?.id === txn.id && copiedBatchText?.field === 'all_codes';

    return (
      <div className="space-y-3.5 p-4 rounded-xl border border-amber-500/35 bg-[var(--panel-raised)]/95 shadow-sm font-mono text-xs">
        {/* Dossier Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--steel-line)] pb-2.5">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Barcode size={16} />
            </div>
            <div>
              <div className="font-bold text-xs uppercase tracking-wider text-[var(--text)] flex items-center gap-2">
                <span>Batch & Logistics Tracking Dossier</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40">
                  Order #{txn.id}
                </span>
              </div>
              <div className="text-[10px] text-[var(--text-dim)]">
                Production Lot Serialization, Dispatch Tracking & Quality Clearance
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setBatchLabelTxn(txn)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--yellow)] text-black border border-[var(--yellow)] text-[10px] font-bold hover:brightness-110 transition cursor-pointer shadow-xs"
              title="Generate & Print QR Batch Label linked to Batch ID & Tracking Number"
            >
              <QrCode size={11} />
              <span>Print Batch Label</span>
            </button>
            <button
              type="button"
              onClick={() => jumpToBatchHistory(batchInfo.effectiveBatchId)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-700 dark:text-amber-300 hover:text-black border border-amber-500/50 text-[10px] font-bold transition cursor-pointer shadow-xs"
              title="Open full Batch History timeline & cumulative raw material usage"
            >
              <History size={11} />
              <span>Timeline & Material Usage</span>
              <ArrowRight size={11} />
            </button>
            <button
              type="button"
              onClick={() => {
                const text = `Order #${txn.id} | Batch: ${batchInfo.effectiveBatchId} | Tracking: ${batchInfo.effectiveTrackingNumber}`;
                handleCopyBatchText(text, txn.id, 'all_codes');
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-amber-500/50 text-[10px] text-[var(--text-dim)] hover:text-amber-700 dark:hover:text-amber-300 transition cursor-pointer"
              title="Copy Master Batch & Tracking IDs"
            >
              {allCodesCopied ? (
                <>
                  <CheckCheck size={11} className="text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">All Copied</span>
                </>
              ) : (
                <>
                  <Copy size={11} />
                  <span>Copy Summary</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => toggleBatchDetails(txn.id)}
              className="p-1 rounded text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] transition cursor-pointer"
              title="Hide Batch Details"
            >
              <ChevronUp size={14} />
            </button>
          </div>
        </div>

        {/* Highlight Key Badges */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {/* Master Batch Card */}
          <div className="p-3 rounded-lg border border-amber-500/30 bg-[var(--panel)] shadow-xs space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)]">
              <span className="flex items-center gap-1 font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                <Tag size={12} />
                <span>Production Batch ID</span>
              </span>
              <button
                type="button"
                onClick={() => jumpToBatchHistory(batchInfo.effectiveBatchId)}
                className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500 hover:text-black text-amber-700 dark:text-amber-300 border border-amber-500/40 font-bold flex items-center gap-1 transition cursor-pointer"
                title="View in Batch History Timeline"
              >
                <span>Timeline</span>
                <ArrowRight size={9} />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-bold text-sm text-[var(--yellow)] tracking-wider truncate">
                {batchInfo.effectiveBatchId}
              </span>
              <button
                type="button"
                onClick={() => handleCopyBatchText(batchInfo.effectiveBatchId, txn.id, 'master_batch')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--panel-raised)] hover:bg-amber-500/20 border border-[var(--steel-line)] hover:border-amber-500/40 text-[10px] text-[var(--text)] transition cursor-pointer shrink-0"
                title="Copy Batch ID"
              >
                {masterBatchCopied ? (
                  <>
                    <CheckCheck size={11} className="text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[9px]">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy size={11} />
                    <span className="text-[9px]">Copy</span>
                  </>
                )}
              </button>
            </div>
            <div className="text-[9px] text-[var(--text-dim)] flex items-center justify-between pt-0.5 border-t border-[var(--steel-line)]/40">
              <span>QA Spec: Industrial Down Rod</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓ Tolerance OK</span>
            </div>
          </div>

          {/* Master Tracking Card */}
          <div className="p-3 rounded-lg border border-purple-500/30 bg-[var(--panel)] shadow-xs space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)]">
              <span className="flex items-center gap-1 font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                <Truck size={12} />
                <span>Logistics Tracking Number</span>
              </span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/25">
                Dispatch Ref
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-bold text-sm text-purple-700 dark:text-purple-200 tracking-wider truncate">
                {batchInfo.effectiveTrackingNumber}
              </span>
              <button
                type="button"
                onClick={() => handleCopyBatchText(batchInfo.effectiveTrackingNumber, txn.id, 'master_tracking')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--panel-raised)] hover:bg-purple-500/20 border border-[var(--steel-line)] hover:border-purple-500/40 text-[10px] text-[var(--text)] transition cursor-pointer shrink-0"
                title="Copy Tracking Number"
              >
                {masterTrackingCopied ? (
                  <>
                    <CheckCheck size={11} className="text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[9px]">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy size={11} />
                    <span className="text-[9px]">Copy</span>
                  </>
                )}
              </button>
            </div>
            <div className="text-[9px] text-[var(--text-dim)] flex items-center justify-between pt-0.5 border-t border-[var(--steel-line)]/40">
              <span>Vehicle: {txn.gatePass?.vehicleNo || 'Internal Fleet'}</span>
              <span className="text-purple-700 dark:text-purple-300 font-bold">{txn.gatePass?.driverName ? `Driver: ${txn.gatePass.driverName}` : 'Driver Assigned'}</span>
            </div>
          </div>

          {/* Clearance & Gate Pass Info */}
          <div className="p-3 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] shadow-xs space-y-1.5 sm:col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)]">
              <span className="flex items-center gap-1 font-bold uppercase tracking-wider text-[var(--text)]">
                <ShieldCheck size={12} className={isDelivered ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'} />
                <span>Gate Clearance Status</span>
              </span>
              <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${
                isDelivered
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30'
              }`}>
                {isDelivered ? 'Cleared' : 'Awaiting'}
              </span>
            </div>
            <div className="text-xs font-bold text-[var(--text)] truncate">
              {txn.gateSequenceNo || txn.gatePass?.gateSequenceNo || (isDelivered ? 'Verified Gate Pass' : 'Pending Pass Upload')}
            </div>
            <div className="text-[9px] text-[var(--text-dim)] flex items-center justify-between pt-0.5 border-t border-[var(--steel-line)]/40">
              <span>Post: {txn.gatePost || 'Main Factory Gate 1'}</span>
              <span>Date: {txn.date}</span>
            </div>
          </div>
        </div>

        {/* Item-by-Item Breakdown Table with Line Batches & Tracking */}
        <div className="rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] overflow-hidden">
          <div className="px-3 py-2 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-dim)] flex items-center gap-1.5">
              <Hash size={11} className="text-amber-400" />
              <span>Line Items Serialized Allocation ({batchInfo.itemsWithBatch.length} items)</span>
            </span>
            <span className="text-[10px] text-[var(--text-dim)]">
              Total Qty: <strong className="text-[var(--text)]">{txn.itemCount || 1} pcs</strong>
            </span>
          </div>
          <div className="overflow-x-auto max-w-full ledger-scroll-container ledger-card-shell">
            <table className="w-full text-left text-xs sm:min-w-[560px] ledger-responsive-table">
              <thead className="bg-[var(--panel-raised)]/60 text-[10px] uppercase text-[var(--text-dim)] border-b border-[var(--steel-line)]">
                <tr>
                  <th className="px-3 py-1.5 w-8">#</th>
                  <th className="px-3 py-1.5">Product & Specs</th>
                  <th className="px-3 py-1.5">Item Batch ID</th>
                  <th className="px-3 py-1.5">Item Tracking #</th>
                  <th className="px-3 py-1.5 text-right">Qty</th>
                  <th className="px-3 py-1.5 text-center">QC Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]/40">
                {batchInfo.itemsWithBatch.map((it, idx) => {
                  const lineBatchKey = `line_batch_${idx}`;
                  const lineTrkKey = `line_trk_${idx}`;
                  const isLineBatchCopied = copiedBatchText?.id === txn.id && copiedBatchText?.field === lineBatchKey;
                  const isLineTrkCopied = copiedBatchText?.id === txn.id && copiedBatchText?.field === lineTrkKey;

                  return (
                    <tr key={idx} className="hover:bg-[var(--panel-raised)]/40 transition">
                      <td className="px-3 py-2 text-[var(--text-dim)] text-[10px]" data-label="Item #" data-card-role="metric">
                        <span>#{idx + 1}</span>
                      </td>
                      <td className="px-3 py-2 font-bold text-[var(--text)] font-sans" data-label="Product" data-card-role="primary">
                        <div>{it.name}</div>
                        <div className="text-[10px] text-[var(--text-dim)] font-mono font-normal">
                          {[it.size || txn.sizes, it.color || txn.colors].filter(Boolean).join(' · ') || 'Standard spec'}
                        </div>
                      </td>
                      <td className="px-3 py-2" data-label="Item Batch ID" data-card-role="metric">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-[10px] font-mono">
                            {it.lineBatchId}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyBatchText(it.lineBatchId, txn.id, lineBatchKey)}
                            className="p-1 rounded text-[var(--text-dim)] hover:text-amber-700 dark:hover:text-amber-300 hover:bg-[var(--panel-raised)] transition cursor-pointer"
                            title="Copy line batch ID"
                          >
                            {isLineBatchCopied ? (
                              <CheckCheck size={11} className="text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy size={11} />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2" data-label="Tracking #" data-card-role="metric">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/25 text-[10px] font-mono">
                            {it.lineTrackingNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyBatchText(it.lineTrackingNumber, txn.id, lineTrkKey)}
                            className="p-1 rounded text-[var(--text-dim)] hover:text-purple-700 dark:hover:text-purple-300 hover:bg-[var(--panel-raised)] transition cursor-pointer"
                            title="Copy line tracking number"
                          >
                            {isLineTrkCopied ? (
                              <CheckCheck size={11} className="text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy size={11} />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-[var(--text)] tabular-nums" data-label="Qty" data-card-role="metric">
                        <span>{it.qty} pcs</span>
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap" data-label="QC Status" data-card-role="metric">
                        <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          PASS · VERIFIED
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 font-mono max-w-full overflow-x-clip">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3 font-sans">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="font-serif font-black text-xl text-[var(--text)] tracking-tight">
              {t('transactions_title')}
            </h2>
            <span className="text-xs font-mono font-bold text-[var(--yellow)] tabular-nums">
              {transactions.length} Booked · {collectionRatePercent}% Collected
            </span>
          </div>
          <p className="text-xs text-[var(--text-dim)]">
            Industrial Sales Orders, Production Booking & Gate Pass Dispatch Ledger
          </p>
        </div>

        {/* Global Toolbar & Export Controls */}
        <div className="flex items-center gap-2 flex-wrap font-mono">
          {onBookNewOrder && (
            <button
              type="button"
              onClick={onBookNewOrder}
              className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs hover:brightness-110 transition cursor-pointer shadow-xs"
              title="Open Fan Rods POS Catalog to book a new order"
            >
              <PlusCircle size={14} />
              <span>Book New Order</span>
            </button>
          )}

          {/* View Mode Toggle */}
          <div className="flex flex-wrap items-center p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`whitespace-nowrap shrink-0 flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold transition cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
              title="Clean Structured Table View"
            >
              <List size={13} />
              <span>Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`whitespace-nowrap shrink-0 flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold transition cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
              title="Visual Cards View"
            >
              <LayoutGrid size={13} />
              <span>Cards</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsUnifiedReceiptsOpen(true)}
            className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-500 hover:text-black transition cursor-pointer shadow-xs"
            title="View Unified Gate Receipts & Sequential Registry"
          >
            <ShieldCheck size={13} />
            <span>Gate Registry</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPrintLogOpen(true)}
            className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/40 text-xs font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white transition cursor-pointer shadow-xs"
            title="View Thermal Receipt Print Log & Check Generated Receipts"
          >
            <Printer size={13} />
            <span>Print Log</span>
            {printLogs.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 dark:bg-black/35 border border-sky-500/35 text-[10px] font-mono tabular-nums">
                {printLogs.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleBatchPrintClick}
            className={`whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer shadow-xs tabular-nums ${
              selectedTransactions.length > 0
                ? 'bg-[var(--yellow)] border-[var(--yellow)] text-black hover:brightness-110'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-black'
            }`}
            title={
              selectedTransactions.length > 0
                ? `Open batch thermal print studio for ${selectedTransactions.length} selected receipts`
                : 'Select multiple transactions to batch print thermal receipts'
            }
          >
            <Printer size={13} />
            <span>
              {selectedTransactions.length > 0
                ? `Batch Print (${selectedTransactions.length})`
                : 'Batch Print'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleBulkExportOrders}
            disabled={filteredTxns.length === 0}
            className={`whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer shadow-xs tabular-nums disabled:opacity-45 disabled:cursor-not-allowed ${
              bulkExportSuccess
                ? 'bg-emerald-500 border-emerald-400 text-black'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white'
            }`}
            title={
              filteredTxns.length > 0
                ? `Generate a single PDF containing all ${filteredTxns.length} currently filtered orders`
                : 'No filtered orders to export'
            }
          >
            {bulkExportSuccess ? <Check size={13} /> : <FileDown size={13} />}
            <span>
              {bulkExportSuccess
                ? 'PDF Exported!'
                : `Bulk Export Orders (${filteredTxns.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
            title="Download CSV Spreadsheet"
          >
            <Download size={13} />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportPDF}
            className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
            title="Customize & Download PDF Ledger"
          >
            <FileText size={13} />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={handleExportJPG}
            className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
            title="Download High-Res JPG"
          >
            <ImageIcon size={13} />
            <span>JPG</span>
          </button>

          {onOpenTaxReportModal && (
            <button
              type="button"
              onClick={onOpenTaxReportModal}
              className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/45 text-xs font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-500 hover:text-black transition cursor-pointer shadow-xs"
              title="Generate Monthly Tax & GST Accounting Summary Report (CSV, PDF, JPG)"
            >
              <Calculator size={13} />
              <span>Tax & GST Report</span>
            </button>
          )}
        </div>
      </div>

      {/* Primary Tab Navigation: Orders Ledger vs Batch History */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-2 font-mono">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
          <button
            type="button"
            onClick={() => setActiveMainTab('orders')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold font-sans transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeMainTab === 'orders'
                ? 'bg-[var(--yellow)] text-black shadow-xs font-black'
                : 'text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            <FileText size={14} />
            <span>Orders Ledger (آرڈرز رجسٹر)</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
              activeMainTab === 'orders' ? 'bg-black/20 text-black font-black' : 'bg-[var(--panel)] text-[var(--text-dim)]'
            }`}>
              {transactions.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveMainTab('batch_history');
              if (!selectedBatchId && batchList.length > 0) {
                setSelectedBatchId(batchList[0].batchId);
              }
            }}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold font-sans transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeMainTab === 'batch_history'
                ? 'bg-[var(--yellow)] text-black shadow-xs font-black'
                : 'text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            <History size={14} />
            <span>Batch History & Timeline (بیچ ہسٹری)</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
              activeMainTab === 'batch_history' ? 'bg-black/20 text-black font-black' : 'bg-amber-500/20 text-amber-700 dark:text-amber-400 font-bold'
            }`}>
              {batchList.length} Lots
            </span>
          </button>
        </div>

        {activeMainTab === 'batch_history' && currentBatch && (
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
            <span className="text-[var(--text-dim)] text-[11px] hidden sm:inline">Active Production Batch:</span>
            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-400 font-bold">
              {currentBatch.batchId}
            </span>
            <span className="text-[var(--text-dim)]">
              ({currentBatch.transactions.length} {currentBatch.transactions.length === 1 ? 'order' : 'orders'} · {currentBatch.totalRods} rods)
            </span>
          </div>
        )}
      </div>

      {activeMainTab === 'orders' ? (
        <>
          {/* Interactive KPI Overview Tiles (One-Tap Filter Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
        <button
          type="button"
          onClick={resetAllFilters}
          className={`p-3 rounded-xl bg-[var(--panel)] border text-left flex items-center justify-between transition cursor-pointer ${
            !hasActiveFilters
              ? 'border-[var(--yellow)] ring-1 ring-[var(--yellow)]/30'
              : 'border-[var(--steel-line)] hover:border-[var(--yellow)]/60'
          }`}
          title="Show all booked orders"
        >
          <div>
            <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Total Orders Booked</div>
            <div className="text-base font-bold text-[var(--text)] font-sans mt-0.5">
              {totalBookedCount} <span className="text-xs text-[var(--text-dim)] font-mono">orders</span>
            </div>
            <div className="text-[11px] text-[var(--yellow)] font-bold mt-0.5">{fmt(totalBookedValue)}</div>
          </div>
          <div className="p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] shrink-0">
            <Package size={18} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(prev => (prev === 'awaiting_gp' ? 'all' : 'awaiting_gp'))}
          className={`p-3 rounded-xl bg-[var(--panel)] border text-left flex items-center justify-between transition cursor-pointer ${
            statusFilter === 'awaiting_gp'
              ? 'border-amber-500 ring-1 ring-amber-500/40'
              : 'border-amber-500/30 hover:border-amber-500/70'
          }`}
          title="Filter orders awaiting Gate Pass upload"
        >
          <div>
            <div className="text-[10px] uppercase text-amber-700 dark:text-amber-400 font-bold">Awaiting Gate Pass</div>
            <div className="text-base font-bold text-amber-700 dark:text-amber-400 font-sans mt-0.5">
              {awaitingCount} <span className="text-xs text-[var(--text-dim)] font-mono">pending</span>
            </div>
            <div className="text-[11px] text-[var(--text-dim)] mt-0.5">{fmt(awaitingValue)}</div>
          </div>
          <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-400 shrink-0">
            <ShieldAlert size={18} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPaymentFilter(prev => (prev === 'unpaid' ? 'all' : 'unpaid'))}
          className={`p-3 rounded-xl bg-[var(--panel)] border text-left flex items-center justify-between transition cursor-pointer ${
            paymentFilter === 'unpaid'
              ? 'border-red-500 ring-1 ring-red-500/40'
              : 'border-red-500/30 hover:border-red-500/70'
          }`}
          title="Filter orders with unpaid or partial balance due"
        >
          <div>
            <div className="text-[10px] uppercase text-red-700 dark:text-red-400 font-bold">Outstanding Balance</div>
            <div className="text-base font-bold text-red-700 dark:text-red-400 font-sans mt-0.5">
              {fmt(totalDueValue)}
            </div>
            <div className="text-[11px] text-[var(--text-dim)] mt-0.5">{unpaidCount} orders due · {collectionRatePercent}% paid</div>
          </div>
          <div className="p-2 rounded-lg bg-red-500/15 border border-red-500/30 text-red-700 dark:text-red-400 shrink-0">
            <DollarSign size={18} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(prev => (prev === 'with_gp' ? 'all' : 'with_gp'))}
          className={`p-3 rounded-xl bg-[var(--panel)] border text-left flex items-center justify-between transition cursor-pointer ${
            statusFilter === 'with_gp'
              ? 'border-emerald-500 ring-1 ring-emerald-500/40'
              : 'border-emerald-500/30 hover:border-emerald-500/70'
          }`}
          title="Filter orders with verified Gate Pass"
        >
          <div>
            <div className="text-[10px] uppercase text-emerald-700 dark:text-emerald-400 font-bold">Gate Pass Cleared</div>
            <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 font-sans mt-0.5">
              {verifiedCount} <span className="text-xs text-[var(--text-dim)] font-mono">verified</span>
            </div>
            <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
              {confirmedCount} confirmed in sales
            </div>
          </div>
          <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 shrink-0">
            <ShieldCheck size={18} />
          </div>
        </button>
      </div>

      {/* Prominent Dispatch & Sales Confirmation Action Strips */}
      {readyToConfirmCount > 0 && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-xs font-sans">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 shrink-0">
              <CheckCircle2 size={15} />
            </div>
            <div>
              <span className="font-bold text-emerald-700 dark:text-emerald-400">Ready for Sales Confirmation: </span>
              <span className="text-[var(--text)] text-xs">
                {readyToConfirmCount} {readyToConfirmCount === 1 ? 'order has' : 'orders have'} verified gate pass receipts and can be finalized into sales immediately.
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setStatusFilter(prev => (prev === 'ready_confirm' ? 'all' : 'ready_confirm'))}
              className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg border border-emerald-500/50 bg-[var(--panel)] text-emerald-700 dark:text-emerald-300 text-xs font-mono font-bold hover:bg-emerald-500/20 transition cursor-pointer"
            >
              {statusFilter === 'ready_confirm' ? 'Show All' : `Inspect (${readyToConfirmCount})`}
            </button>
            <button
              type="button"
              onClick={() => handleConfirmReadyOrders(readyToConfirmTxns)}
              className="whitespace-nowrap shrink-0 px-3 py-1 rounded-lg text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer bg-emerald-500 text-black hover:bg-emerald-400 shadow-xs"
            >
              <Check size={13} strokeWidth={2.5} />
              <span>Confirm Ready ({readyToConfirmCount})</span>
            </button>
          </div>
        </div>
      )}

      {awaitingCount > 0 && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-xs font-sans">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-400 shrink-0">
              <Info size={15} />
            </div>
            <div>
              <span className="font-bold text-amber-700 dark:text-amber-400">Dispatch Audit Requirement: </span>
              <span className="text-[var(--text)] text-xs">
                {awaitingCount} {awaitingCount === 1 ? 'order requires' : 'orders require'} an uploaded delivery receipt (PDF/JPG) before final confirmation into sales.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'awaiting_gp' ? 'all' : 'awaiting_gp')}
            className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer bg-amber-500 text-black hover:bg-amber-400"
          >
            <span>{statusFilter === 'awaiting_gp' ? 'Show All Orders' : `Filter Pending (${awaitingCount})`}</span>
          </button>
        </div>
      )}

      {/* Search, Customer, Date Window & Sort Controls */}
      <div className="space-y-2.5 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Search + Customer + Date Range + Sort */}
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0 w-full sm:min-w-[260px]">
            <div className="relative w-full sm:w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder={t('search_orders') || 'Search order #, customer, item...'}
                className="pl-9 pr-8 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none w-full"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Customer / Workshop Selector */}
            <div className="relative flex items-center w-full sm:w-auto">
              <Building size={13} className="absolute left-2.5 text-[var(--text-dim)] pointer-events-none" />
              <select
                value={customerFilter}
                onChange={e => setCustomerFilter(e.target.value)}
                aria-label="Filter by customer or workshop"
                className="w-full sm:w-auto pl-7 pr-6 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none cursor-pointer sm:max-w-[180px]"
              >
                <option value="all">All Customers</option>
                {customerOptions.hasWalkIn && <option value="__WALK_IN__">Walk-in Customers</option>}
                {customerOptions.list.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>

            {/* Batch ID / Manufacturing Run Selector + Batch Priority Sort */}
            <div className="relative flex items-center w-full sm:w-auto">
              <Layers
                size={13}
                className={`absolute left-2.5 pointer-events-none ${
                  batchFilter !== 'all' ? 'text-[var(--yellow)]' : 'text-[var(--text-dim)]'
                }`}
              />
              <select
                value={batchFilter}
                onChange={e => setBatchFilter(e.target.value)}
                aria-label="Filter by batch ID or priority level"
                className={`w-full sm:w-auto pl-7 pr-6 py-1.5 rounded-lg bg-[var(--panel)] border text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none cursor-pointer sm:max-w-[250px] tabular-nums ${
                  batchFilter !== 'all'
                    ? 'border-[var(--yellow)] ring-1 ring-[var(--yellow)]/30'
                    : 'border-[var(--steel-line)]'
                }`}
              >
                <option value="all">All Batches ({batchOptions.length})</option>
                <optgroup label="Filter by Batch Priority">
                  <option value="__PRIORITY_URGENT__">
                    Urgent Priority ({batchPriorityCounts.urgent})
                  </option>
                  <option value="__PRIORITY_NORMAL__">
                    Normal Priority ({batchPriorityCounts.normal})
                  </option>
                  <option value="__PRIORITY_BACKLOG__">
                    Backlog Priority ({batchPriorityCounts.backlog})
                  </option>
                </optgroup>
                <optgroup label="Specific Batch ID">
                  {batchOptions.map(opt => (
                    <option key={opt.batchId} value={opt.batchId}>
                      [{BATCH_PRIORITY_META[opt.priority].label}] {opt.batchId} ({opt.count} {opt.count === 1 ? 'order' : 'orders'})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {/* Batch Priority Sort Selector */}
            <div className="relative flex items-center w-full sm:w-auto">
              <TrendingUp
                size={13}
                className={`absolute left-2.5 pointer-events-none ${
                  batchSortBy !== 'newest' ? 'text-[var(--yellow)]' : 'text-[var(--text-dim)]'
                }`}
              />
              <select
                value={batchSortBy}
                onChange={e => handleBatchSortChange(e.target.value as BatchSortMode)}
                aria-label="Sort batches by priority level"
                className={`w-full sm:w-auto pl-7 pr-6 py-1.5 rounded-lg bg-[var(--panel)] border text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none cursor-pointer ${
                  batchSortBy !== 'newest'
                    ? 'border-[var(--yellow)]/70'
                    : 'border-[var(--steel-line)]'
                }`}
              >
                <option value="urgent_first">Batch Sort: Urgent First</option>
                <option value="normal_first">Batch Sort: Normal First</option>
                <option value="backlog_first">Batch Sort: Backlog First</option>
                <option value="newest">Batch Sort: Latest Runs</option>
              </select>
            </div>

            {/* Date Window Segmented Tabs */}
            <div className="flex items-center p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[11px] font-mono max-w-full overflow-x-auto no-scrollbar">
              {([
                { id: 'all', label: 'All Dates' },
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' }
              ] as const).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDateRangeFilter(opt.id)}
                  className={`whitespace-nowrap shrink-0 px-2 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                    dateRangeFilter === opt.id
                      ? 'bg-[var(--yellow)] text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Sort Selector */}
            <div className="relative flex items-center w-full sm:w-auto">
              <ArrowUpDown size={13} className="absolute left-2.5 text-[var(--text-dim)] pointer-events-none" />
              <select
                value={sortBy}
                onChange={e => {
                  const val = e.target.value as typeof sortBy;
                  setSortBy(val);
                  if (val === 'priority_urgent') setBatchSortBy('urgent_first');
                  else if (val === 'priority_normal') setBatchSortBy('normal_first');
                  else if (val === 'priority_backlog') setBatchSortBy('backlog_first');
                }}
                aria-label="Sort orders"
                className="w-full sm:w-auto pl-7 pr-6 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none cursor-pointer"
              >
                <option value="newest">Newest First</option>
                <option value="priority_urgent">Batch Priority: Urgent First</option>
                <option value="priority_normal">Batch Priority: Normal First</option>
                <option value="priority_backlog">Batch Priority: Backlog First</option>
                <option value="highest_total">Highest Value</option>
                <option value="highest_due">Highest Balance Due</option>
                <option value="oldest">Oldest First</option>
                <option value="order_id">Order # Descending</option>
              </select>
            </div>
          </div>

          {/* Matching results tally + Batch Print */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
            <span>
              Showing <strong className="text-[var(--text)]">{filteredTxns.length}</strong> of {transactions.length} orders
            </span>
            {batchFilter !== 'all' && !batchFilter.startsWith('__PRIORITY_') && (
              <button
                type="button"
                onClick={() => jumpToBatchHistory(batchFilter)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500 hover:text-black transition cursor-pointer whitespace-nowrap shrink-0"
                title="Inspect full raw material usage and timeline for this batch"
              >
                <History size={10} />
                <span>Batch Dossier</span>
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] font-bold text-[var(--yellow)] hover:border-[var(--yellow)] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <X size={10} />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleBatchPrintClick}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                selectedTransactions.length > 0
                  ? 'bg-[var(--yellow)] border-[var(--yellow)] text-black shadow-xs hover:brightness-110'
                  : 'bg-[var(--panel-raised)] border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white'
              }`}
              title="Select transactions with checkboxes and print all thermal receipts in a single automated queue"
            >
              <Printer size={12} />
              <span>
                {selectedTransactions.length > 0
                  ? `Batch Print (${selectedTransactions.length})`
                  : 'Batch Print'}
              </span>
            </button>

            <button
              type="button"
              disabled={(selectedTransactions.length > 0 ? selectedTransactions : filteredTxns).length === 0}
              onClick={() =>
                handleSharePendingSummarySms(
                  selectedTransactions.length > 0 ? selectedTransactions : filteredTxns
                )
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums disabled:opacity-45 ${
                bulkSmsSent
                  ? 'bg-sky-500 border-sky-400 text-black'
                  : 'bg-sky-500/15 border-sky-500/45 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-black'
              }`}
              title="Send short summary of pending / selected orders & remaining balance due via cellular SMS"
            >
              {bulkSmsSent ? <Check size={12} strokeWidth={2.5} /> : <MessageSquare size={12} />}
              <span>
                {bulkSmsSent
                  ? 'SMS Opened'
                  : selectedTransactions.length > 0
                  ? `SMS Summary (${selectedTransactions.length})`
                  : 'Pending SMS'}
              </span>
            </button>
          </div>
        </div>

        {/* Quick Status & Payment Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-[11px] font-mono">
          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-dim)] mr-1 shrink-0">
            <Filter size={11} className="text-[var(--yellow)]" />
            <span>Quick Filter:</span>
          </span>

          {/* Order / Dispatch Status Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setPaymentFilter('all');
              }}
              className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer tabular-nums ${
                statusFilter === 'all' && paymentFilter === 'all'
                  ? 'bg-[var(--yellow)] border-[var(--yellow)] text-black shadow-xs'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)]/50'
              }`}
            >
              <span>All</span>
              <span className="opacity-75">({transactions.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(prev => (prev === 'confirmed' ? 'all' : 'confirmed'))}
              className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer tabular-nums ${
                statusFilter === 'confirmed'
                  ? 'bg-emerald-500 border-emerald-400 text-black shadow-xs'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-emerald-700 dark:hover:text-emerald-300 hover:border-emerald-500/50'
              }`}
            >
              <CheckCircle2 size={11} />
              <span>Confirmed</span>
              <span className="opacity-75">({confirmedCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(prev => (prev === 'pending' ? 'all' : 'pending'))}
              className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer tabular-nums ${
                statusFilter === 'pending'
                  ? 'bg-amber-500 border-amber-400 text-black shadow-xs'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-amber-700 dark:hover:text-amber-300 hover:border-amber-500/50'
              }`}
            >
              <Clock size={11} />
              <span>Pending</span>
              <span className="opacity-75">({pendingCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(prev => (prev === 'with_gp' ? 'all' : 'with_gp'))}
              className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer tabular-nums ${
                statusFilter === 'with_gp'
                  ? 'bg-sky-500 border-sky-400 text-white shadow-xs'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-sky-700 dark:hover:text-sky-300 hover:border-sky-400/50'
              }`}
            >
              <ShieldCheck size={11} />
              <span>GatePass-Attached</span>
              <span className="opacity-75">({verifiedCount})</span>
            </button>

            {statusFilter === 'awaiting_gp' && (
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className="whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border bg-amber-500 border-amber-400 text-black text-[11px] font-bold transition cursor-pointer tabular-nums"
              >
                <Lock size={10} />
                <span>Awaiting Gate Pass ({awaitingCount})</span>
                <X size={10} />
              </button>
            )}

            {statusFilter === 'ready_confirm' && (
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className="whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border bg-emerald-500 border-emerald-400 text-black text-[11px] font-bold transition cursor-pointer tabular-nums"
              >
                <CheckCircle2 size={10} />
                <span>Ready to Confirm ({readyToConfirmCount})</span>
                <X size={10} />
              </button>
            )}
          </div>

          <span className="hidden sm:inline-block h-4 w-px bg-[var(--steel-line)] mx-0.5" aria-hidden="true" />

          {/* Paid / Unpaid State Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaymentFilter(prev => (prev === 'paid' ? 'all' : 'paid'))}
              className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer tabular-nums ${
                paymentFilter === 'paid'
                  ? 'bg-emerald-500 border-emerald-400 text-black shadow-xs'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-emerald-700 dark:hover:text-emerald-300 hover:border-emerald-500/50'
              }`}
            >
              <Check size={11} strokeWidth={2.5} />
              <span>Paid</span>
              <span className="opacity-75">({paidCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setPaymentFilter(prev => (prev === 'unpaid' ? 'all' : 'unpaid'))}
              className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer tabular-nums ${
                paymentFilter === 'unpaid'
                  ? 'bg-red-500 border-red-400 text-white shadow-xs'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-red-700 dark:hover:text-red-300 hover:border-red-500/50'
              }`}
            >
              <CreditCard size={11} />
              <span>Unpaid</span>
              <span className="opacity-75">({unpaidCount})</span>
            </button>
          </div>
        </div>

        {/* Batch Selection & Bulk Action Queue Bar */}
        {(selectedTransactions.length > 0 || showBatchSelectPrompt) && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-sky-500/10 border border-sky-500/40 text-xs font-mono">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                <Printer size={13} />
                <span>
                  {selectedTransactions.length > 0
                    ? `${selectedTransactions.length} ${selectedTransactions.length === 1 ? 'order' : 'orders'} selected · ${fmt(selectedTotalValue)}`
                    : 'Select multiple transactions below to build a batch thermal receipt roll'}
                </span>
              </span>
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                disabled={filteredTxns.length === 0}
                className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg border border-sky-500/40 bg-[var(--panel)] text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white transition cursor-pointer disabled:opacity-50"
              >
                {allFilteredSelected
                  ? `Uncheck Visible (${filteredTxns.length})`
                  : `Select Visible (${filteredTxns.length})`}
              </button>

              {unprintedFilteredCount > 0 && (
                <button
                  type="button"
                  onClick={selectUnprintedFiltered}
                  className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg border border-amber-500/40 bg-[var(--panel)] text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-500 hover:text-black transition cursor-pointer tabular-nums"
                  title="Select all visible orders whose thermal receipt has not been printed yet"
                >
                  Select Unprinted ({unprintedFilteredCount})
                </button>
              )}

              {todaysFilteredCount > 0 && (
                <button
                  type="button"
                  onClick={selectTodaysFiltered}
                  className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-[var(--panel)] text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-black transition cursor-pointer tabular-nums"
                  title="Add all of today's visible orders to the batch print queue"
                >
                  Today&apos;s ({todaysFilteredCount})
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedTransactions.length > 0 && (
                <>
                  {selectedReadyToConfirm.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleConfirmReadyOrders(selectedReadyToConfirm)}
                      className="whitespace-nowrap shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 text-black font-bold text-[11px] hover:bg-emerald-400 transition cursor-pointer tabular-nums"
                    >
                      <Check size={12} strokeWidth={2.5} />
                      <span>Confirm Ready ({selectedReadyToConfirm.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleExportSelectedCSV}
                    className="whitespace-nowrap shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-[11px] font-bold text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
                  >
                    <Download size={12} />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTxnIds(new Set())}
                    className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-[11px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
                  >
                    Clear Selection
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsBatchPrintModalOpen(true)}
                    className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-[11px] hover:brightness-110 transition cursor-pointer shadow-xs tabular-nums"
                  >
                    <Printer size={12} />
                    <span>Print Thermal Queue ({selectedTransactions.length})</span>
                  </button>
                </>
              )}
              {selectedTransactions.length === 0 && (
                <button
                  type="button"
                  onClick={() => setShowBatchSelectPrompt(false)}
                  className="p-1 rounded text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="Dismiss batch selection tip"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main List / Table Content */}
      {filteredTxns.length === 0 ? (
        <div className="p-10 text-center text-[var(--text-dim)] bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl text-xs space-y-3">
          <Package size={28} className="mx-auto text-[var(--text-dim)] opacity-50 mb-1" />
          <div className="font-bold text-[var(--text)]">{t('no_orders_found')}</div>
          <div className="text-[11px]">
            {hasActiveFilters
              ? 'No orders match the current search query, customer, batch ID, or filter selection.'
              : 'Book your first fan rod order from the POS Catalog to begin tracking dispatches and payments.'}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text)] font-bold text-[11px] cursor-pointer hover:border-[var(--yellow)] transition"
              >
                <X size={12} />
                <span>Clear Quick Filters</span>
              </button>
            )}
            {onBookNewOrder && (
              <button
                type="button"
                onClick={onBookNewOrder}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-[11px] cursor-pointer hover:brightness-110 transition"
              >
                <PlusCircle size={13} />
                <span>Book New Order</span>
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'table' ? (
        /* ==================== CLEAN STRUCTURED TABLE VIEW (MOBILE CARDS + DESKTOP TABLE) ==================== */
        <div className="space-y-1">
          <div className="rounded-xl border border-[var(--steel-line)] overflow-hidden bg-[var(--panel)] shadow-sm ledger-card-shell">
            <div className="overflow-x-auto max-w-full ledger-scroll-container ledger-card-shell">
              <table className="w-full text-left text-xs divide-y divide-[var(--steel-line)] font-mono sm:min-w-[1280px] ledger-responsive-table">
              <thead className="bg-[var(--panel-raised)] text-[10px] uppercase font-bold text-[var(--text-dim)] tracking-wider">
                <tr>
                  <th className="px-2.5 py-3 w-9 text-center shrink-0">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      title={allFilteredSelected ? 'Deselect all visible orders' : 'Select all visible orders for Batch Print'}
                      aria-label="Select all visible transactions"
                      className="w-3.5 h-3.5 rounded accent-[var(--yellow)] cursor-pointer align-middle"
                    />
                  </th>
                  <th className="px-2 py-3 w-8 text-center shrink-0"></th>
                  <th className="px-3 py-3 whitespace-nowrap w-24">Order ID</th>
                  <th className="px-3 py-3 whitespace-nowrap w-28">Date & Time</th>
                  <th className="px-3 py-3 min-w-[190px]">Customer / Workshop</th>
                  <th className="px-3 py-3 min-w-[260px]">Items Booked</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap w-28">Total Amount</th>
                  <th
                    className="px-3 py-3 text-right whitespace-nowrap min-w-[185px]"
                    title="Net profit/loss per batch: Batch Value minus Raw Material Costs and Production Overheads"
                  >
                    Batch Profitability
                  </th>
                  <th className="px-3 py-3 text-center whitespace-nowrap w-24">Payment</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap w-32">Gate Pass</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap min-w-[220px]">Actions & Dossier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]/60">
                {filteredTxns.map(txn => {
                  const info = getPaidInfo(txn);
                  const isDelivered = !!txn.receiptUrl;
                  const isPdf =
                    txn.gatePass?.fileType === 'pdf' ||
                    txn.receiptUrl?.startsWith('data:application/pdf') ||
                    txn.gatePass?.fileName?.toLowerCase().endsWith('.pdf');
                  const isExpanded = expandedRowId === txn.id;
                  const isBatchExpanded = expandedBatchRowIds.has(txn.id);
                  const parsedItems = parseTransactionItems(txn);
                  const isSelected = selectedTxnIds.has(txn.id);
                  const effectiveBatchId = resolveEffectiveBatchId(txn);
                  const batchProf = profitabilityDataset.byBatchId[effectiveBatchId];
                  const txnProf = profitabilityDataset.byTxnId[txn.id];

                  return (
                    <React.Fragment key={txn.id}>
                      <tr className={`hover:bg-[var(--panel-raised)]/70 transition ${
                        isSelected
                          ? 'bg-sky-500/10'
                          : isExpanded || isBatchExpanded
                          ? 'bg-[var(--panel-raised)]/50'
                          : ''
                      }`}>
                        {/* Batch Print selection checkbox */}
                        <td className="px-2.5 py-3 text-center" data-label="Batch Print" data-card-role="checkbox" onClick={e => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectTxn(txn.id)}
                            aria-label={`Select order #${txn.id} for batch print`}
                            className="w-3.5 h-3.5 rounded accent-[var(--yellow)] cursor-pointer align-middle"
                          />
                        </td>

                        {/* Expand toggle */}
                        <td className="px-2 py-3 text-center" data-label="Breakdown" data-card-role="metric">
                          <button
                            type="button"
                            onClick={() => toggleRowExpand(txn.id)}
                            className="px-2 py-1 sm:p-1 rounded text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer inline-flex items-center gap-1"
                            title="Toggle quick item breakdown"
                          >
                            <span className="sm:hidden text-[10px] font-bold uppercase">{isExpanded ? 'Hide Items' : 'Items'}</span>
                            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>
                        </td>

                        {/* Order ID */}
                        <td className="px-3 py-3 whitespace-nowrap" data-label="Order ID" data-card-role="header-row">
                          <button
                            type="button"
                            onClick={() => setInspectOrderTxn(txn)}
                            className="font-bold text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer tabular-nums"
                            title={txn.confirmed ? 'Order confirmed in sales — Click to inspect' : 'Click to inspect order details'}
                          >
                            <span>#{txn.id}</span>
                            {txn.confirmed && (
                              <CheckCircle2 size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                            )}
                          </button>
                        </td>

                        {/* Date & Time */}
                        <td className="px-3 py-3 whitespace-nowrap text-[var(--text-dim)] text-[11px] tabular-nums" data-label="Date & Time" data-card-role="metric">
                          <span className="inline-flex items-baseline gap-2">
                            <span>{txn.date}</span>
                            <span className="text-[10px] opacity-75">{txn.time}</span>
                          </span>
                        </td>

                        {/* Customer / Workshop */}
                        <td className="px-3 py-3 sm:min-w-[190px]" data-label="Customer / Workshop" data-card-role="detail">
                          <div className="flex flex-col justify-center gap-0.5 min-w-0">
                            <div className="font-bold text-xs text-[var(--text)] font-sans truncate sm:max-w-[190px]" title={txn.factory || 'Walk-in Customer'}>
                              {txn.factory || 'Walk-in Customer'}
                            </div>
                            {(() => {
                              const specChips = [
                                txn.sizes?.split(/[,;]/).map(s => s.trim()).filter(s => s && s !== '-' && s !== '—').join(', '),
                                txn.colors?.split(/[,;]/).map(s => s.trim()).filter(s => s && s !== '-' && s !== '—').join(', ')
                              ].filter(Boolean);
                              return specChips.length > 0 ? (
                                <div className="text-[10px] text-[var(--text-dim)] truncate sm:max-w-[200px]">
                                  {specChips.join(' · ')}
                                </div>
                              ) : null;
                            })()}
                          </div>
                        </td>

                        {/* Items Booked */}
                        <td className="px-3 py-3 sm:min-w-[280px]" data-label="Items Booked" data-card-role="detail">
                          <div className="txn-item-summary-container sm:max-w-[340px]">
                            <div className="text-xs font-semibold text-[var(--text)] leading-snug sm:txn-item-summary-text" title={txn.itemsSummary}>
                              {txn.itemsSummary}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-dim)]">
                              <span className="shrink-0 font-medium tabular-nums">
                                {parsedItems.length} {parsedItems.length === 1 ? 'item' : 'items'} ({txn.itemCount || 1} pcs)
                              </span>
                              {(() => {
                                const priority = batchMetadataMap.get(effectiveBatchId)?.priority || 'normal';
                                const pMeta = BATCH_PRIORITY_META[priority];
                                return (
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border whitespace-nowrap shrink-0 ${pMeta.badgeClass}`}
                                    title={`Batch ${effectiveBatchId} priority: ${pMeta.label}`}
                                  >
                                    <span>{pMeta.label}</span>
                                    <span className="opacity-75">· {effectiveBatchId}</span>
                                  </span>
                                );
                              })()}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleBatchDetails(txn.id);
                                }}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition cursor-pointer border whitespace-nowrap shrink-0 ${
                                  isBatchExpanded
                                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/60 shadow-xs'
                                    : 'bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-amber-700 dark:hover:text-amber-300 hover:border-amber-500/40 border-[var(--steel-line)]'
                                }`}
                                title="Expand Batch Details & Logistics Tracking"
                              >
                                <Barcode size={11} className={isBatchExpanded ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-dim)]'} />
                                <span className="whitespace-nowrap">{isBatchExpanded ? 'Hide Batch' : 'Batch Details'}</span>
                                {isBatchExpanded ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const bId = txn.batchId || getBatchInfo(txn).effectiveBatchId;
                                  jumpToBatchHistory(bId);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition cursor-pointer border whitespace-nowrap shrink-0 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500 hover:text-black border-amber-500/40"
                                title="Open this batch in Batch History Timeline"
                              >
                                <History size={10} />
                                <span className="whitespace-nowrap">Timeline</span>
                              </button>
                            </div>
                          </div>
                        </td>

                        {/* Total Amount */}
                        <td className="px-3 py-3 text-right whitespace-nowrap" data-label="Total Amount" data-card-role="metric">
                          <div className="text-right">
                            <div className="font-bold text-[var(--yellow)] tabular-nums">{fmt(txn.total)}</div>
                            {info.due > 0 && (
                              <div className="text-[10px] text-red-600 dark:text-red-400 font-bold tabular-nums">Due: {fmt(info.due)}</div>
                            )}
                          </div>
                        </td>

                        {/* Batch Profitability Summary Column */}
                        <td
                          className="px-3 py-3 text-right whitespace-nowrap font-mono"
                          data-label="Batch Profitability"
                          data-card-role="metric"
                          title={
                            batchProf
                              ? `Batch ${batchProf.batchId} (${batchProf.orderCount} ${batchProf.orderCount === 1 ? 'order' : 'orders'}): Value ${fmt(batchProf.totalValue)} − Raw ${fmt(batchProf.rawMaterialCost)} − Overhead ${fmt(batchProf.productionOverhead)} = ${batchProf.netProfit >= 0 ? '+' : '-'}${fmt(Math.abs(batchProf.netProfit))}`
                              : undefined
                          }
                        >
                          {batchProf ? (
                            <div className="flex flex-col items-end gap-0.5 tabular-nums">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`font-bold text-xs ${
                                    batchProf.netProfit > 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : batchProf.netProfit < 0
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-[var(--text-dim)]'
                                  }`}
                                >
                                  {batchProf.netProfit > 0 ? '+' : batchProf.netProfit < 0 ? '-' : ''}
                                  {fmt(Math.abs(batchProf.netProfit))}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold ${
                                    batchProf.netProfit > 0
                                      ? 'text-emerald-600/90 dark:text-emerald-400/90'
                                      : batchProf.netProfit < 0
                                      ? 'text-red-600/90 dark:text-red-400/90'
                                      : 'text-[var(--text-dim)]'
                                  }`}
                                >
                                  ({batchProf.marginPercent >= 0 ? '+' : ''}
                                  {batchProf.marginPercent.toFixed(1)}%)
                                </span>
                              </div>
                              <div className="text-[10px] text-[var(--text-dim)]">
                                Raw: {fmt(batchProf.rawMaterialCost)} · Ovh: {fmt(batchProf.productionOverhead)}
                              </div>
                              {batchProf.orderCount > 1 && txnProf && (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    jumpToBatchHistory(batchProf.batchId);
                                  }}
                                  className="text-[9px] text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                                  title="Inspect full multi-order batch in Batch History"
                                >
                                  {batchProf.batchId} ({batchProf.orderCount} orders · Order P/L:{' '}
                                  {txnProf.netProfit >= 0 ? '+' : '-'}
                                  {fmt(Math.abs(txnProf.netProfit))})
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[var(--text-dim)]">—</span>
                          )}
                        </td>

                        {/* Payment Status */}
                        <td className="px-3 py-3 text-center whitespace-nowrap" data-label="Payment" data-card-role="metric">
                          <div className="flex items-center justify-end sm:justify-center">
                            <span className={`txn-status-badge ${
                              info.status === 'Paid'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                : info.status === 'Partial'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30'
                                : 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30'
                            }`}>
                              {info.status}
                            </span>
                          </div>
                        </td>

                        {/* Gate Pass Status */}
                        <td className="px-3 py-3 text-center whitespace-nowrap" data-label="Gate Pass" data-card-role="metric">
                          <div className="flex items-center justify-end sm:justify-center">
                            {isDelivered ? (
                              <div className="txn-status-badge txn-status-badge-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                                <ShieldCheck size={11} strokeWidth={2.5} className="shrink-0" />
                                <span className="truncate max-w-[80px]" title={txn.gateSequenceNo || txn.gatePass?.gateSequenceNo || 'Verified'}>
                                  {txn.gateSequenceNo || txn.gatePass?.gateSequenceNo || 'Verified'}
                                </span>
                              </div>
                            ) : (
                              <span className="txn-status-badge txn-status-badge-lg bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30">
                                <Lock size={10} className="shrink-0" />
                                <span>Awaiting Pass</span>
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Actions & Dossier */}
                        <td className="px-3 py-3 text-right whitespace-nowrap" data-label="Actions" data-card-role="actions">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {/* Primary workflow button */}
                            {!isDelivered ? (
                              <button
                                type="button"
                                onClick={() => setUploadGatePassTxn(txn)}
                                className="px-2.5 py-1 rounded bg-amber-500 text-black font-bold text-[10px] uppercase hover:bg-amber-400 transition cursor-pointer flex items-center gap-1 shadow-xs"
                                title="Upload Gate Pass receipt"
                              >
                                <UploadCloud size={11} strokeWidth={2.5} />
                                <span>Pass</span>
                              </button>
                            ) : !txn.confirmed ? (
                              <button
                                type="button"
                                onClick={() => onConfirmOrder(txn.id)}
                                className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/40 font-bold text-[10px] uppercase hover:bg-emerald-500 hover:text-black transition cursor-pointer flex items-center gap-1"
                                title="Confirm into sales ledger"
                              >
                                <Check size={11} strokeWidth={2.5} />
                                <span>Confirm</span>
                              </button>
                            ) : null}

                            {/* Pay button if due */}
                            {info.due > 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenPayModal(txn)}
                                className="px-2 py-1 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-400 font-bold text-[10px] uppercase hover:bg-emerald-500 hover:text-black transition cursor-pointer flex items-center gap-1"
                                title={`Record Payment (Due: ${fmt(info.due)})`}
                              >
                                <CreditCard size={11} />
                                <span>Pay</span>
                              </button>
                            )}

                            {/* Check All Details button */}
                            <button
                              type="button"
                              onClick={() => setInspectOrderTxn(txn)}
                              className="px-2 py-1 rounded bg-[var(--yellow)]/15 border border-[var(--yellow)] text-[var(--yellow)] font-bold text-[10px] uppercase hover:bg-[var(--yellow)] hover:text-black transition cursor-pointer flex items-center gap-1"
                              title="Check complete order details dossier"
                            >
                              <Eye size={11} />
                              <span>Details</span>
                            </button>

                            {/* Dedicated Instant Print Thermal Receipt Shortcut + History Indicator */}
                            {(() => {
                              const thermalSummary = printSummaryMap[txn.id];
                              return (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    printThermalReceiptDocument({
                                      transaction: txn,
                                      customerPayments,
                                      companyName
                                    });
                                  }}
                                  className={`px-2 py-1 rounded border font-bold text-[10px] uppercase transition cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums ${
                                    thermalSummary
                                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-400 hover:text-black'
                                      : 'bg-sky-500/15 border-sky-500/45 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white'
                                  }`}
                                  title={
                                    thermalSummary
                                      ? `Thermal receipt generated ${thermalSummary.count}x (Last: ${thermalSummary.lastEntry.dateStr} ${thermalSummary.lastEntry.timeStr}) — Click to reprint`
                                      : 'Print Thermal Receipt'
                                  }
                                  aria-label={
                                    thermalSummary
                                      ? `Thermal receipt printed ${thermalSummary.count} times`
                                      : 'Print Thermal Receipt'
                                  }
                                >
                                  {thermalSummary ? <CheckCircle2 size={11} /> : <Printer size={11} />}
                                  <span>{thermalSummary ? `Thermal · ${thermalSummary.count}x` : 'Thermal'}</span>
                                </button>
                              );
                            })()}

                            {/* Print Batch Label (QR linked to Batch ID & Tracking Number) */}
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setBatchLabelTxn(txn);
                              }}
                              className="px-2 py-1 rounded border border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-[var(--yellow)] hover:text-black font-bold text-[10px] uppercase transition cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
                              title="Print Batch Label with QR code linked to Batch ID & Tracking Number"
                            >
                              <QrCode size={11} />
                              <span>Print Batch Label</span>
                            </button>

                            {/* Print / Export / WhatsApp Icons Group */}
                            <div className="flex items-center border border-[var(--steel-line)] rounded bg-[var(--panel-raised)] overflow-hidden shrink-0">
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleShareWhatsAppOrder(txn, 'order');
                                }}
                                className={`p-1 transition cursor-pointer ${
                                  whatsappSentId === txn.id
                                    ? 'bg-emerald-500 text-black'
                                    : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500 hover:text-black'
                                }`}
                                title={(() => {
                                  const contact = resolveOrderClientContact(txn, factories);
                                  return contact.phoneDigits
                                    ? `Share formatted summary on WhatsApp (${contact.rawContact})`
                                    : 'Share formatted summary on WhatsApp';
                                })()}
                                aria-label={`Share Order #${txn.id} on WhatsApp`}
                              >
                                {whatsappSentId === txn.id ? <Check size={11} strokeWidth={2.5} /> : <MessageCircle size={11} />}
                              </button>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleShareSmsOrder(txn, 'order');
                                }}
                                className={`p-1 transition cursor-pointer ${
                                  smsSentId === txn.id
                                    ? 'bg-sky-500 text-black'
                                    : 'text-sky-600 dark:text-sky-400 hover:bg-sky-500 hover:text-black'
                                }`}
                                title={(() => {
                                  const contact = resolveOrderClientContact(txn, factories);
                                  return contact.phoneDigits
                                    ? `Send short order & balance SMS to ${contact.rawContact}`
                                    : 'Send short order & balance SMS';
                                })()}
                                aria-label={`Send Order #${txn.id} via SMS`}
                              >
                                {smsSentId === txn.id ? <Check size={11} strokeWidth={2.5} /> : <MessageSquare size={11} />}
                              </button>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  setSelectedPdfTxn(txn);
                                }}
                                className="p-1 hover:bg-[var(--panel)] text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
                                title="Invoice PDF"
                              >
                                <FileText size={11} />
                              </button>
                              <button
                                type="button"
                                disabled={exportingJpgId === txn.id}
                                onClick={async e => {
                                  e.stopPropagation();
                                  try {
                                    setExportingJpgId(txn.id);
                                    await exportSingleTransactionJPG({
                                      transaction: txn,
                                      customerPayments,
                                      companyName
                                    });
                                  } catch (err) {
                                    console.error('Failed to export JPG invoice', err);
                                  } finally {
                                    setExportingJpgId(null);
                                  }
                                }}
                                className="p-1 hover:bg-[var(--panel)] text-[var(--text-dim)] hover:text-[var(--text)] transition disabled:opacity-50 cursor-pointer"
                                title="Invoice JPG"
                              >
                                <ImageIcon size={11} />
                              </button>
                            </div>

                            {/* Delete button */}
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmTxn(txn)}
                              className="p-1 rounded text-[var(--text-dim)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition cursor-pointer"
                              title="Delete transaction"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Dedicated Expand Batch Details Row */}
                      {isBatchExpanded && (
                        <tr className="bg-[var(--panel-raised)]/60 ledger-expanded-row">
                          <td colSpan={11} className="px-4 py-3 border-b border-[var(--steel-line)]">
                            {renderBatchDetailsSection(txn, isDelivered)}
                          </td>
                        </tr>
                      )}

                      {/* Expandable Row Content: Quick breakdown */}
                      {isExpanded && (
                        <tr className="bg-[var(--panel-raised)]/40 ledger-expanded-row">
                          <td colSpan={11} className="px-6 py-4 border-b border-[var(--steel-line)]">
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--steel-line)]/50 pb-2">
                                <span className="font-bold text-xs uppercase text-[var(--text)] flex items-center gap-2">
                                  <Package size={13} className="text-[var(--yellow)]" />
                                  <span>Order #{txn.id} — Full Items Breakdown</span>
                                </span>
                                <div className="flex flex-wrap items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => toggleBatchDetails(txn.id)}
                                    className={`text-xs font-bold flex items-center gap-1 cursor-pointer transition ${
                                      isBatchExpanded ? 'text-amber-700 dark:text-amber-300' : 'text-amber-700/90 dark:text-amber-400/90 hover:text-amber-600 dark:hover:text-amber-300'
                                    }`}
                                  >
                                    <Barcode size={12} />
                                    <span>{isBatchExpanded ? 'Hide Batch Details' : 'Expand Batch Details'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setInspectOrderTxn(txn)}
                                    className="text-xs font-bold text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>Open Comprehensive Dossier</span>
                                    <ExternalLink size={12} />
                                  </button>
                                </div>
                              </div>

                              {/* Nested items table */}
                              <div className="rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] overflow-x-auto max-w-full ledger-scroll-container ledger-card-shell">
                                <table className="w-full text-left text-xs sm:min-w-[480px] ledger-responsive-table">
                                  <thead className="bg-[var(--panel-raised)] text-[10px] uppercase text-[var(--text-dim)] border-b border-[var(--steel-line)]">
                                    <tr>
                                      <th className="px-3 py-1.5">Item</th>
                                      <th className="px-3 py-1.5">Specs (Size / Color)</th>
                                      <th className="px-3 py-1.5 text-right">Quantity</th>
                                      <th className="px-3 py-1.5 text-right">Rate</th>
                                      <th className="px-3 py-1.5 text-right">Subtotal</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[var(--steel-line)]/40">
                                    {parsedItems.map((it, idx) => (
                                      <tr key={idx}>
                                        <td className="px-3 py-1.5 font-bold text-[var(--text)] font-sans" data-label="Item" data-card-role="primary">
                                          <div>{it.name}</div>
                                          {(it.batchId || it.trackingNumber) && (
                                            <div className="flex items-center gap-1.5 mt-0.5 text-[9px] font-mono font-normal flex-wrap">
                                              {it.batchId && (
                                                <span className="px-1 py-0.5 rounded bg-[var(--yellow)]/10 text-[var(--yellow)] border border-[var(--yellow)]/20">
                                                  Batch: {it.batchId}
                                                </span>
                                              )}
                                              {it.trackingNumber && (
                                                <span className="px-1 py-0.5 rounded bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20">
                                                  Trk: {it.trackingNumber}
                                                </span>
                                              )}
                                            </div>
                                          )}
                                        </td>
                                        <td className="px-3 py-1.5 text-[var(--text-dim)]" data-label="Specs" data-card-role="metric">
                                          <span>{[it.size || txn.sizes, it.color || txn.colors].filter(Boolean).join(' · ') || '—'}</span>
                                        </td>
                                        <td className="px-3 py-1.5 text-right text-[var(--text)] tabular-nums" data-label="Quantity" data-card-role="metric">
                                          <span>{it.qty} pcs</span>
                                        </td>
                                        <td className="px-3 py-1.5 text-right text-[var(--text-dim)] tabular-nums" data-label="Rate" data-card-role="metric">
                                          <span>{fmt(it.rate)}</span>
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-bold text-[var(--yellow)] tabular-nums" data-label="Subtotal" data-card-role="metric">
                                          <span>{fmt(it.total)}</span>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>

                              {/* Footer details row */}
                              <div className="flex flex-wrap items-center justify-between text-[11px] text-[var(--text-dim)] pt-1 tabular-nums">
                                <div className="flex items-center gap-3">
                                  <span>Customer: <strong className="text-[var(--text)]">{txn.factory || 'Walk-in'}</strong></span>
                                  <span>·</span>
                                  <span>Total Paid: <strong className="text-emerald-600 dark:text-emerald-400">{fmt(info.amountPaid)}</strong></span>
                                  <span>·</span>
                                  <span>Due: <strong className={info.due > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}>{fmt(info.due)}</strong></span>
                                </div>
                                {isDelivered && (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">Gate Pass: {txn.gateSequenceNo || 'Verified'}</span>
                                    <button
                                      type="button"
                                      onClick={() => setViewGatePassTxn(txn)}
                                      className="text-[10px] text-[var(--yellow)] underline hover:opacity-80 cursor-pointer"
                                    >
                                      View Document
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot className="bg-[var(--panel-raised)] font-bold text-xs divide-y divide-[var(--steel-line)] border-t-2 border-[var(--yellow)]">
                <tr className="bg-[var(--panel-raised)] text-[var(--text)]">
                  <td className="px-2.5 py-3 text-center text-sky-700 dark:text-sky-300 font-bold text-[10px] tabular-nums">
                    {selectedTransactions.length > 0 ? `${selectedTransactions.length}✓` : ''}
                  </td>
                  <td className="px-2 py-3 text-center text-[var(--yellow)] font-bold text-sm">Σ</td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="font-black text-[var(--yellow)] text-xs">
                      {dynamicSummary.totalOrders} {dynamicSummary.totalOrders === 1 ? 'Order' : 'Orders'}
                    </div>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap text-[10px] text-[var(--text-dim)] font-normal">
                    {dynamicSummary.isFiltered ? `Filtered (${dynamicSummary.allOrdersCount} total)` : 'All Records'}
                  </td>
                  <td className="px-3 py-3 text-[11px] text-[var(--text-dim)] font-semibold truncate max-w-[190px]">
                    Ledger Aggregate
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className="font-bold text-[var(--text)] text-xs">
                      {dynamicSummary.totalQty.toLocaleString()} pcs
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap text-sm font-black text-[var(--yellow)] tabular-nums">
                    {fmt(dynamicSummary.aggregateValue)}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap font-mono tabular-nums">
                    <div
                      className={`text-xs font-black ${
                        dynamicSummary.totalNetProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {dynamicSummary.totalNetProfit >= 0 ? '+' : '-'}
                      {fmt(Math.abs(dynamicSummary.totalNetProfit))}{' '}
                      <span className="text-[10px] font-semibold">
                        ({dynamicSummary.aggregateProfitMargin >= 0 ? '+' : ''}
                        {dynamicSummary.aggregateProfitMargin.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--text-dim)] font-normal">
                      Raw: {fmt(dynamicSummary.totalRawCost)} · Ovh: {fmt(dynamicSummary.totalOverheadCost)}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-center whitespace-nowrap">
                    <div className="flex flex-col items-center justify-center text-[10px] leading-tight">
                      <span className="text-emerald-400 font-bold">Paid: {fmt(dynamicSummary.totalPaid)}</span>
                      {dynamicSummary.totalDue > 0 ? (
                        <span className="text-red-400 font-bold">Due: {fmt(dynamicSummary.totalDue)}</span>
                      ) : (
                        <span className="text-emerald-400/70 text-[9px]">Fully Settled</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-center whitespace-nowrap text-[10px]">
                    <span className="text-emerald-400 font-bold">{dynamicSummary.deliveredCount} Cleared</span>
                    {dynamicSummary.pendingPassCount > 0 && (
                      <span className="text-amber-400 font-bold block text-[9px]">{dynamicSummary.pendingPassCount} Pass Pending</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap text-[10px] text-[var(--text-dim)]">
                    Aggregate Ledger
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    ) : (
        /* ==================== REFINED VISUAL CARDS VIEW ==================== */
        <div className="space-y-3 font-mono">
          <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[11px]">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--text-dim)] hover:text-[var(--text)]">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                className="w-3.5 h-3.5 rounded accent-[var(--yellow)] cursor-pointer"
              />
              <span className="font-bold">Select All Visible ({filteredTxns.length})</span>
            </label>
            {selectedTransactions.length > 0 && (
              <button
                type="button"
                onClick={() => setIsBatchPrintModalOpen(true)}
                className="whitespace-nowrap shrink-0 flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--yellow)] text-black font-bold text-[10px] uppercase cursor-pointer"
              >
                <Printer size={11} />
                <span>Batch Print ({selectedTransactions.length})</span>
              </button>
            )}
          </div>

          {filteredTxns.map(txn => {
            const info = getPaidInfo(txn);
            const isDelivered = !!txn.receiptUrl;
            const isPdf =
              txn.gatePass?.fileType === 'pdf' ||
              txn.receiptUrl?.startsWith('data:application/pdf') ||
              txn.gatePass?.fileName?.toLowerCase().endsWith('.pdf');
            const isBatchExpanded = expandedBatchRowIds.has(txn.id);
            const parsedItems = parseTransactionItems(txn);
            const isSelected = selectedTxnIds.has(txn.id);

            return (
              <div
                key={txn.id}
                id={`txn-card-${txn.id}`}
                className={`p-4 rounded-xl transition space-y-3 text-xs bg-[var(--panel)] border ${
                  isSelected
                    ? 'border-sky-400 shadow-sm ring-1 ring-sky-400/40'
                    : !isDelivered
                    ? 'border-amber-500/40 hover:border-amber-400/80 shadow-xs'
                    : 'border-[var(--steel-line)] hover:border-[var(--yellow)]'
                }`}
              >
                {/* Card Top Row: Checkbox, Order ID, Date, Status Chips */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--steel-line)]/60 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectTxn(txn.id)}
                      onClick={e => e.stopPropagation()}
                      aria-label={`Select order #${txn.id} for batch print`}
                      className="w-4 h-4 rounded accent-[var(--yellow)] cursor-pointer shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => setInspectOrderTxn(txn)}
                      className="font-black text-base text-[var(--yellow)] hover:underline cursor-pointer flex items-center gap-1"
                      title="Inspect complete order details"
                    >
                      <span>#{txn.id}</span>
                    </button>
                    <span className="text-[var(--text-dim)] text-[11px] flex items-center gap-1.5">
                      <Clock size={11} />
                      <span>{txn.date} · {txn.time}</span>
                    </span>
                    {txn.confirmed ? (
                      <span className="txn-status-badge bg-emerald-500/15 text-emerald-400 border-emerald-500/30">
                        <Check size={10} strokeWidth={2.5} /> In Sales
                      </span>
                    ) : (
                      <span className="txn-status-badge bg-amber-500/15 text-amber-400 border-amber-500/30">
                        Pending
                      </span>
                    )}
                    {(() => {
                      const cardBatchId = resolveEffectiveBatchId(txn);
                      const priority = batchMetadataMap.get(cardBatchId)?.priority || 'normal';
                      const pMeta = BATCH_PRIORITY_META[priority];
                      return (
                        <span
                          className={`txn-status-badge border ${pMeta.badgeClass}`}
                          title={`Batch ${cardBatchId} priority: ${pMeta.label}`}
                        >
                          {pMeta.label} · {cardBatchId}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Dispatch / Gate Pass Status Pill */}
                  <div>
                    {isDelivered ? (
                      <div className="flex items-center gap-1.5">
                        <span className="txn-status-badge txn-status-badge-lg bg-emerald-500/15 text-emerald-400 border-emerald-500/30">
                          <ShieldCheck size={11} strokeWidth={2.5} />
                          <span className="truncate max-w-[90px]" title={txn.gateSequenceNo || txn.gatePass?.gateSequenceNo || 'Verified'}>
                            {txn.gateSequenceNo || txn.gatePass?.gateSequenceNo || 'Verified'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setViewGatePassTxn(txn)}
                          className="px-2 h-6 inline-flex items-center justify-center rounded text-[10px] font-bold uppercase border bg-[var(--panel-raised)] text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer shrink-0"
                          title="View attached gate pass"
                        >
                          {isPdf ? 'PDF' : 'JPG'}
                        </button>
                      </div>
                    ) : (
                      <span className="txn-status-badge txn-status-badge-lg bg-amber-500/15 text-amber-400 border-amber-500/30">
                        <Lock size={10} />
                        <span>Awaiting Pass</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Middle: Customer, Items Summary, Pricing */}
                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] items-start md:items-center gap-3">
                  {/* Left: Customer & Items */}
                  <div className="txn-item-summary-container">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-[var(--text)] font-sans truncate max-w-[280px]">
                        {txn.factory || 'Walk-in Customer'}
                      </span>
                      {txn.factory && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--yellow)] text-[10px] font-bold shrink-0">
                          Workshop
                        </span>
                      )}
                    </div>
                    <div className="txn-item-summary-text text-xs" title={txn.itemsSummary}>
                      {txn.itemsSummary}
                    </div>
                    <div className="txn-item-summary-meta">
                      <span className="shrink-0 font-medium">
                        {parsedItems.length} {parsedItems.length === 1 ? 'item' : 'items'} ({txn.itemCount || 1} pcs)
                      </span>
                      {(() => {
                        const cleanSizes = txn.sizes?.split(/[,;]/).map(s => s.trim()).filter(s => s && s !== '-' && s !== '—').join(', ');
                        const cleanColors = txn.colors?.split(/[,;]/).map(s => s.trim()).filter(s => s && s !== '-' && s !== '—').join(', ');
                        const specChips = [cleanSizes && `Size: ${cleanSizes}`, cleanColors && `Color: ${cleanColors}`].filter(Boolean);
                          return specChips.length > 0 ? (
                            <>
                              <span>·</span>
                              <span className="truncate">{specChips.join(' | ')}</span>
                            </>
                          ) : null;
                        })()}
                      {txn.customerSignature && (
                        <>
                          <span>·</span>
                          <button
                            type="button"
                            onClick={() => setInspectOrderTxn(txn)}
                            className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                            title="View customer signature on order details"
                          >
                            Signed
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: Total, Batch Profitability & Balance Due */}
                  <div className="flex md:flex-col items-center md:items-end justify-between md:justify-center gap-1.5 shrink-0 pt-1 md:pt-0 border-t md:border-t-0 border-[var(--steel-line)]/40">
                    <div className="font-black text-lg text-[var(--yellow)] whitespace-nowrap tabular-nums">
                      {fmt(txn.total)}
                    </div>
                    {(() => {
                      const bId = resolveEffectiveBatchId(txn);
                      const batchProf = profitabilityDataset.byBatchId[bId];
                      if (!batchProf) return null;
                      return (
                        <div className="text-right font-mono tabular-nums">
                          <div
                            className={`text-xs font-bold ${
                              batchProf.netProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            Batch P/L: {batchProf.netProfit >= 0 ? '+' : '-'}
                            {fmt(Math.abs(batchProf.netProfit))} ({batchProf.marginPercent >= 0 ? '+' : ''}
                            {batchProf.marginPercent.toFixed(1)}%)
                          </div>
                          <div className="text-[10px] text-[var(--text-dim)]">
                            Raw {fmt(batchProf.rawMaterialCost)} · Ovh {fmt(batchProf.productionOverhead)}
                          </div>
                        </div>
                      );
                    })()}
                    <div className="flex items-center gap-1.5">
                      <span className={`txn-status-badge min-w-[95px] ${
                        info.status === 'Paid'
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : info.status === 'Partial'
                          ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          : 'bg-red-500/15 text-red-400 border-red-500/30'
                      }`}>
                        {info.status === 'Paid' ? 'Paid in Full' : info.status === 'Partial' ? `Partial (${fmt(info.due)})` : `Due: ${fmt(info.due)}`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Bottom: Clean Structured Actions Group */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--steel-line)]/50">
                  {/* Left: Details and Batch Toggle */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setInspectOrderTxn(txn)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)] text-[var(--yellow)] hover:bg-[var(--yellow)] hover:text-black font-bold text-xs uppercase transition cursor-pointer"
                    >
                      <Eye size={13} />
                      <span>Check All Details</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleBatchDetails(txn.id)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono font-bold uppercase transition cursor-pointer ${
                        isBatchExpanded
                          ? 'bg-amber-500/25 border-amber-500/70 text-amber-300 shadow-xs'
                          : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-amber-300 hover:border-amber-500/40'
                      }`}
                      title="Expand Batch Details & Tracking Info"
                    >
                      <Barcode size={13} className={isBatchExpanded ? 'text-amber-400' : 'text-[var(--text-dim)]'} />
                      <span>{isBatchExpanded ? 'Hide Batch' : 'Expand Batch Details'}</span>
                      {isBatchExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const bId = txn.batchId || getBatchInfo(txn).effectiveBatchId;
                        jumpToBatchHistory(bId);
                      }}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono font-bold uppercase transition cursor-pointer bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500 hover:text-black"
                      title="Open this batch in Batch History Timeline"
                    >
                      <History size={13} />
                      <span>Timeline</span>
                    </button>
                  </div>

                  {/* Right: Operational Actions */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* Gate Pass action */}
                    {!isDelivered ? (
                      <button
                        type="button"
                        onClick={() => setUploadGatePassTxn(txn)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 text-black font-black text-[10px] uppercase hover:bg-amber-400 transition cursor-pointer shadow-xs"
                        title="Upload Gate Pass receipt"
                      >
                        <UploadCloud size={12} strokeWidth={2.5} />
                        <span>Upload Pass</span>
                      </button>
                    ) : !txn.confirmed ? (
                      <button
                        type="button"
                        onClick={() => onConfirmOrder(txn.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500 font-bold text-[10px] uppercase hover:bg-emerald-500 hover:text-black transition cursor-pointer"
                      >
                        <Check size={11} strokeWidth={2.5} />
                        <span>Confirm Order</span>
                      </button>
                    ) : null}

                    {/* Pay button */}
                    {info.due > 0 && (
                      <button
                        type="button"
                        onClick={() => handleOpenPayModal(txn)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500 text-emerald-400 font-bold text-[10px] uppercase hover:bg-emerald-500 hover:text-black transition cursor-pointer"
                      >
                        <CreditCard size={11} />
                        <span>Pay</span>
                      </button>
                    )}

                    {/* Dedicated Print Thermal Receipt Shortcut + History Indicator */}
                    {(() => {
                      const thermalSummary = printSummaryMap[txn.id];
                      return (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            printThermalReceiptDocument({
                              transaction: txn,
                              customerPayments,
                              companyName
                            });
                          }}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-bold text-[10px] uppercase transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                            thermalSummary
                              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-400 hover:text-black'
                              : 'bg-sky-500/15 border-sky-400/50 text-sky-300 hover:bg-sky-400 hover:text-black'
                          }`}
                          title={
                            thermalSummary
                              ? `Thermal receipt generated ${thermalSummary.count}x (Last: ${thermalSummary.lastEntry.dateStr} ${thermalSummary.lastEntry.timeStr}) — Click to reprint`
                              : 'Print Thermal Receipt'
                          }
                          aria-label={
                            thermalSummary
                              ? `Thermal receipt printed ${thermalSummary.count} times`
                              : 'Print Thermal Receipt'
                          }
                        >
                          {thermalSummary ? <CheckCircle2 size={12} /> : <Printer size={12} />}
                          <span>
                            {thermalSummary
                              ? `Printed ${thermalSummary.count}x · ${thermalSummary.lastEntry.timeStr}`
                              : 'Print Thermal Receipt'}
                          </span>
                        </button>
                      );
                    })()}

                    {/* Print Batch Label (QR linked to Batch ID & Tracking Number) */}
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        setBatchLabelTxn(txn);
                      }}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-[var(--yellow)] hover:text-black font-bold text-[10px] uppercase transition cursor-pointer whitespace-nowrap shrink-0"
                      title="Print Batch Label with QR code linked to Batch ID & Tracking Number"
                    >
                      <QrCode size={12} />
                      <span>Print Batch Label</span>
                    </button>

                    {/* Direct WhatsApp Share Button */}
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        handleShareWhatsAppOrder(txn, 'order');
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-bold text-[10px] uppercase transition cursor-pointer whitespace-nowrap shrink-0 ${
                        whatsappSentId === txn.id
                          ? 'bg-emerald-500 border-emerald-400 text-black'
                          : 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-black'
                      }`}
                      title={(() => {
                        const contact = resolveOrderClientContact(txn, factories);
                        return contact.phoneDigits
                          ? `Share formatted summary on WhatsApp (${contact.rawContact})`
                          : 'Share formatted summary on WhatsApp';
                      })()}
                    >
                      {whatsappSentId === txn.id ? <Check size={12} strokeWidth={2.5} /> : <MessageCircle size={12} />}
                      <span>{whatsappSentId === txn.id ? 'Sent' : 'WhatsApp'}</span>
                    </button>

                    {/* Direct Cellular SMS Button */}
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        handleShareSmsOrder(txn, 'order');
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-bold text-[10px] uppercase transition cursor-pointer whitespace-nowrap shrink-0 ${
                        smsSentId === txn.id
                          ? 'bg-sky-500 border-sky-400 text-black'
                          : 'bg-sky-500/15 border-sky-500/45 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-black'
                      }`}
                      title={(() => {
                        const contact = resolveOrderClientContact(txn, factories);
                        return contact.phoneDigits
                          ? `Send short order & balance summary on SMS (${contact.rawContact})`
                          : 'Send short order & balance summary on SMS';
                      })()}
                    >
                      {smsSentId === txn.id ? <Check size={12} strokeWidth={2.5} /> : <MessageSquare size={12} />}
                      <span>{smsSentId === txn.id ? 'Opened' : 'SMS'}</span>
                    </button>

                    {/* Docs Group */}
                    <div className="flex items-center border border-[var(--steel-line)] rounded-lg bg-[var(--panel-raised)] overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setSelectedPdfTxn(txn);
                        }}
                        className="px-2 py-1.5 text-[10px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] transition flex items-center gap-1 cursor-pointer"
                        title="Invoice PDF"
                      >
                        <FileText size={11} />
                        <span>PDF</span>
                      </button>
                      <button
                        type="button"
                        disabled={exportingJpgId === txn.id}
                        onClick={async e => {
                          e.stopPropagation();
                          try {
                            setExportingJpgId(txn.id);
                            await exportSingleTransactionJPG({
                              transaction: txn,
                              customerPayments,
                              companyName
                            });
                          } catch (err) {
                            console.error('Failed to export JPG invoice', err);
                          } finally {
                            setExportingJpgId(null);
                          }
                        }}
                        className="px-2 py-1.5 text-[10px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] transition flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        title="Invoice JPG"
                      >
                        <ImageIcon size={11} />
                        <span>JPG</span>
                      </button>
                    </div>

                    {/* Nil button if due */}
                    {info.due > 0 && (
                      <button
                        type="button"
                        onClick={() => onNilOrder(txn.id)}
                        className="px-2 py-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-red-600 dark:hover:text-red-400 text-[10px] font-bold uppercase transition cursor-pointer"
                        title="Write off balance"
                      >
                        Nil
                      </button>
                    )}

                    {/* Delete button */}
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmTxn(txn)}
                      className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-red-600 dark:hover:text-red-400 hover:border-red-400 transition cursor-pointer"
                      title="Delete order"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* Expand Batch Details Section for Card View */}
                {isBatchExpanded && (
                  <div className="pt-2 border-t border-[var(--steel-line)]/50">
                    {renderBatchDetailsSection(txn, isDelivered)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* STICKY BOTTOM SUMMARY ROW — Hidden when Floating Batch Print Dock is active to prevent overlap */}
      {filteredTxns.length > 0 && selectedTransactions.length === 0 && (
        <div className="sticky bottom-2 z-20 mt-3 pt-1">
          <div className="rounded-xl border-2 border-[var(--yellow)]/60 bg-[var(--panel-raised)]/95 backdrop-blur-md shadow-2xl p-3 sm:px-4 sm:py-3 transition-all duration-200">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 text-xs">
              {/* Left: Total Orders & Pieces Breakdown */}
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-[var(--yellow)] text-black font-black flex items-center justify-center shrink-0 shadow-sm">
                  <Calculator size={18} strokeWidth={2.5} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-xs uppercase text-[var(--text-dim)] tracking-wider">
                      Ledger Summary
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-bold text-[var(--text)] tabular-nums">
                      {dynamicSummary.totalOrders} {dynamicSummary.totalOrders === 1 ? 'Order' : 'Orders'}
                    </span>
                    {dynamicSummary.isFiltered && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 tabular-nums">
                        Filtered ({dynamicSummary.allOrdersCount} total)
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)] mt-0.5 flex items-center gap-2 tabular-nums">
                    <span>Total Quantity: <strong className="text-[var(--text)]">{dynamicSummary.totalQty.toLocaleString()} pcs</strong></span>
                    <span>·</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{dynamicSummary.deliveredCount} Cleared</span>
                    {dynamicSummary.pendingPassCount > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-amber-600 dark:text-amber-400 font-semibold">{dynamicSummary.pendingPassCount} Pass Pending</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Aggregate Value, Batch Profitability & Balance Badges */}
              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--steel-line)]/50 tabular-nums">
                {/* Net Profitability */}
                <div className="text-left sm:text-right">
                  <div className="text-[10px] uppercase font-bold text-[var(--text-dim)]">Net Profitability</div>
                  <div className={`text-xs sm:text-sm font-bold ${dynamicSummary.totalNetProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {dynamicSummary.totalNetProfit >= 0 ? '+' : '-'}
                    {fmt(Math.abs(dynamicSummary.totalNetProfit))}{' '}
                    <span className="text-[10px] font-semibold">
                      ({dynamicSummary.aggregateProfitMargin >= 0 ? '+' : ''}
                      {dynamicSummary.aggregateProfitMargin.toFixed(1)}%)
                    </span>
                  </div>
                </div>

                {/* Collected / Paid */}
                <div className="text-left sm:text-right">
                  <div className="text-[10px] uppercase font-bold text-[var(--text-dim)]">Collected</div>
                  <div className="text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400">{fmt(dynamicSummary.totalPaid)}</div>
                </div>

                {/* Balance Due */}
                <div className="text-left sm:text-right">
                  <div className="text-[10px] uppercase font-bold text-[var(--text-dim)]">Balance Due</div>
                  <div className={`text-xs sm:text-sm font-bold ${dynamicSummary.totalDue > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {fmt(dynamicSummary.totalDue)}
                  </div>
                </div>

                {/* Aggregate Value (Primary Highlight) */}
                <div className="pl-3 border-l border-[var(--steel-line)] text-right">
                  <div className="text-[10px] uppercase font-black tracking-wider text-[var(--yellow)]">Aggregate Value</div>
                  <div className="text-base sm:text-lg font-black text-[var(--yellow)] tracking-tight">
                    {fmt(dynamicSummary.aggregateValue)}
                  </div>
                </div>

                {/* Reset filter shortcut if filtered */}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="hidden lg:flex items-center gap-1 px-2 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[10px] font-bold text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer"
                    title="Reset search and filters to view all orders"
                  >
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      </>
    ) : (
      /* DEDICATED BATCH HISTORY & PRODUCTION LOT TIMELINE TAB */
      <div className="space-y-4">
        {/* Batch Selector & Filter Carousel Bar */}
        <div className="p-3.5 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] space-y-3 font-mono">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
                <Boxes size={18} />
              </div>
              <div>
                <h3 className="font-serif font-bold text-sm text-[var(--text)] flex items-center gap-2 font-sans">
                  <span>Select Production Batch / Lot</span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono">
                    {filteredBatches.length} of {batchList.length} Lots
                  </span>
                </h3>
                <p className="text-[11px] text-[var(--text-dim)] font-mono">
                  Audit production sequence, factory dispatches, and cumulative raw material impact
                </p>
              </div>
            </div>

            {/* Batch Search Input */}
            <div className="relative w-full sm:w-64">
              <Search size={13} className="absolute left-2.5 top-2.5 text-[var(--text-dim)]" />
              <input
                type="text"
                placeholder="Filter by Batch ID, Workshop..."
                value={batchSearchTerm}
                onChange={e => setBatchSearchTerm(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] placeholder:text-[var(--text-dim)] focus:outline-none focus:border-amber-500/50"
              />
            </div>
          </div>

          {/* Batch Chips Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 scrollbar-thin">
            {filteredBatches.length === 0 ? (
              <div className="text-xs text-[var(--text-dim)] py-2 italic">
                No batches found matching "{batchSearchTerm}".
              </div>
            ) : (
              filteredBatches.map(b => {
                const isSelected = (currentBatch?.batchId === b.batchId);
                return (
                  <button
                    key={b.batchId}
                    type="button"
                    onClick={() => setSelectedBatchId(b.batchId)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-mono transition cursor-pointer shrink-0 border ${
                      isSelected
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300 shadow-sm ring-1 ring-amber-500/50'
                        : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-amber-500/40'
                    }`}
                  >
                    <Tag size={13} className={isSelected ? 'text-amber-400' : 'text-[var(--text-dim)]'} />
                    <div className="text-left">
                      <div className="font-bold tracking-wider">{b.batchId}</div>
                      <div className="text-[10px] opacity-80 flex items-center gap-1.5">
                        <span>{b.transactions.length} {b.transactions.length === 1 ? 'order' : 'orders'}</span>
                        <span>•</span>
                        <span>{b.totalRods} rods</span>
                      </div>
                    </div>
                    {isSelected && (
                      <Check size={12} className="text-amber-400 ml-1 shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {currentBatch ? (
          <div className="space-y-4">
            {/* Batch Master Dossier Banner */}
            <div className="p-4 sm:p-5 rounded-xl bg-[var(--panel)] border border-amber-500/40 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--steel-line)] pb-3.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold uppercase tracking-wider">
                      Production Lot Dossier
                    </span>
                    <h2 className="font-mono font-black text-lg sm:text-xl text-[var(--yellow)] tracking-wider">
                      {currentBatch.batchId}
                    </h2>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold uppercase">
                      <CheckCircle2 size={11} />
                      <span>Quality Cleared</span>
                    </span>
                  </div>
                  <div className="text-xs text-[var(--text-dim)] flex items-center gap-2 flex-wrap font-sans">
                    <span className="flex items-center gap-1">
                      <Calendar size={13} />
                      <span>Lot Period: <strong className="text-[var(--text)] font-mono">{currentBatch.startDate}</strong> {currentBatch.startDate !== currentBatch.endDate && <>to <strong className="text-[var(--text)] font-mono">{currentBatch.endDate}</strong></>}</span>
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Factory size={13} />
                      <span>Workshops: <strong className="text-[var(--text)]">{Array.from(currentBatch.factories).join(', ') || 'Direct Factory Work'}</strong></span>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 font-mono flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const lotIds = currentBatch.transactions.map((t: Transaction) => t.id);
                      if (lotIds.length > 0) {
                        setSelectedTxnIds(new Set(lotIds));
                        setIsBatchPrintModalOpen(true);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white font-bold text-xs uppercase transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
                    title="Batch print thermal receipts for every order in this production lot"
                  >
                    <Printer size={13} />
                    <span>Batch Print Lot ({currentBatch.transactions.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportBatchReport}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] hover:bg-[var(--yellow)]/90 text-black font-bold text-xs uppercase transition cursor-pointer shadow-xs whitespace-nowrap shrink-0"
                    title="Generate PDF summary of batch material usage and order timeline using the Export Studio"
                  >
                    <Download size={13} strokeWidth={2.5} />
                    <span>Export Batch Report</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveMainTab('orders')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
                    title="Return to Orders Ledger"
                  >
                    <FileText size={13} />
                    <span>View Orders Ledger</span>
                  </button>
                </div>
              </div>

              {/* Batch High-Impact KPI Metrics */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 font-mono">
                <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                  <div className="text-[10px] uppercase text-[var(--text-dim)] flex items-center justify-between">
                    <span>Orders Processed</span>
                    <Package size={13} className="text-amber-400" />
                  </div>
                  <div className="text-lg font-bold text-[var(--text)] font-sans tabular-nums">
                    {currentBatch.transactions.length} <span className="text-xs text-[var(--text-dim)] font-mono">orders</span>
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)]">
                    {currentBatch.transactions.filter(t => !!t.receiptUrl).length} cleared with Gate Pass
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-amber-500/30 space-y-1">
                  <div className="text-[10px] uppercase text-amber-400 flex items-center justify-between">
                    <span>Total Down Rods</span>
                    <Layers size={13} className="text-amber-400" />
                  </div>
                  <div className="text-lg font-bold text-amber-400 font-sans tabular-nums">
                    {currentBatch.totalRods} <span className="text-xs text-[var(--text-dim)] font-mono">pcs</span>
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)]">
                    Precision cut & punched output
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                  <div className="text-[10px] uppercase text-[var(--text-dim)] flex items-center justify-between">
                    <span>Aggregate Lot Value</span>
                    <DollarSign size={13} className="text-[var(--yellow)]" />
                  </div>
                  <div className="text-lg font-bold text-[var(--yellow)] font-mono tabular-nums">
                    {fmt(currentBatch.totalValue)}
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                    Avg {fmt(Math.round(currentBatch.totalValue / (currentBatch.totalRods || 1)))}/rod
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-blue-500/30 space-y-1">
                  <div className="text-[10px] uppercase text-blue-400 flex items-center justify-between">
                    <span>Raw Steel Consumed</span>
                    <Scale size={13} className="text-blue-400" />
                  </div>
                  <div className="text-lg font-bold text-blue-300 font-mono tabular-nums">
                    {currentBatch.materialsSummary['M.S. Steel Pipe']
                      ? `${currentBatch.materialsSummary['M.S. Steel Pipe'].weightKg.toFixed(1)} kg`
                      : `${(currentBatch.totalRods * 0.9).toFixed(1)} kg`}
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)]">
                    Drawn from Gujranwala M.S. coil stock
                  </div>
                </div>

                {(() => {
                  const batchProf = profitabilityDataset.byBatchId[currentBatch.batchId];
                  const isPos = (batchProf?.netProfit ?? 0) >= 0;
                  return (
                    <div
                      className={`p-3 rounded-lg bg-[var(--panel-raised)] border space-y-1 col-span-2 lg:col-span-1 ${
                        isPos ? 'border-emerald-500/40' : 'border-red-500/40'
                      }`}
                    >
                      <div className={`text-[10px] uppercase flex items-center justify-between ${isPos ? 'text-emerald-400' : 'text-red-400'}`}>
                        <span>Batch Profitability</span>
                        <TrendingUp size={13} />
                      </div>
                      <div className={`text-lg font-bold font-mono tabular-nums ${isPos ? 'text-emerald-400' : 'text-red-400'}`}>
                        {isPos ? '+' : '-'}
                        {fmt(Math.abs(batchProf?.netProfit ?? 0))}
                        <span className="text-xs ml-1 font-semibold">
                          ({isPos ? '+' : ''}
                          {(batchProf?.marginPercent ?? 0).toFixed(1)}%)
                        </span>
                      </div>
                      <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                        Raw {fmt(batchProf?.rawMaterialCost ?? 0)} · Ovh {fmt(batchProf?.productionOverhead ?? 0)}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* CORE SECTION: Cumulative Material Usage from Raw Stock */}
            <div className="p-4 sm:p-5 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] space-y-4 font-mono">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--steel-line)] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
                    <Scale size={18} />
                  </div>
                  <div>
                    <h3 className="font-serif font-bold text-base text-[var(--text)] flex items-center gap-2 font-sans">
                      <span>Cumulative Material Usage from Raw Stock</span>
                      <span className="text-xs font-normal text-amber-400/90 font-serif">
                        (خام مال کی کل کھپت و دستیاب بیلنس)
                      </span>
                    </h3>
                    <p className="text-xs text-[var(--text-dim)] font-sans">
                      Dynamic reconciliation between recipe requirements for batch <strong>{currentBatch.batchId}</strong> and live raw inventory.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleExportBatchReport}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-amber-500/50 text-[11px] font-bold text-amber-300 hover:text-amber-200 transition cursor-pointer shadow-xs"
                    title="Export PDF summary of batch material usage and order timeline"
                  >
                    <Download size={12} />
                    <span>Export Batch Report</span>
                  </button>
                  <div className="text-xs text-[var(--text-dim)] flex items-center gap-1.5">
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-400" />
                    <span className="hidden sm:inline">Live Raw Warehouse Sync</span>
                  </div>
                </div>
              </div>

              {/* Material Progress & Gauge Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {rawStockComparison.map((m, idx) => {
                  const isPipe = m.materialName.toLowerCase().includes('pipe') || m.unit === 'kg';
                  const isFittings = m.materialName.toLowerCase().includes('bolt') || m.materialName.toLowerCase().includes('cotter');

                  return (
                    <div
                      key={idx}
                      className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-amber-500/40 transition space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className={`p-1.5 rounded-lg border text-xs ${
                            isPipe ? 'bg-amber-500/15 border-amber-500/30 text-amber-400' :
                            isFittings ? 'bg-purple-500/15 border-purple-500/30 text-purple-300' :
                            'bg-blue-500/15 border-blue-500/30 text-blue-300'
                          }`}>
                            {isPipe ? <Scale size={14} /> : isFittings ? <Tag size={14} /> : <Boxes size={14} />}
                          </div>
                          <div>
                            <div className="font-bold text-xs text-[var(--text)] truncate max-w-[170px]" title={m.materialName}>
                              {m.materialName}
                            </div>
                            <div className="text-[10px] text-[var(--text-dim)]">{m.stockCategory}</div>
                          </div>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          In Stock
                        </span>
                      </div>

                      {/* Usage Metrics */}
                      <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-[var(--steel-line)]/40">
                        <div>
                          <div className="text-[10px] uppercase text-[var(--text-dim)]">Batch Consumed</div>
                          <div className="text-base font-bold text-[var(--yellow)] mt-0.5">
                            {m.unit === 'kg' ? `${m.consumed.toFixed(1)} kg` : `${m.consumed} pcs`}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] uppercase text-[var(--text-dim)]">Live Raw Stock</div>
                          <div className="text-base font-bold text-[var(--text)] mt-0.5">
                            {m.unit === 'kg' ? `${m.liveStock.toFixed(0)} kg` : `${m.liveStock} pcs`}
                          </div>
                        </div>
                      </div>

                      {/* Utilization Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)]">
                          <span>Batch Share of Inventory:</span>
                          <span className="font-bold text-[var(--text)]">{m.utilizationRate.toFixed(1)}%</span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[var(--panel)] border border-[var(--steel-line)] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isPipe ? 'bg-gradient-to-r from-amber-500 to-yellow-400' :
                              isFittings ? 'bg-gradient-to-r from-purple-500 to-indigo-400' :
                              'bg-gradient-to-r from-blue-500 to-cyan-400'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(5, m.utilizationRate))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)] pt-0.5">
                          <span>Remaining after lot:</span>
                          <span className="font-mono text-[var(--text)] font-semibold">
                            {m.unit === 'kg' ? `${m.remainingAfterBatch.toFixed(1)} kg` : `${m.remainingAfterBatch} pcs`}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Detailed Cumulative Breakdown Table */}
              <div className="overflow-x-auto border border-[var(--steel-line)] rounded-xl ledger-card-shell p-2 sm:p-0">
                <table className="w-full text-xs text-left sm:min-w-[640px] ledger-responsive-table">
                  <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] uppercase text-[10px] border-b border-[var(--steel-line)] font-mono">
                    <tr>
                      <th className="px-3 py-2.5">Raw Material Description</th>
                      <th className="px-3 py-2.5">Inventory Category</th>
                      <th className="px-3 py-2.5 text-right">Batch Consumed</th>
                      <th className="px-3 py-2.5 text-right">Live Stock Balance</th>
                      <th className="px-3 py-2.5 text-right">Lot Draw Impact</th>
                      <th className="px-3 py-2.5 text-center">Warehouse Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--steel-line)]/50">
                    {rawStockComparison.map((m, idx) => (
                      <tr key={idx} className="hover:bg-[var(--panel-raised)]/40 transition">
                        <td className="px-3 py-2.5 font-bold text-[var(--text)]" data-label="Material" data-card-role="primary">
                          <div className="flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                            <span>{m.materialName}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[var(--text-dim)]" data-label="Category" data-card-role="metric">
                          <span>{m.stockCategory}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-[var(--yellow)] tabular-nums whitespace-nowrap" data-label="Batch Consumed" data-card-role="metric">
                          <span>{m.unit === 'kg' ? `${m.consumed.toFixed(1)} kg` : `${m.consumed} pcs`}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[var(--text)] tabular-nums whitespace-nowrap" data-label="Live Stock" data-card-role="metric">
                          <span>{m.unit === 'kg' ? `${m.liveStock.toFixed(0)} kg` : `${m.liveStock} pcs`}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[var(--text-dim)] tabular-nums" data-label="Lot Draw Impact" data-card-role="metric">
                          <span className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] whitespace-nowrap">
                            {m.utilizationRate.toFixed(1)}% of pool
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center" data-label="Warehouse Status" data-card-role="metric">
                          <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 whitespace-nowrap">
                            ✓ Verified Deducted
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* MATERIAL USAGE TREND & CONSUMPTION SPIKE DETECTION (RECHARTS LINE CHART) */}
            <div className="p-4 sm:p-5 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] space-y-4 font-mono">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
                    <TrendingUp size={18} />
                  </div>
                  <div>
                    <h3 className="font-serif font-bold text-base text-[var(--text)] flex items-center gap-2 font-sans">
                      <span>Material Usage Trend & Spike Detection</span>
                      <span className="text-xs font-normal text-amber-400/90 font-serif">
                        (میٹریل کھپت ٹرینڈ چارٹ)
                      </span>
                    </h3>
                    <p className="text-xs text-[var(--text-dim)] font-sans">
                      Order-by-order material consumption dynamics across batch <strong>{currentBatch.batchId}</strong>. Detects draw surges, heavy-gauge rods, and material allocation spikes.
                    </p>
                  </div>
                </div>

                {/* Metric Display Mode Switcher */}
                <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-sans">
                  <button
                    type="button"
                    onClick={() => setTrendMetricMode('per_order')}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      trendMetricMode === 'per_order'
                        ? 'bg-[var(--yellow)] text-black shadow-xs font-bold'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Zap size={12} />
                    <span>Per-Order Draw (Spike Analysis)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrendMetricMode('cumulative')}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      trendMetricMode === 'cumulative'
                        ? 'bg-[var(--yellow)] text-black shadow-xs font-bold'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Activity size={12} />
                    <span>Cumulative Growth Curve</span>
                  </button>
                </div>
              </div>

              {/* Spike Detection Diagnostics Strip */}
              {spikeAnalysis && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono">
                  <div className="p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-0.5">
                    <div className="text-[10px] uppercase text-[var(--text-dim)]">Peak Single Order Draw</div>
                    <div className="text-sm font-bold text-amber-400">
                      {spikeAnalysis.maxPipeOrder.pipeKg} kg <span className="text-[10px] text-[var(--text-dim)] font-normal font-sans">M.S. Pipe</span>
                    </div>
                    <div className="text-[10px] text-[var(--text-dim)] truncate" title={spikeAnalysis.maxPipeOrder.customer}>
                      {spikeAnalysis.maxPipeOrder.orderId} · {spikeAnalysis.maxPipeOrder.customer}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-0.5">
                    <div className="text-[10px] uppercase text-[var(--text-dim)]">Batch Average Draw</div>
                    <div className="text-sm font-bold text-[var(--text)]">
                      {spikeAnalysis.avgPipe} kg <span className="text-[10px] text-[var(--text-dim)] font-normal font-sans">/ order</span>
                    </div>
                    <div className="text-[10px] text-[var(--text-dim)]">
                      Across {materialTrendChartData.length} batch orders
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-0.5">
                    <div className="text-[10px] uppercase text-[var(--text-dim)]">Max Rod Intensity</div>
                    <div className="text-sm font-bold text-blue-300">
                      {spikeAnalysis.maxIntensityOrder.pipePerRod} kg <span className="text-[10px] text-[var(--text-dim)] font-normal font-sans">/ rod</span>
                    </div>
                    <div className="text-[10px] text-[var(--text-dim)] truncate">
                      {spikeAnalysis.maxIntensityOrder.orderId} (Heavy Spec)
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-0.5">
                    <div className="text-[10px] uppercase text-[var(--text-dim)]">Spike Diagnostic</div>
                    {spikeAnalysis.hasSpike ? (
                      <div className="text-xs font-bold text-amber-400 flex items-center gap-1 mt-0.5">
                        <AlertTriangle size={13} />
                        <span>Consumption Spike Detected</span>
                      </div>
                    ) : (
                      <div className="text-xs font-bold text-emerald-400 flex items-center gap-1 mt-0.5">
                        <CheckCircle2 size={13} />
                        <span>Balanced Consumption Rate</span>
                      </div>
                    )}
                    <div className="text-[10px] text-[var(--text-dim)]">
                      {spikeAnalysis.hasSpike ? 'Draw exceeded batch baseline by >15%' : 'Consistent draw across orders'}
                    </div>
                  </div>
                </div>
              )}

              {/* The Recharts Line Chart Container */}
              <div className="w-full h-72 pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={materialTrendChartData}
                    margin={{ top: 10, right: 25, left: -10, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--steel-line)" strokeOpacity={0.45} vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke="var(--text-dim)"
                      tick={{ fontSize: 11, fill: 'var(--text-dim)' }}
                      tickLine={false}
                    />
                    <YAxis
                      stroke="var(--text-dim)"
                      tick={{ fontSize: 11, fill: 'var(--text-dim)' }}
                      tickLine={false}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload;
                          const isSpike = spikeAnalysis?.avgPipe && data.pipeKg > spikeAnalysis.avgPipe * 1.15;
                          return (
                            <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-amber-500/50 shadow-2xl font-mono text-xs space-y-1.5 z-50">
                              <div className="flex items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-1">
                                <span className="font-bold text-[var(--yellow)]">{data.orderId} · {data.label}</span>
                                <span className="text-[10px] text-[var(--text-dim)]">{data.date}</span>
                              </div>
                              <div className="text-[11px] text-[var(--text-dim)] truncate max-w-[220px]">
                                Customer: <strong className="text-[var(--text)]">{data.customer}</strong>
                              </div>
                              <div className="space-y-0.5 pt-1 text-[11px]">
                                <div className="flex justify-between gap-4 text-amber-400">
                                  <span>M.S. Steel Pipe:</span>
                                  <strong>{trendMetricMode === 'cumulative' ? `${data.cumPipeKg} kg` : `${data.pipeKg} kg`}</strong>
                                </div>
                                <div className="flex justify-between gap-4 text-purple-300">
                                  <span>Safety Bolts & Pins:</span>
                                  <strong>{trendMetricMode === 'cumulative' ? `${data.cumBoltsPcs} pcs` : `${data.boltsPcs} pcs`}</strong>
                                </div>
                                <div className="flex justify-between gap-4 text-blue-300">
                                  <span>Rubber Bushings:</span>
                                  <strong>{trendMetricMode === 'cumulative' ? `${data.cumBushingsPcs} pcs` : `${data.bushingsPcs} pcs`}</strong>
                                </div>
                                <div className="flex justify-between gap-4 text-[var(--text)] border-t border-[var(--steel-line)]/50 pt-1">
                                  <span>Finished Output:</span>
                                  <strong>{data.rods} rods ({data.pipePerRod} kg/rod)</strong>
                                </div>
                              </div>
                              {isSpike && (
                                <div className="flex items-center gap-1 text-[10px] text-amber-400 font-bold bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/30">
                                  <AlertTriangle size={11} />
                                  <span>Draw Spike: &gt;15% above batch average</span>
                                </div>
                              )}
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />

                    {trendMetricMode === 'per_order' && spikeAnalysis && (
                      <ReferenceLine
                        y={spikeAnalysis.avgPipe}
                        stroke="#f59e0b"
                        strokeDasharray="4 4"
                        label={{ value: `Avg Pipe (${spikeAnalysis.avgPipe}kg)`, fill: '#f59e0b', fontSize: 10, position: 'insideTopRight' }}
                      />
                    )}

                    {trendMetricMode === 'per_order' ? (
                      <>
                        <Line
                          type="monotone"
                          dataKey="pipeKg"
                          name="M.S. Steel Pipe (kg)"
                          stroke="#f5b700"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: '#f5b700', strokeWidth: 1 }}
                          activeDot={{ r: 6 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="boltsPcs"
                          name="Safety Bolts & Pins (pcs)"
                          stroke="#c084fc"
                          strokeWidth={2}
                          dot={{ r: 3, fill: '#c084fc' }}
                        />
                        <Line
                          type="monotone"
                          dataKey="bushingsPcs"
                          name="Rubber Bushings (pcs)"
                          stroke="#38bdf8"
                          strokeWidth={2}
                          dot={{ r: 3, fill: '#38bdf8' }}
                        />
                        <Line
                          type="monotone"
                          dataKey="rods"
                          name="Down Rods Volume (pcs)"
                          stroke="#34d399"
                          strokeWidth={1.5}
                          strokeDasharray="3 3"
                          dot={{ r: 3, fill: '#34d399' }}
                        />
                      </>
                    ) : (
                      <>
                        <Line
                          type="monotone"
                          dataKey="cumPipeKg"
                          name="Cumulative Steel Pipe (kg)"
                          stroke="#f5b700"
                          strokeWidth={3}
                          dot={{ r: 4, fill: '#f5b700' }}
                          activeDot={{ r: 6 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="cumBoltsPcs"
                          name="Cumulative Safety Bolts (pcs)"
                          stroke="#c084fc"
                          strokeWidth={2}
                          dot={{ r: 3, fill: '#c084fc' }}
                        />
                        <Line
                          type="monotone"
                          dataKey="cumBushingsPcs"
                          name="Cumulative Bushings (pcs)"
                          stroke="#38bdf8"
                          strokeWidth={2}
                          dot={{ r: 3, fill: '#38bdf8' }}
                        />
                      </>
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Explanatory Footnote */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pt-2 border-t border-[var(--steel-line)]/40 text-[11px] text-[var(--text-dim)]">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  <span>Spike Threshold: Consumption &gt; 15% above batch order average ({spikeAnalysis?.avgPipe} kg).</span>
                </div>
                <div>
                  Correlates finished down rod specs with raw material inventory deductions.
                </div>
              </div>
            </div>

            {/* CHRONOLOGICAL ORDERS TIMELINE WITHIN THIS BATCH */}
            <div className="p-4 sm:p-5 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] space-y-4 font-mono">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--steel-line)] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
                    <Milestone size={18} />
                  </div>
                  <div>
                    <h3 className="font-serif font-bold text-base text-[var(--text)] flex items-center gap-2 font-sans">
                      <span>Chronological Batch Orders Timeline</span>
                      <span className="text-xs font-normal text-amber-400/90 font-serif">
                        (ترتیب وار آرڈرز ٹائم لائن)
                      </span>
                    </h3>
                    <p className="text-xs text-[var(--text-dim)] font-sans">
                      Chronological sequence of all orders processed under lot <strong>{currentBatch.batchId}</strong>, displaying individual material draws and progressive cumulative tallies.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleExportBatchReport}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500 hover:text-black border border-amber-500/40 text-[11px] font-bold text-amber-300 transition cursor-pointer shadow-xs"
                    title="Export PDF summary of batch material usage and order timeline"
                  >
                    <Download size={12} />
                    <span>Export Batch Report</span>
                  </button>
                  <span className="text-xs text-amber-400 font-bold px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30">
                    {timelineMilestones.length} Milestone {timelineMilestones.length === 1 ? 'Stage' : 'Stages'}
                  </span>
                </div>
              </div>

              {/* Vertical Timeline Tree */}
              <div className="relative pl-6 sm:pl-8 space-y-6 before:content-[''] before:absolute before:left-3 sm:before:left-4 before:top-3 before:bottom-3 before:w-0.5 before:bg-gradient-to-b before:from-amber-500 before:via-amber-500/40 before:to-emerald-500">
                {timelineMilestones.map((m) => {
                  const txn = m.transaction;
                  const paidInfo = getPaidInfo(txn);
                  const isDelivered = !!txn.receiptUrl;
                  const isLastMilestone = (m.milestoneIndex === timelineMilestones.length);

                  return (
                    <div key={txn.id} className="relative group">
                      {/* Milestone Connector Node */}
                      <div className="absolute -left-6 sm:-left-8 top-1 flex items-center justify-center">
                        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[var(--panel)] border-2 border-amber-500 text-amber-400 flex items-center justify-center font-bold text-[11px] shadow-sm group-hover:scale-110 transition">
                          {m.milestoneIndex}
                        </div>
                      </div>

                      {/* Milestone Card */}
                      <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-amber-500/50 transition shadow-sm space-y-3">
                        {/* Card Top: Order ID, Date, Customer & Status */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--steel-line)]/40 pb-2.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-400 font-bold text-xs">
                              Milestone #{m.milestoneIndex}
                            </span>
                            <button
                              type="button"
                              onClick={() => setInspectOrderTxn(txn)}
                              className="font-bold text-sm text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer"
                              title="Inspect Order Details"
                            >
                              <span>Order #{txn.id}</span>
                              <ArrowUpRight size={12} />
                            </button>
                            <span className="text-[var(--text-dim)] text-xs flex items-center gap-1">
                              <Calendar size={12} />
                              <span>{txn.date} {txn.time}</span>
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {/* Gate Pass Badge */}
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border flex items-center gap-1 ${
                              isDelivered
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            }`}>
                              {isDelivered ? <ShieldCheck size={11} /> : <ShieldAlert size={11} />}
                              <span>{isDelivered ? 'Pass Verified' : 'Awaiting Pass'}</span>
                            </span>

                            {/* Payment Badge */}
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                              paidInfo.status === 'Paid'
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                : 'bg-red-500/15 text-red-400 border-red-500/30'
                            }`}>
                              {paidInfo.status}
                            </span>
                          </div>
                        </div>

                        {/* Customer & Items booked */}
                        <div className="space-y-1">
                          <div className="font-bold text-sm text-[var(--text)] font-sans flex items-center gap-1.5">
                            <Factory size={14} className="text-amber-400" />
                            <span>{txn.factory || 'Walk-in Workshop Customer'}</span>
                          </div>
                          <div className="text-xs text-[var(--text-dim)] font-mono">
                            {txn.itemsSummary}
                            {txn.sizes && <span className="ml-1 text-[var(--text)]">· Spec: {txn.sizes}</span>}
                          </div>
                        </div>

                        {/* Order-Specific Material Draw */}
                        <div className="p-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]/50 space-y-2">
                          <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] flex items-center justify-between">
                            <span className="font-bold text-amber-400/90 flex items-center gap-1">
                              <Scale size={11} />
                              <span>Materials Consumed in this Order</span>
                            </span>
                            <span className="text-[var(--text)] font-bold">
                              {m.orderRods} Down Rods ({fmt(txn.total)})
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {Object.entries(m.orderMaterials).map(([matName, usage], idx2) => (
                              <span
                                key={idx2}
                                className="px-2 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] text-[11px] font-mono flex items-center gap-1"
                              >
                                <span className="text-[var(--text-dim)]">{matName}:</span>
                                <strong className="text-amber-300 font-bold">
                                  +{usage.unit === 'kg' ? `${usage.weightKg.toFixed(1)} kg` : `${usage.pieces} pcs`}
                                </strong>
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* PROGRESSIVE CUMULATIVE MILESTONE TALLY BANNER */}
                        <div className="p-3 rounded-lg bg-gradient-to-r from-amber-500/10 via-[var(--panel)] to-amber-500/10 border border-amber-500/30 space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-amber-300 flex items-center gap-1 text-[11px] uppercase tracking-wider">
                              <TrendingUp size={13} className="text-amber-400" />
                              <span>Running Cumulative Batch Total up to Milestone #{m.milestoneIndex}:</span>
                            </span>
                            <span className="font-mono font-black text-xs text-[var(--yellow)]">
                              {fmt(m.cumulativeValue)} ({m.cumulativeRods} Rods)
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs pt-1 border-t border-amber-500/20 font-mono">
                            {Object.entries(m.cumulativeMaterials).map(([cMat, cUsage], idx3) => {
                              const u = cUsage as { weightKg: number; pieces: number; unit: string };
                              return (
                                <div key={idx3} className="flex items-center gap-1">
                                  <span className="text-[var(--text-dim)] text-[11px]">{cMat}:</span>
                                  <span className="font-bold text-[var(--text)]">
                                    {u.unit === 'kg' ? `${u.weightKg.toFixed(1)} kg` : `${u.pieces} pcs`}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Quick Actions */}
                        <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                          <div className="text-[10px] text-[var(--text-dim)] font-mono">
                            Batch: {txn.batchId || getBatchInfo(txn).effectiveBatchId} · Tracking: {txn.trackingNumber || getBatchInfo(txn).effectiveTrackingNumber}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {(() => {
                              const thermalSummary = printSummaryMap[txn.id];
                              return (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    printThermalReceiptDocument({
                                      transaction: txn,
                                      customerPayments,
                                      companyName
                                    });
                                  }}
                                  className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[10px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                                    thermalSummary
                                      ? 'bg-emerald-500/15 hover:bg-emerald-400 hover:text-black border-emerald-500/50 text-emerald-300'
                                      : 'bg-sky-500/15 hover:bg-sky-400 hover:text-black border-sky-400/50 text-sky-300'
                                  }`}
                                  title={
                                    thermalSummary
                                      ? `Thermal receipt generated ${thermalSummary.count}x (Last: ${thermalSummary.lastEntry.dateStr} ${thermalSummary.lastEntry.timeStr}) — Click to reprint`
                                      : 'Print Thermal Receipt'
                                  }
                                  aria-label={
                                    thermalSummary
                                      ? `Thermal receipt printed ${thermalSummary.count} times`
                                      : 'Print Thermal Receipt'
                                  }
                                >
                                  {thermalSummary ? <CheckCircle2 size={11} /> : <Printer size={11} />}
                                  <span>
                                    {thermalSummary
                                      ? `Printed ${thermalSummary.count}x · ${thermalSummary.lastEntry.timeStr}`
                                      : 'Print Thermal Receipt'}
                                  </span>
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={() => setBatchLabelTxn(txn)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/15 hover:bg-[var(--yellow)] hover:text-black border border-amber-500/45 text-[10px] font-bold text-amber-300 transition cursor-pointer whitespace-nowrap shrink-0"
                              title="Print Batch Label with QR code linked to Batch ID & Tracking Number"
                            >
                              <QrCode size={11} />
                              <span>Print Batch Label</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleShareWhatsAppOrder(txn, 'order')}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[10px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                                whatsappSentId === txn.id
                                  ? 'bg-emerald-500 border-emerald-400 text-black'
                                  : 'bg-emerald-500/15 hover:bg-emerald-500 hover:text-black border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                              }`}
                              title="Share formatted order summary on WhatsApp"
                            >
                              {whatsappSentId === txn.id ? <Check size={11} strokeWidth={2.5} /> : <MessageCircle size={11} />}
                              <span>{whatsappSentId === txn.id ? 'Sent' : 'WhatsApp'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleShareSmsOrder(txn, 'order')}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[10px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                                smsSentId === txn.id
                                  ? 'bg-sky-500 border-sky-400 text-black'
                                  : 'bg-sky-500/15 hover:bg-sky-500 hover:text-black border-sky-500/40 text-sky-700 dark:text-sky-300'
                              }`}
                              title="Send short order & remaining balance summary via cellular SMS"
                            >
                              {smsSentId === txn.id ? <Check size={11} strokeWidth={2.5} /> : <MessageSquare size={11} />}
                              <span>{smsSentId === txn.id ? 'Opened' : 'SMS'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedPdfTxn(txn)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer whitespace-nowrap shrink-0"
                              title="View Thermal / Invoice"
                            >
                              <FileText size={11} />
                              <span>Invoice</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setInspectOrderTxn(txn)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/15 hover:bg-amber-500 hover:text-black border border-amber-500/40 text-[10px] font-bold text-amber-300 transition cursor-pointer whitespace-nowrap shrink-0"
                              title="Inspect Full Order Details"
                            >
                              <Eye size={11} />
                              <span>Details</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Milestone Step Indicator when Batch ends */}
                      {isLastMilestone && (
                        <div className="pt-3 flex items-center gap-2 text-xs text-emerald-400 font-mono">
                          <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                          <span className="font-bold">Lot Milestone Complete: All {currentBatch.totalRods} Down Rods Accounted from Raw Stock</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-8 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-center space-y-2">
            <Boxes size={32} className="mx-auto text-[var(--text-dim)] opacity-50" />
            <div className="text-base font-bold text-[var(--text)]">No Production Batches Available</div>
            <p className="text-xs text-[var(--text-dim)]">
              Orders with production batch identifiers will automatically appear here.
            </p>
          </div>
        )}
      </div>
    )}

      {/* COMPREHENSIVE ORDER DETAILS MODAL (Check all details) */}
      {inspectOrderTxn && (
        <OrderDetailsModal
          transaction={inspectOrderTxn}
          customerPayments={customerPayments}
          factories={factories}
          language={language}
          companyName={companyName}
          onClose={() => setInspectOrderTxn(null)}
          onOpenPayModal={txn => {
            setInspectOrderTxn(null);
            handleOpenPayModal(txn);
          }}
          onOpenGatePassUpload={txn => {
            setInspectOrderTxn(null);
            setUploadGatePassTxn(txn);
          }}
          onOpenGatePassView={txn => {
            setViewGatePassTxn(txn);
          }}
          onOpenInvoicePdf={txn => {
            setInspectOrderTxn(null);
            setSelectedPdfTxn(txn);
          }}
          onConfirmOrder={id => {
            onConfirmOrder(id);
            setInspectOrderTxn(prev => (prev?.id === id ? { ...prev, confirmed: true } : prev));
          }}
          onNilOrder={id => {
            onNilOrder(id);
            setInspectOrderTxn(prev => (prev?.id === id ? { ...prev, paid: true } : prev));
          }}
        />
      )}

      {/* Record Payment Modal with Balance Summary & Quick Presets */}
      {paymentModalTxn && (() => {
        const payInfo = getPaidInfo(paymentModalTxn);
        const halfDue = Math.max(1, Math.round(payInfo.due / 2));
        const quarterDue = Math.max(1, Math.round(payInfo.due / 4));
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono overflow-y-auto">
            <div className="w-full max-w-md max-w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                    {t('record_payment')} #{paymentModalTxn.id}
                  </h3>
                  <p className="text-xs text-[var(--text-dim)] mt-0.5">
                    {paymentModalTxn.factory || 'Walk-in'} · {paymentModalTxn.itemsSummary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPaymentModalTxn(null)}
                  className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)] cursor-pointer"
                  aria-label="Close payment modal"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Balance Summary Strip */}
              <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                <div className="p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <div className="text-[10px] uppercase text-[var(--text-dim)]">Order Total</div>
                  <div className="font-bold text-[var(--text)] mt-0.5">{fmt(paymentModalTxn.total)}</div>
                </div>
                <div className="p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <div className="text-[10px] uppercase text-[var(--text-dim)]">Paid</div>
                  <div className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{fmt(payInfo.amountPaid)}</div>
                </div>
                <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/30">
                  <div className="text-[10px] uppercase text-red-700 dark:text-red-400">Balance Due</div>
                  <div className="font-bold text-red-700 dark:text-red-400 mt-0.5">{fmt(payInfo.due)}</div>
                </div>
              </div>

              <form onSubmit={handleSavePayment} className="space-y-3 text-xs">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[var(--text-dim)] uppercase font-bold">{t('amount_pkr')}</label>
                    <div className="flex items-center gap-1 tabular-nums">
                      <button
                        type="button"
                        onClick={() => setPayAmount(String(payInfo.due))}
                        className="px-2 py-0.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[10px] font-bold text-[var(--yellow)] cursor-pointer"
                      >
                        Full ({fmt(payInfo.due)})
                      </button>
                      {payInfo.due >= 2 && (
                        <button
                          type="button"
                          onClick={() => setPayAmount(String(halfDue))}
                          className="px-2 py-0.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[10px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                        >
                          50%
                        </button>
                      )}
                      {payInfo.due >= 4 && (
                        <button
                          type="button"
                          onClick={() => setPayAmount(String(quarterDue))}
                          className="px-2 py-0.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[10px] font-bold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                        >
                          25%
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={payInfo.due}
                    value={payAmount}
                    onChange={e => setPayAmount(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-[var(--text-dim)] uppercase font-bold mb-1">{t('payment_method')}</label>
                  <select
                    value={payMethod}
                    onChange={e => setPayMethod(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Online">Online / Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[var(--text-dim)] uppercase font-bold mb-1">Payment Reference / Note</label>
                  <input
                    type="text"
                    value={payDetail}
                    onChange={e => setPayDetail(e.target.value)}
                    placeholder="e.g. Received at shop / Online slip #3819"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPaymentModalTxn(null)}
                    className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs font-bold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase shadow cursor-pointer hover:brightness-110"
                  >
                    {t('record_payment')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Non-Blocking Delete Order Confirmation Modal */}
      {deleteConfirmTxn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto bg-[var(--panel)] border border-red-500/40 rounded-xl p-5 shadow-2xl space-y-3.5">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-red-500/15 border border-red-500/30 text-red-600 dark:text-red-400 shrink-0">
                <Trash2 size={18} />
              </div>
              <div className="min-w-0">
                <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  Delete Order #{deleteConfirmTxn.id}?
                </h3>
                <p className="text-xs text-[var(--text-dim)] mt-1">
                  This order ({deleteConfirmTxn.factory || 'Walk-in'} · {fmt(deleteConfirmTxn.total)}) and its associated payment entries will be moved to the Recycle Bin.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteConfirmTxn(null)}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--steel-line)] text-xs font-bold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = deleteConfirmTxn.id;
                  setDeleteConfirmTxn(null);
                  setSelectedTxnIds(prev => {
                    if (!prev.has(targetId)) return prev;
                    const next = new Set(prev);
                    next.delete(targetId);
                    return next;
                  });
                  onDeleteTransaction(targetId);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-500 cursor-pointer"
              >
                Move to Recycle Bin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction PDF & Formatted Invoice Modal */}
      {selectedPdfTxn && (
        <TransactionPdfModal
          transaction={selectedPdfTxn}
          customerPayments={customerPayments}
          factories={factories}
          companyName={companyName}
          language={language}
          onClose={() => setSelectedPdfTxn(null)}
          onRecordPayment={txn => {
            handleOpenPayModal(txn);
          }}
        />
      )}

      {/* Strict Gate Pass Upload Modal */}
      {uploadGatePassTxn && (
        <GatePassUploadModal
          transaction={uploadGatePassTxn}
          language={language}
          companyName={companyName}
          nextGateSequence={getNextGateSequence(transactions, rawSuppliers)}
          onClose={() => setUploadGatePassTxn(null)}
          onConfirmUpload={(id, gp) => {
            onAttachGatePass(id, gp);
            setUploadGatePassTxn(null);
          }}
        />
      )}

      {/* Gate Pass Document Viewer Modal */}
      {viewGatePassTxn && (
        <GatePassViewerModal
          transaction={viewGatePassTxn}
          onClose={() => setViewGatePassTxn(null)}
        />
      )}

      {/* Unified Gate Receipts Registry Modal */}
      {isUnifiedReceiptsOpen && (
        <UnifiedGateReceiptsModal
          transactions={transactions}
          rawSuppliers={rawSuppliers}
          language={language}
          companyName={companyName}
          onClose={() => setIsUnifiedReceiptsOpen(false)}
          onOpenGatePassUploadForTxn={txn => {
            setIsUnifiedReceiptsOpen(false);
            setUploadGatePassTxn(txn);
          }}
        />
      )}

      {/* Thermal Receipt Print Log Modal */}
      <ThermalPrintLogModal
        isOpen={isPrintLogOpen}
        onClose={() => setIsPrintLogOpen(false)}
        transactions={transactions}
        customerPayments={customerPayments}
        companyName={companyName}
      />

      {/* Sticky Floating Batch Print Dock (Visible while scrolling with selected transactions) */}
      {selectedTransactions.length > 0 && !isBatchPrintModalOpen && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[90] w-[94vw] max-w-2xl bg-[var(--panel)] border-2 border-[var(--yellow)] rounded-2xl px-4 py-2.5 shadow-2xl flex flex-wrap items-center justify-between gap-3 font-mono">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 text-[var(--yellow)] flex items-center justify-center shrink-0">
              <Printer size={16} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text)] tabular-nums truncate">
                {selectedTransactions.length} {selectedTransactions.length === 1 ? 'Transaction' : 'Transactions'} Queued · {fmt(selectedTotalValue)}
              </div>
              <div className="text-[11px] text-[var(--text-dim)] truncate">
                Ready for 80mm / 58mm thermal receipt batch print
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportSelectedCSV}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-bold text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer whitespace-nowrap"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => setSelectedTxnIds(new Set())}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-bold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setIsBatchPrintModalOpen(true)}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs hover:brightness-110 transition cursor-pointer whitespace-nowrap tabular-nums"
            >
              <Printer size={13} />
              <span>Batch Print ({selectedTransactions.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Automated Batch Thermal Print Queue Modal */}
      <BatchPrintQueueModal
        isOpen={isBatchPrintModalOpen}
        onClose={() => setIsBatchPrintModalOpen(false)}
        selectedTransactions={selectedTransactions}
        customerPayments={customerPayments}
        companyName={companyName}
        onClearSelection={() => setSelectedTxnIds(new Set())}
        onRemoveFromSelection={txnId => toggleSelectTxn(txnId)}
      />

      {/* QR Batch Label Preview & Print Modal */}
      <BatchLabelModal
        transaction={batchLabelTxn}
        companyName={companyName}
        onClose={() => setBatchLabelTxn(null)}
      />
    </div>
  );
};
