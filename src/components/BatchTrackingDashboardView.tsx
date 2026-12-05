import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Boxes,
  Brush,
  CheckCircle2,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Gauge,
  GitBranch,
  Layers,
  Package,
  Printer,
  Recycle,
  RotateCcw,
  Search,
  TrendingDown,
  TrendingUp,
  Undo2,
  Users
} from 'lucide-react';
import { AppLanguage, AppState, AppView, Transaction } from '../types';
import { computeBatchProfitabilityDataset, resolveEffectiveBatchId } from '../utils/batchProfitability';
import { extractBatchIdsFromText, extractOrderIdsFromText } from '../utils/batchTrackingGenerator';
import { extractAllCheques } from '../utils/chequeManager';
import { openExportModal } from '../utils/exportSettingsHelper';
import { exportBatchConsolidatedTransactionsPDF, parseTransactionItems } from '../utils/transactionPdf';
import { downloadCSV, fmt, fmtUnitCost, parseDMY } from '../utils/helpers';
import { TRANSLATIONS } from '../utils/i18n';

interface BatchTrackingDashboardViewProps {
  state: AppState;
  language: AppLanguage;
  onNavigate: (view: AppView) => void;
  onOpenCustomerLedger?: (factoryName: string) => void;
  initialSelectedBatchId?: string | null;
}

type SourceFilter =
  | 'all'
  | 'transactions'
  | 'labour'
  | 'paint'
  | 'raw_material'
  | 'customer'
  | 'cheques_qc';

type StatusFilter = 'all' | 'pending' | 'settled' | 'gate_verified' | 'alert';

type LedgerSourceType =
  | 'labour'
  | 'paint'
  | 'raw_material'
  | 'customer'
  | 'cheque'
  | 'return'
  | 'scrap'
  | 'custom_job';

interface UnifiedBatchLedgerEntry {
  id: string;
  batchId: string;
  linkedBatchIds: string[];
  date: string;
  dateMs: number;
  source: LedgerSourceType;
  sourceLabel: string;
  targetView: AppView;
  party: string;
  summary: string;
  metricsLabel: string;
  debit: number;
  credit: number;
  statusTag: string;
  isSettled: boolean;
  isAlert: boolean;
  isGateVerified: boolean;
  customerLedgerName?: string;
}

interface BatchRunSummary {
  batchId: string;
  isExplicit: boolean;
  latestDate: string;
  latestDateMs: number;
  transactionCount: number;
  paidOrderCount: number;
  unpaidOrderCount: number;
  gateVerifiedCount: number;
  bookedRevenue: number;
  bookedUnits: number;
  labourOutputUnits: number;
  labourCost: number;
  labourPaid: number;
  paintDispatched: number;
  paintReceived: number;
  paintRejected: number;
  paintCost: number;
  rawMaterialCost: number;
  rawWeightKg: number;
  customerDebit: number;
  customerCredit: number;
  chequeCount: number;
  dueSoonChequeCount: number;
  overdueChequeCount: number;
  chequeTotal: number;
  returnCount: number;
  returnUnits: number;
  returnCost: number;
  scrapRecovered: number;
  theoreticalFinishedKg: number;
  effectiveMaterialCost: number;
  materialCostIsEstimated: boolean;
  effectiveLabourCost: number;
  labourCostIsEstimated: boolean;
  totalBatchCost: number;
  totalQuantityProduced: number;
  goodUnitsProduced: number;
  materialUtilizationPercent: number;
  utilizationBasis: 'weight' | 'yield';
  totalTransactionValue: number;
  collectedTransactionValue: number;
  realizedRawMaterialCost: number;
  rawCostSource: 'ledger' | 'recipe';
  realizedProductionOverhead: number;
  overheadSource: 'ledger' | 'standard' | 'hybrid';
  realizedProfit: number;
  realizedMarginPercent: number;
  estimatedNetProfit: number;
  estimatedMarginPercent: number;
  totalLedgerEntries: number;
  parties: string[];
  batchNote?: string;
}

function estimateRodPipeWeightKg(name: string, size?: string): number {
  const lower = `${name} ${size || ''}`.toLowerCase();
  if (lower.includes('6"') || lower.includes('6 inch')) return 0.45;
  if (lower.includes('12"') || lower.includes('12 inch') || lower.includes('12-heavy')) return 0.6;
  if (lower.includes('18"') || lower.includes('18 inch') || lower.includes('18-deluxe')) return 0.8;
  if (lower.includes('24"') || lower.includes('24 inch') || lower.includes('24-standard')) return 1.1;
  if (lower.includes('30"') || lower.includes('30 inch')) return 1.4;
  if (lower.includes('36"') || lower.includes('36 inch') || lower.includes('36-industrial')) return 1.75;
  if (lower.includes('48"') || lower.includes('48 inch')) return 2.35;
  if (lower.includes('pedestal')) return 1.25;
  return 0.85;
}

function parseDateMs(dateStr?: string): number {
  if (!dateStr) return 0;
  const parsed = parseDMY(dateStr);
  if (parsed && !isNaN(parsed.getTime())) return parsed.getTime();
  const fallback = new Date(dateStr);
  return isNaN(fallback.getTime()) ? 0 : fallback.getTime();
}

function normalizeBatchKey(raw?: string | null): string {
  return (raw || '').trim().toUpperCase();
}

function getSourceMeta(source: LedgerSourceType): { label: string; colorClass: string } {
  switch (source) {
    case 'labour':
      return { label: 'Labour Ledger', colorClass: 'text-sky-400' };
    case 'paint':
      return { label: 'Paint Ledger', colorClass: 'text-orange-400' };
    case 'raw_material':
      return { label: 'Raw Material', colorClass: 'text-emerald-400' };
    case 'customer':
      return { label: 'Customer Khata', colorClass: 'text-purple-400' };
    case 'cheque':
      return { label: 'Cheques', colorClass: 'text-[var(--yellow)]' };
    case 'return':
      return { label: 'Product Returns', colorClass: 'text-rose-400' };
    case 'scrap':
      return { label: 'Scrap Ledger', colorClass: 'text-teal-400' };
    case 'custom_job':
      return { label: 'Job-Work Ledger', colorClass: 'text-indigo-400' };
  }
}

function getSourceIcon(source: LedgerSourceType) {
  switch (source) {
    case 'labour':
      return <Users size={13} className="text-sky-400 shrink-0" />;
    case 'paint':
      return <Brush size={13} className="text-orange-400 shrink-0" />;
    case 'raw_material':
      return <Layers size={13} className="text-emerald-400 shrink-0" />;
    case 'customer':
      return <FileSpreadsheet size={13} className="text-purple-400 shrink-0" />;
    case 'cheque':
      return <CreditCard size={13} className="text-[var(--yellow)] shrink-0" />;
    case 'return':
      return <Undo2 size={13} className="text-rose-400 shrink-0" />;
    case 'scrap':
      return <Recycle size={13} className="text-teal-400 shrink-0" />;
    case 'custom_job':
      return <Package size={13} className="text-indigo-400 shrink-0" />;
  }
}

export const BatchTrackingDashboardView: React.FC<BatchTrackingDashboardViewProps> = ({
  state,
  language,
  onNavigate,
  onOpenCustomerLedger,
  initialSelectedBatchId
}) => {
  const [selectedBatchId, setSelectedBatchId] = useState<string>(
    initialSelectedBatchId ? normalizeBatchKey(initialSelectedBatchId) : 'all'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [profitFilter, setProfitFilter] = useState<'all' | 'profitable' | 'loss'>('all');
  const [profitSortBy, setProfitSortBy] = useState<'profit_desc' | 'profit_asc' | 'value_desc' | 'latest'>('profit_desc');
  const [printNotice, setPrintNotice] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);

  useEffect(() => {
    if (initialSelectedBatchId) {
      setSelectedBatchId(normalizeBatchKey(initialSelectedBatchId));
    }
  }, [initialSelectedBatchId]);

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const workersList = useMemo(
    () => (state.workers && state.workers.length > 0 ? state.workers : state.labourWorkers || []),
    [state.workers, state.labourWorkers]
  );

  const returnsList = useMemo(
    () => (state.productReturns && state.productReturns.length > 0 ? state.productReturns : state.returns || []),
    [state.productReturns, state.returns]
  );

  const profitabilityDataset = useMemo(
    () =>
      computeBatchProfitabilityDataset({
        transactions: state.transactions || [],
        products: state.products || [],
        rawSuppliers: state.rawSuppliers || [],
        rawStock: state.rawStock || [],
        expenses: state.expenses || [],
        productionProjects: state.productionProjects || []
      }),
    [
      state.transactions,
      state.products,
      state.rawSuppliers,
      state.rawStock,
      state.expenses,
      state.productionProjects
    ]
  );

  const {
    batchRuns,
    allLedgerEntries,
    txnBatchMap,
    txnLineBatchesMap
  } = useMemo(() => {
    const transactions = state.transactions || [];
    const txnBatchLookup = new Map<string, string>();
    const txnLineLookup = new Map<string, string[]>();
    const lineToParentBatch = new Map<string, string>();
    const explicitBatchSet = new Set<string>();

    transactions.forEach(txn => {
      const effective = normalizeBatchKey(resolveEffectiveBatchId(txn));
      if (txn.batchId?.trim()) explicitBatchSet.add(effective);
      txnBatchLookup.set(String(txn.id).trim(), effective);

      const lineTokens = (txn.itemBatches || '')
        .split(',')
        .map(s => normalizeBatchKey(s))
        .filter(Boolean);
      txnLineLookup.set(String(txn.id).trim(), lineTokens);
      lineTokens.forEach(tok => {
        if (!lineToParentBatch.has(tok)) lineToParentBatch.set(tok, effective);
      });
    });

    const resolveSingleOrExtractedBatches = (
      explicitBatch?: string,
      texts: (string | undefined)[] = [],
      linkedOrderIds: string[] = []
    ): string[] => {
      const out = new Set<string>();
      const exp = normalizeBatchKey(explicitBatch);
      if (exp) {
        explicitBatchSet.add(exp);
        out.add(exp);
      }
      linkedOrderIds.forEach(oid => {
        const mapped = txnBatchLookup.get(String(oid).trim());
        if (mapped) out.add(mapped);
      });
      texts.forEach(txt => {
        extractBatchIdsFromText(txt).forEach(token => {
          const norm = normalizeBatchKey(token);
          if (norm) {
            explicitBatchSet.add(norm);
            out.add(lineToParentBatch.get(norm) || norm);
          }
        });
        extractOrderIdsFromText(txt).forEach(oid => {
          const mapped = txnBatchLookup.get(String(oid).trim());
          if (mapped) out.add(mapped);
        });
      });
      return Array.from(out);
    };

    const entries: UnifiedBatchLedgerEntry[] = [];

    // 1. Labour Ledger entries
    workersList.forEach(worker => {
      (worker.entries || []).forEach(entry => {
        const batches = resolveSingleOrExtractedBatches(entry.batchId, [entry.note, entry.detail, entry.itemName]);
        if (batches.length === 0) return;
        const primaryBatch = batches[0];
        const qtyVal = Number(entry.outputUnits) || Number(entry.units) || Number(entry.qty) || 0;
        const kindLabel =
          entry.kind === 'attendance'
            ? entry.workType || entry.itemName || 'Production Output'
            : entry.kind === 'payment'
            ? 'Wage Payment'
            : entry.kind.toUpperCase();
        const metricsParts: string[] = [];
        if (qtyVal > 0) metricsParts.push(`${qtyVal.toLocaleString()} pcs`);
        if (entry.rate) metricsParts.push(`@ ${fmt(entry.rate)}`);
        if (entry.method) metricsParts.push(entry.method);

        entries.push({
          id: `lab-${worker.name}-${entry.id}`,
          batchId: primaryBatch,
          linkedBatchIds: batches,
          date: entry.date,
          dateMs: parseDateMs(entry.date),
          source: 'labour',
          sourceLabel: 'Labour Ledger',
          targetView: 'labour_ledger',
          party: worker.name,
          summary: `${kindLabel}${entry.note ? ` · ${entry.note}` : ''}`,
          metricsLabel: metricsParts.join(' · ') || '—',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0,
          statusTag: entry.kind === 'attendance' ? (entry.status || 'present') : entry.kind,
          isSettled: (Number(entry.debit) || 0) > 0 && (Number(entry.credit) || 0) === 0,
          isAlert: entry.kind === 'damage',
          isGateVerified: false
        });
      });
    });

    // 2. Paint Ledger entries
    (state.painters || []).forEach(painter => {
      (painter.entries || []).forEach(entry => {
        const batches = resolveSingleOrExtractedBatches(entry.batchId, [entry.desc, entry.detail, entry.rejectionReason]);
        if (batches.length === 0) return;
        const primaryBatch = batches[0];
        const disp = Number(entry.dispatchedQty) || 0;
        const rec = Number(entry.receivedQty) || 0;
        const rej = Number(entry.rejectedQty) || 0;
        const metricsParts: string[] = [];
        if (disp > 0) metricsParts.push(`Sent ${disp} pcs`);
        if (rec > 0) metricsParts.push(`Rcvd ${rec} pcs`);
        if (rej > 0) metricsParts.push(`Rej ${rej} pcs`);
        if (!disp && !rec && entry.itemCount) metricsParts.push(`${entry.itemCount} pcs`);
        if (entry.color) metricsParts.push(entry.color);

        const typeTag =
          entry.entryType === 'dispatch_outward'
            ? 'Outward WIP'
            : entry.entryType === 'receive_inward'
            ? 'Received QC'
            : Number(entry.debit) > 0
            ? 'Payment'
            : 'Paint Work';

        entries.push({
          id: `paint-${painter.name}-${entry.id}`,
          batchId: primaryBatch,
          linkedBatchIds: batches,
          date: entry.date,
          dateMs: parseDateMs(entry.date),
          source: 'paint',
          sourceLabel: 'Paint Ledger',
          targetView: 'paint_ledger',
          party: painter.name,
          summary: `${entry.desc || typeTag}${entry.rejectionReason ? ` · Defect: ${entry.rejectionReason}` : ''}`,
          metricsLabel: metricsParts.join(' · ') || '—',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0,
          statusTag: typeTag,
          isSettled: Number(entry.debit) > 0,
          isAlert: rej > 0,
          isGateVerified: false
        });
      });
    });

    // 3. Raw Material Supplier entries
    (state.rawSuppliers || []).forEach(supplier => {
      (supplier.entries || []).forEach(entry => {
        const batches = resolveSingleOrExtractedBatches(entry.batchId, [entry.desc, entry.detail, entry.stockName]);
        if (batches.length === 0) return;
        const primaryBatch = batches[0];
        const metricsParts: string[] = [];
        if (entry.stockName) metricsParts.push(entry.stockName);
        if (entry.weightIn && entry.weightIn > 0) {
          metricsParts.push(`${entry.weightIn} ${entry.weightUnit || 'kg'}`);
        }
        if (entry.itemsIn && entry.itemsIn > 0) {
          metricsParts.push(`${entry.itemsIn} ${entry.itemUnit || 'pcs'}`);
        }
        if (entry.rate && entry.rate > 0) metricsParts.push(`@ ${fmt(entry.rate)}`);

        const hasGatePass = Boolean(entry.gatePass || entry.gatePassNo || entry.gateSequenceNo);

        entries.push({
          id: `raw-${supplier.name}-${entry.id}`,
          batchId: primaryBatch,
          linkedBatchIds: batches,
          date: entry.date,
          dateMs: parseDateMs(entry.date),
          source: 'raw_material',
          sourceLabel: 'Raw Material',
          targetView: 'raw_material',
          party: supplier.name,
          summary: `${entry.desc || entry.stockName || 'Material Supply'}${entry.gateSequenceNo ? ` · GP #${entry.gateSequenceNo}` : ''}`,
          metricsLabel: metricsParts.join(' · ') || entry.method || '—',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0,
          statusTag: entry.isReturn ? 'Returned' : Number(entry.debit) > 0 ? 'Paid' : 'Received',
          isSettled: Number(entry.debit) > 0,
          isAlert: Boolean(entry.isReturn || entry.chequeStatus === 'bounced'),
          isGateVerified: hasGatePass
        });
      });
    });

    // 4. Customer Khata Ledger entries
    (state.customerLedgers || []).forEach(cl => {
      (cl.entries || []).forEach(entry => {
        const linkedOrders = entry.txnId ? [entry.txnId] : [];
        const batches = resolveSingleOrExtractedBatches(
          entry.batchId,
          [entry.desc, entry.detail],
          linkedOrders
        );
        if (batches.length === 0) return;
        const primaryBatch = batches[0];

        entries.push({
          id: `cust-${cl.name}-${entry.id}`,
          batchId: primaryBatch,
          linkedBatchIds: batches,
          date: entry.date,
          dateMs: parseDateMs(entry.date),
          source: 'customer',
          sourceLabel: 'Customer Khata',
          targetView: 'factories',
          party: cl.name,
          summary: `${entry.desc}${entry.chequeNo ? ` · Chq #${entry.chequeNo}` : ''}`,
          metricsLabel: [entry.method, entry.bankName, entry.chequeStatus].filter(Boolean).join(' · ') || 'Ledger Entry',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0,
          statusTag: Number(entry.credit) > 0 ? 'Payment Rcvd' : 'Invoiced',
          isSettled: Number(entry.credit) > 0 && !entry.isReversal,
          isAlert: Boolean(entry.isReversal || entry.chequeStatus === 'bounced' || entry.chequeStatus === 'overdue'),
          isGateVerified: false,
          customerLedgerName: cl.name
        });
      });
    });

    // 5. Cheques Registry records
    const allCheques = extractAllCheques(state);
    allCheques.forEach(chq => {
      const candidateBatches = new Set<string>();
      (chq.batchIds || []).forEach(b => {
        const norm = normalizeBatchKey(lineToParentBatch.get(normalizeBatchKey(b)) || b);
        if (norm) candidateBatches.add(norm);
      });
      if (chq.batchId) {
        const norm = normalizeBatchKey(lineToParentBatch.get(normalizeBatchKey(chq.batchId)) || chq.batchId);
        if (norm) candidateBatches.add(norm);
      }
      (chq.linkedOrderIds || []).forEach(oid => {
        const mapped = txnBatchLookup.get(String(oid).trim());
        if (mapped) candidateBatches.add(mapped);
      });
      if (candidateBatches.size === 0) return;
      const batches = Array.from(candidateBatches);
      const isDueAlert = Boolean(chq.isBatchDueSoon || chq.batchDueAlert?.isWithinWarningWindow || chq.isOverdue);

      entries.push({
        id: `chq-${chq.id}`,
        batchId: batches[0],
        linkedBatchIds: batches,
        date: chq.chequeDate || chq.issueDate,
        dateMs: parseDateMs(chq.chequeDate || chq.issueDate),
        source: 'cheque',
        sourceLabel: 'Cheques Registry',
        targetView: 'cheques',
        party: chq.payerParty === 'Falcon Rod Maker' ? chq.payeeParty : chq.payerParty,
        summary: `Cheque #${chq.chequeNo} · ${chq.bankName || 'Bank'} (${chq.chequeType.replace(/_/g, ' ')})`,
        metricsLabel: chq.batchDueAlert?.label || `Due ${chq.chequeDate}`,
        debit: chq.chequeType === 'customer_received' ? 0 : chq.amount,
        credit: chq.chequeType === 'customer_received' ? chq.amount : 0,
        statusTag: chq.status.toUpperCase(),
        isSettled: chq.status === 'cleared',
        isAlert: isDueAlert || chq.status === 'bounced' || chq.status === 'overdue',
        isGateVerified: false
      });
    });

    // 6. Product Returns & QC
    const returnToBatchMap = new Map<string, string>();
    returnsList.forEach(ret => {
      const linkedOrders = ret.originalOrderId ? [ret.originalOrderId] : [];
      const batches = resolveSingleOrExtractedBatches(
        undefined,
        [ret.reason, ret.resolutionNotes],
        linkedOrders
      );
      if (batches.length === 0) return;
      returnToBatchMap.set(ret.id, batches[0]);
      const retQty = Number(ret.qty) || Number(ret.quantity) || 0;
      const estCost = Number(ret.estimatedProcessingCost) || Number(ret.reworkCost) || 0;

      entries.push({
        id: `ret-${ret.id}`,
        batchId: batches[0],
        linkedBatchIds: batches,
        date: ret.date,
        dateMs: parseDateMs(ret.date),
        source: 'return',
        sourceLabel: 'Product Returns',
        targetView: 'returns',
        party: ret.factory,
        summary: `${ret.productName || ret.product || 'Fan Rod'} · ${ret.reason}`,
        metricsLabel: `${retQty} pcs · ${ret.resolution ? ret.resolution : ret.status}`,
        debit: estCost,
        credit: 0,
        statusTag: ret.status === 'resolved' ? (ret.resolution || 'resolved') : 'pending QC',
        isSettled: ret.status === 'resolved',
        isAlert: ret.status === 'pending' || ret.resolution === 'scrapped',
        isGateVerified: false
      });
    });

    // 7. Scrap Ledger recovery entries
    (state.scrapBuyers || []).forEach(buyer => {
      (buyer.entries || []).forEach(entry => {
        const linkedReturnBatch = entry.returnId ? returnToBatchMap.get(entry.returnId) : undefined;
        const batches = resolveSingleOrExtractedBatches(
          linkedReturnBatch,
          [entry.desc, entry.detail]
        );
        if (batches.length === 0) return;

        entries.push({
          id: `scrap-${buyer.name}-${entry.id}`,
          batchId: batches[0],
          linkedBatchIds: batches,
          date: entry.date,
          dateMs: parseDateMs(entry.date),
          source: 'scrap',
          sourceLabel: 'Scrap Ledger',
          targetView: 'scrapledger',
          party: buyer.name,
          summary: entry.desc || entry.itemName || 'Scrap Disposal',
          metricsLabel: `${entry.weight ? `${entry.weight} kg` : '—'}${entry.rate ? ` @ ${fmt(entry.rate)}` : ''}`,
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0,
          statusTag: Number(entry.credit) > 0 ? 'Recovered' : 'Dispatched',
          isSettled: Number(entry.credit) > 0,
          isAlert: false,
          isGateVerified: false
        });
      });
    });

    // 8. Custom Job-Work Ledgers
    (state.customLedgersList || []).forEach(cl => {
      (cl.entries || []).forEach(entry => {
        const batches = resolveSingleOrExtractedBatches(
          undefined,
          [entry.desc, entry.detail, entry.material],
          entry.jobWorkTxnIds || []
        );
        if (batches.length === 0) return;
        entries.push({
          id: `custom-${cl.id}-${entry.id}`,
          batchId: batches[0],
          linkedBatchIds: batches,
          date: entry.date,
          dateMs: parseDateMs(entry.date),
          source: 'custom_job',
          sourceLabel: 'Job-Work Ledger',
          targetView: 'factories',
          party: cl.name,
          summary: entry.desc || entry.material || 'Job-Work Entry',
          metricsLabel: [
            entry.qty ? `${entry.qty} pcs` : '',
            entry.weight ? `${entry.weight} kg` : ''
          ].filter(Boolean).join(' · ') || '—',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0,
          statusTag: entry.itemWeightStatus || 'Job-Work',
          isSettled: Number(entry.credit) > 0,
          isAlert: false,
          isGateVerified: false
        });
      });
    });

    // Build unified BatchRunSummary per normalized batchId
    const batchMap = new Map<string, BatchRunSummary>();
    const partyTracker = new Map<string, Set<string>>();

    const ensureBatch = (batchId: string): BatchRunSummary => {
      const norm = normalizeBatchKey(batchId);
      let existing = batchMap.get(norm);
      if (!existing) {
        const persistedNote =
          state.batchNotes?.[norm]?.note ||
          state.batchNotes?.[batchId]?.note ||
          undefined;
        existing = {
          batchId: norm,
          isExplicit: explicitBatchSet.has(norm),
          latestDate: '',
          latestDateMs: 0,
          transactionCount: 0,
          paidOrderCount: 0,
          unpaidOrderCount: 0,
          gateVerifiedCount: 0,
          bookedRevenue: 0,
          bookedUnits: 0,
          labourOutputUnits: 0,
          labourCost: 0,
          labourPaid: 0,
          paintDispatched: 0,
          paintReceived: 0,
          paintRejected: 0,
          paintCost: 0,
          rawMaterialCost: 0,
          rawWeightKg: 0,
          customerDebit: 0,
          customerCredit: 0,
          chequeCount: 0,
          dueSoonChequeCount: 0,
          overdueChequeCount: 0,
          chequeTotal: 0,
          returnCount: 0,
          returnUnits: 0,
          returnCost: 0,
          scrapRecovered: 0,
          theoreticalFinishedKg: 0,
          effectiveMaterialCost: 0,
          materialCostIsEstimated: false,
          effectiveLabourCost: 0,
          labourCostIsEstimated: false,
          totalBatchCost: 0,
          totalQuantityProduced: 0,
          goodUnitsProduced: 0,
          materialUtilizationPercent: 0,
          utilizationBasis: 'yield',
          totalTransactionValue: 0,
          collectedTransactionValue: 0,
          realizedRawMaterialCost: 0,
          rawCostSource: 'recipe',
          realizedProductionOverhead: 0,
          overheadSource: 'standard',
          realizedProfit: 0,
          realizedMarginPercent: 0,
          estimatedNetProfit: 0,
          estimatedMarginPercent: 0,
          totalLedgerEntries: 0,
          parties: [],
          batchNote: persistedNote
        };
        batchMap.set(norm, existing);
        partyTracker.set(norm, new Set<string>());
      }
      return existing;
    };

    const touchDateAndParty = (batchId: string, dateStr?: string, party?: string) => {
      const run = ensureBatch(batchId);
      const ms = parseDateMs(dateStr);
      if (ms >= run.latestDateMs && dateStr) {
        run.latestDateMs = ms;
        run.latestDate = dateStr;
      }
      if (party && party.trim()) {
        partyTracker.get(run.batchId)?.add(party.trim());
      }
    };

    transactions.forEach(txn => {
      const norm = txnBatchLookup.get(String(txn.id).trim()) || normalizeBatchKey(resolveEffectiveBatchId(txn));
      const run = ensureBatch(norm);
      run.transactionCount += 1;
      if (txn.paid) run.paidOrderCount += 1;
      else run.unpaidOrderCount += 1;
      if (txn.gatePassVerified || txn.gatePass?.verified || txn.gateSequenceNo || txn.gatePass) {
        run.gateVerifiedCount += 1;
      }
      run.bookedRevenue += Number(txn.total) || 0;
      if (txn.paid) {
        run.collectedTransactionValue += Number(txn.total) || 0;
      } else {
        const paidOnTxn = (state.customerPayments || [])
          .filter(p => p.txnId === txn.id)
          .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        run.collectedTransactionValue += Math.min(Number(txn.total) || 0, paidOnTxn);
      }
      run.bookedUnits += Math.max(0, Number(txn.itemCount) || 0);

      // Accumulate theoretical finished pipe/material kg per transaction
      const parsedItems = parseTransactionItems(txn);
      parsedItems.forEach(item => {
        const qty = Math.max(1, Number(item.qty) || 1);
        const matchedProd = (state.products || []).find(
          p =>
            p.name.toLowerCase() === item.name.toLowerCase() ||
            item.name.toLowerCase().includes(p.name.toLowerCase()) ||
            p.name.toLowerCase().includes(item.name.toLowerCase())
        );
        if (matchedProd && matchedProd.recipe && matchedProd.recipe.length > 0) {
          const recipeKg = matchedProd.recipe.reduce((s, r) => s + (Number(r.weightPerUnit) || 0), 0);
          run.theoreticalFinishedKg += (recipeKg > 0 ? recipeKg : estimateRodPipeWeightKg(item.name, item.size || txn.sizes)) * qty;
        } else {
          run.theoreticalFinishedKg += estimateRodPipeWeightKg(item.name, item.size || txn.sizes) * qty;
        }
      });

      if (!run.batchNote && txn.batchNotes?.trim()) {
        run.batchNote = txn.batchNotes.trim();
      }
      touchDateAndParty(norm, txn.date, txn.factory || 'Walk-in');
    });

    entries.forEach(entry => {
      entry.linkedBatchIds.forEach(bId => {
        const run = ensureBatch(bId);
        run.totalLedgerEntries += 1;
        touchDateAndParty(bId, entry.date, entry.party);

        if (entry.source === 'labour') {
          run.labourCost += entry.credit;
          run.labourPaid += entry.debit;
        } else if (entry.source === 'paint') {
          run.paintCost += entry.credit;
        } else if (entry.source === 'raw_material') {
          run.rawMaterialCost += entry.credit;
        } else if (entry.source === 'customer') {
          run.customerDebit += entry.debit;
          run.customerCredit += entry.credit;
        } else if (entry.source === 'cheque') {
          run.chequeCount += 1;
          run.chequeTotal += entry.credit + entry.debit;
          if (entry.isAlert) {
            if (entry.statusTag === 'OVERDUE') run.overdueChequeCount += 1;
            else run.dueSoonChequeCount += 1;
          }
        } else if (entry.source === 'return') {
          run.returnCount += 1;
        } else if (entry.source === 'scrap') {
          run.scrapRecovered += entry.credit + entry.debit;
        }
      });
    });

    // Attach labour output units and paint WIP unit breakdown per batch
    workersList.forEach(w => {
      (w.entries || []).forEach(entry => {
        const batches = resolveSingleOrExtractedBatches(entry.batchId, [entry.note, entry.detail]);
        const qty = Number(entry.outputUnits) || Number(entry.units) || Number(entry.qty) || 0;
        if (entry.kind === 'attendance' && qty > 0) {
          batches.forEach(bId => {
            const run = ensureBatch(bId);
            run.labourOutputUnits += qty;
          });
        }
      });
    });

    (state.painters || []).forEach(p => {
      (p.entries || []).forEach(entry => {
        const batches = resolveSingleOrExtractedBatches(entry.batchId, [entry.desc, entry.detail]);
        batches.forEach(bId => {
          const run = ensureBatch(bId);
          run.paintDispatched += Number(entry.dispatchedQty) || 0;
          run.paintReceived += Number(entry.receivedQty) || 0;
          run.paintRejected += Number(entry.rejectedQty) || 0;
        });
      });
    });

    (state.rawSuppliers || []).forEach(s => {
      (s.entries || []).forEach(entry => {
        const batches = resolveSingleOrExtractedBatches(entry.batchId, [entry.desc, entry.detail]);
        if (entry.weightIn && entry.weightIn > 0) {
          batches.forEach(bId => {
            const run = ensureBatch(bId);
            run.rawWeightKg += entry.weightUnit === 'grams' ? entry.weightIn! / 1000 : entry.weightIn!;
          });
        }
      });
    });

    // Accumulate defective returned units & processing costs per batch
    returnsList.forEach(ret => {
      const linkedOrders = ret.originalOrderId ? [ret.originalOrderId] : [];
      const batches = resolveSingleOrExtractedBatches(undefined, [ret.reason, ret.resolutionNotes], linkedOrders);
      const retQty = Number(ret.qty) || Number(ret.quantity) || 0;
      const retCost = Number(ret.estimatedProcessingCost) || Number(ret.reworkCost) || 0;
      batches.forEach(bId => {
        const run = ensureBatch(bId);
        run.returnUnits += retQty;
        run.returnCost += retCost;
      });
    });

    // Finalize total cost, produced qty, utilization %, realized profit & parties array
    batchMap.forEach((run, key) => {
      run.parties = Array.from(partyTracker.get(key) || []);
      const matchingProfSummaries = Object.values(profitabilityDataset.byBatchId).filter(
        b => normalizeBatchKey(b.batchId) === run.batchId
      );
      const profSummary =
        matchingProfSummaries.length > 0
          ? matchingProfSummaries.reduce(
              (acc, b) => ({
                totalValue: acc.totalValue + b.totalValue,
                rawMaterialCost: acc.rawMaterialCost + b.rawMaterialCost,
                productionOverhead: acc.productionOverhead + b.productionOverhead,
                netProfit: acc.netProfit + b.netProfit
              }),
              { totalValue: 0, rawMaterialCost: 0, productionOverhead: 0, netProfit: 0 }
            )
          : null;

      const producedQty = Math.max(run.bookedUnits, run.labourOutputUnits, run.paintReceived);
      const defectUnits = run.paintRejected + run.returnUnits;
      const goodUnits = Math.max(0, producedQty - defectUnits);

      const hasLedgerRaw = run.rawMaterialCost > 0;
      const hasLedgerLabour = run.labourCost > 0;
      const hasLedgerPaint = run.paintCost > 0;
      const effMaterialCost = hasLedgerRaw
        ? run.rawMaterialCost
        : profSummary?.rawMaterialCost || 0;
      const effLabourCost = hasLedgerLabour
        ? run.labourCost
        : profSummary?.productionOverhead || 0;

      run.effectiveMaterialCost = effMaterialCost;
      run.materialCostIsEstimated = !hasLedgerRaw && effMaterialCost > 0;
      run.effectiveLabourCost = effLabourCost;
      run.labourCostIsEstimated = !hasLedgerLabour && effLabourCost > 0;
      run.totalBatchCost = effMaterialCost + effLabourCost + run.paintCost;
      run.totalQuantityProduced = producedQty;
      run.goodUnitsProduced = goodUnits;

      // Also fallback theoretical kg if batch had labour units without transactions
      if (run.theoreticalFinishedKg <= 0 && producedQty > 0) {
        run.theoreticalFinishedKg = producedQty * 0.85;
      }

      // Material Utilization %:
      // Prefer physical raw weight ratio (finished good kg / issued raw kg) when raw weight is logged;
      // otherwise compute production material yield % = good units / gross attempted units.
      if (run.rawWeightKg > 0 && run.theoreticalFinishedKg > 0) {
        const goodRatio = producedQty > 0 ? goodUnits / producedQty : 1;
        const goodKg = run.theoreticalFinishedKg * goodRatio;
        run.materialUtilizationPercent = Math.max(
          0,
          Math.min(100, (goodKg / run.rawWeightKg) * 100)
        );
        run.utilizationBasis = 'weight';
      } else {
        const grossAttempted = Math.max(producedQty, goodUnits + defectUnits);
        run.materialUtilizationPercent =
          grossAttempted > 0 ? Math.max(0, Math.min(100, (goodUnits / grossAttempted) * 100)) : 0;
        run.utilizationBasis = 'yield';
      }

      // Realized Profit per batch:
      // Total Transaction Value - Raw Material Costs - Production Overhead
      const txValue = profSummary ? profSummary.totalValue : run.bookedRevenue;
      const realizedRaw = hasLedgerRaw ? run.rawMaterialCost : profSummary?.rawMaterialCost || 0;
      const realizedOvh =
        hasLedgerLabour && hasLedgerPaint
          ? run.labourCost + run.paintCost
          : hasLedgerLabour
          ? run.labourCost + run.paintCost
          : hasLedgerPaint
          ? (profSummary?.productionOverhead || 0) + run.paintCost
          : profSummary?.productionOverhead || 0;
      const realizedProfit = txValue - realizedRaw - realizedOvh;
      const realizedMargin = txValue > 0 ? (realizedProfit / txValue) * 100 : 0;

      run.totalTransactionValue = txValue;
      run.realizedRawMaterialCost = realizedRaw;
      run.rawCostSource = hasLedgerRaw ? 'ledger' : 'recipe';
      run.realizedProductionOverhead = realizedOvh;
      run.overheadSource =
        hasLedgerLabour && hasLedgerPaint
          ? 'ledger'
          : hasLedgerLabour || hasLedgerPaint
          ? 'hybrid'
          : 'standard';
      run.realizedProfit = realizedProfit;
      run.realizedMarginPercent = realizedMargin;

      run.estimatedNetProfit = realizedProfit;
      run.estimatedMarginPercent = realizedMargin;
    });

    const sortedRuns = Array.from(batchMap.values()).sort((a, b) => {
      if (a.isExplicit !== b.isExplicit) return a.isExplicit ? -1 : 1;
      const scoreA = a.transactionCount + a.totalLedgerEntries;
      const scoreB = b.transactionCount + b.totalLedgerEntries;
      if (b.latestDateMs !== a.latestDateMs) return b.latestDateMs - a.latestDateMs;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return a.batchId.localeCompare(b.batchId);
    });

    const sortedEntries = entries.sort((a, b) => b.dateMs - a.dateMs);

    return {
      batchRuns: sortedRuns,
      allLedgerEntries: sortedEntries,
      txnBatchMap: txnBatchLookup,
      txnLineBatchesMap: txnLineLookup
    };
  }, [state, workersList, returnsList, profitabilityDataset]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesBatchSelection = (batchId: string, lineBatches: string[] = []): boolean => {
    if (selectedBatchId === 'all') return true;
    if (normalizeBatchKey(batchId) === selectedBatchId) return true;
    return lineBatches.some(lb => normalizeBatchKey(lb) === selectedBatchId);
  };

  // Filtered batch runs table (shown when viewing 'all' or filtering via search)
  const filteredRuns = useMemo(() => {
    return batchRuns.filter(run => {
      if (selectedBatchId !== 'all' && run.batchId !== selectedBatchId) return false;
      if (statusFilter === 'pending' && run.unpaidOrderCount === 0 && run.dueSoonChequeCount === 0) {
        return false;
      }
      if (statusFilter === 'settled' && (run.transactionCount === 0 || run.unpaidOrderCount > 0)) {
        return false;
      }
      if (statusFilter === 'gate_verified' && run.gateVerifiedCount === 0) return false;
      if (
        statusFilter === 'alert' &&
        run.dueSoonChequeCount === 0 &&
        run.overdueChequeCount === 0 &&
        run.paintRejected === 0 &&
        run.returnCount === 0
      ) {
        return false;
      }
      if (normalizedQuery) {
        const hay = `${run.batchId} ${run.parties.join(' ')} ${run.batchNote || ''}`.toLowerCase();
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [batchRuns, selectedBatchId, statusFilter, normalizedQuery]);

  // Filtered transactions matching batchId + filters
  const filteredTransactions = useMemo(() => {
    if (sourceFilter !== 'all' && sourceFilter !== 'transactions') return [];

    return (state.transactions || [])
      .filter(txn => {
        const effectiveBatch =
          txnBatchMap.get(String(txn.id).trim()) || normalizeBatchKey(resolveEffectiveBatchId(txn));
        const lineBatches = txnLineBatchesMap.get(String(txn.id).trim()) || [];
        if (!matchesBatchSelection(effectiveBatch, lineBatches)) return false;

        const isGateVerified = Boolean(
          txn.gatePassVerified || txn.gatePass?.verified || txn.gateSequenceNo || txn.gatePass
        );
        if (statusFilter === 'pending' && txn.paid) return false;
        if (statusFilter === 'settled' && !txn.paid) return false;
        if (statusFilter === 'gate_verified' && !isGateVerified) return false;
        if (statusFilter === 'alert' && (txn.paid || isGateVerified)) return false;

        if (normalizedQuery) {
          const hay = [
            txn.id,
            effectiveBatch,
            txn.itemBatches,
            txn.trackingNumber,
            txn.factory,
            txn.itemsSummary,
            txn.sizes,
            txn.colors,
            txn.batchNotes
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(normalizedQuery)) return false;
        }
        return true;
      })
      .sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
  }, [
    state.transactions,
    sourceFilter,
    selectedBatchId,
    statusFilter,
    normalizedQuery,
    txnBatchMap,
    txnLineBatchesMap
  ]);

  // Filtered cross-ledger entries matching batchId + filters
  const filteredLedgerEntries = useMemo(() => {
    if (sourceFilter === 'transactions') return [];

    return allLedgerEntries.filter(entry => {
      const matchedBatch = entry.linkedBatchIds.some(b => normalizeBatchKey(b) === selectedBatchId);
      if (selectedBatchId !== 'all' && !matchedBatch) return false;

      if (sourceFilter === 'labour' && entry.source !== 'labour') return false;
      if (sourceFilter === 'paint' && entry.source !== 'paint') return false;
      if (sourceFilter === 'raw_material' && entry.source !== 'raw_material') return false;
      if (sourceFilter === 'customer' && entry.source !== 'customer' && entry.source !== 'custom_job') {
        return false;
      }
      if (
        sourceFilter === 'cheques_qc' &&
        entry.source !== 'cheque' &&
        entry.source !== 'return' &&
        entry.source !== 'scrap'
      ) {
        return false;
      }

      if (statusFilter === 'pending' && entry.isSettled) return false;
      if (statusFilter === 'settled' && !entry.isSettled) return false;
      if (statusFilter === 'gate_verified' && !entry.isGateVerified) return false;
      if (statusFilter === 'alert' && !entry.isAlert) return false;

      if (normalizedQuery) {
        const hay = [
          entry.batchId,
          ...entry.linkedBatchIds,
          entry.sourceLabel,
          entry.party,
          entry.summary,
          entry.metricsLabel,
          entry.statusTag
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [allLedgerEntries, selectedBatchId, sourceFilter, statusFilter, normalizedQuery]);

  const activeRun = useMemo(() => {
    if (selectedBatchId === 'all') return null;
    return batchRuns.find(r => r.batchId === selectedBatchId) || null;
  }, [batchRuns, selectedBatchId]);

  // Dynamic KPI strip reflecting either the active batch run OR aggregated filtered scope
  const kpiMetrics = useMemo(() => {
    if (activeRun) {
      const totalProducedPcs = Math.max(activeRun.bookedUnits, activeRun.labourOutputUnits);
      const labourPerUnit = totalProducedPcs > 0 ? activeRun.labourCost / totalProducedPcs : 0;
      return {
        scopeTitle: activeRun.batchId,
        scopeCountLabel: `${activeRun.transactionCount} Orders · ${activeRun.totalLedgerEntries} Ledger Rows`,
        totalUnits: totalProducedPcs,
        bookedRevenue: activeRun.bookedRevenue,
        paidOrders: activeRun.paidOrderCount,
        totalOrders: activeRun.transactionCount,
        gateVerified: activeRun.gateVerifiedCount,
        labourCost: activeRun.labourCost,
        labourPaid: activeRun.labourPaid,
        labourPerUnit,
        paintCost: activeRun.paintCost,
        paintDispatched: activeRun.paintDispatched,
        paintReceived: activeRun.paintReceived,
        paintRejected: activeRun.paintRejected,
        rawMaterialCost: activeRun.rawMaterialCost,
        rawWeightKg: activeRun.rawWeightKg,
        netProfit: activeRun.estimatedNetProfit,
        marginPercent: activeRun.estimatedMarginPercent,
        alertCount: activeRun.dueSoonChequeCount + activeRun.overdueChequeCount + activeRun.paintRejected + activeRun.returnCount
      };
    }

    const totalOrders = filteredRuns.reduce((s, r) => s + r.transactionCount, 0);
    const paidOrders = filteredRuns.reduce((s, r) => s + r.paidOrderCount, 0);
    const gateVerified = filteredRuns.reduce((s, r) => s + r.gateVerifiedCount, 0);
    const bookedRevenue = filteredRuns.reduce((s, r) => s + r.bookedRevenue, 0);
    const totalUnits = filteredRuns.reduce(
      (s, r) => s + Math.max(r.bookedUnits, r.labourOutputUnits),
      0
    );
    const labourCost = filteredRuns.reduce((s, r) => s + r.labourCost, 0);
    const labourPaid = filteredRuns.reduce((s, r) => s + r.labourPaid, 0);
    const paintCost = filteredRuns.reduce((s, r) => s + r.paintCost, 0);
    const paintDispatched = filteredRuns.reduce((s, r) => s + r.paintDispatched, 0);
    const paintReceived = filteredRuns.reduce((s, r) => s + r.paintReceived, 0);
    const paintRejected = filteredRuns.reduce((s, r) => s + r.paintRejected, 0);
    const rawMaterialCost = filteredRuns.reduce((s, r) => s + r.rawMaterialCost, 0);
    const rawWeightKg = filteredRuns.reduce((s, r) => s + r.rawWeightKg, 0);
    const netProfit = filteredRuns.reduce((s, r) => s + r.estimatedNetProfit, 0);
    const marginPercent = bookedRevenue > 0 ? (netProfit / bookedRevenue) * 100 : 0;
    const alertCount = filteredRuns.reduce(
      (s, r) => s + r.dueSoonChequeCount + r.overdueChequeCount + r.paintRejected + r.returnCount,
      0
    );

    return {
      scopeTitle: `${filteredRuns.length} Batches`,
      scopeCountLabel: `${totalOrders} Orders · ${filteredLedgerEntries.length} Ledger Rows`,
      totalUnits,
      bookedRevenue,
      paidOrders,
      totalOrders,
      gateVerified,
      labourCost,
      labourPaid,
      labourPerUnit: totalUnits > 0 ? labourCost / totalUnits : 0,
      paintCost,
      paintDispatched,
      paintReceived,
      paintRejected,
      rawMaterialCost,
      rawWeightKg,
      netProfit,
      marginPercent,
      alertCount
    };
  }, [activeRun, filteredRuns, filteredLedgerEntries.length]);

  // Consolidated Production Cost, Output Quantity & Material Utilization Summary for selected batchId (or filtered scope)
  const batchProductionSummary = useMemo(() => {
    const runs = activeRun ? [activeRun] : filteredRuns;
    const totalBatchCost = runs.reduce((s, r) => s + r.totalBatchCost, 0);
    const materialCost = runs.reduce((s, r) => s + r.effectiveMaterialCost, 0);
    const labourCost = runs.reduce((s, r) => s + r.effectiveLabourCost, 0);
    const paintCost = runs.reduce((s, r) => s + r.paintCost, 0);
    const returnCost = runs.reduce((s, r) => s + r.returnCost, 0);
    const scrapRecovered = runs.reduce((s, r) => s + r.scrapRecovered, 0);
    const totalQuantityProduced = runs.reduce((s, r) => s + r.totalQuantityProduced, 0);
    const bookedUnits = runs.reduce((s, r) => s + r.bookedUnits, 0);
    const labourOutputUnits = runs.reduce((s, r) => s + r.labourOutputUnits, 0);
    const paintReceived = runs.reduce((s, r) => s + r.paintReceived, 0);
    const goodUnitsProduced = runs.reduce((s, r) => s + r.goodUnitsProduced, 0);
    const defectUnits = runs.reduce((s, r) => s + r.paintRejected + r.returnUnits, 0);
    const theoreticalFinishedKg = runs.reduce((s, r) => s + r.theoreticalFinishedKg, 0);
    const rawWeightKg = runs.reduce((s, r) => s + r.rawWeightKg, 0);
    const bookedRevenue = runs.reduce((s, r) => s + r.bookedRevenue, 0);
    const netProfit = runs.reduce((s, r) => s + r.estimatedNetProfit, 0);

    const hasMaterialEst = runs.some(r => r.materialCostIsEstimated);
    const hasLabourEst = runs.some(r => r.labourCostIsEstimated);

    let materialUtilizationPercent = 0;
    let utilizationBasis: 'weight' | 'yield' = 'yield';
    let goodFinishedKg = theoreticalFinishedKg;

    if (activeRun) {
      materialUtilizationPercent = activeRun.materialUtilizationPercent;
      utilizationBasis = activeRun.utilizationBasis;
      if (activeRun.totalQuantityProduced > 0) {
        goodFinishedKg =
          activeRun.theoreticalFinishedKg *
          (activeRun.goodUnitsProduced / activeRun.totalQuantityProduced);
      }
    } else if (rawWeightKg > 0 && theoreticalFinishedKg > 0) {
      const yieldRatio =
        totalQuantityProduced > 0 ? goodUnitsProduced / totalQuantityProduced : 1;
      goodFinishedKg = theoreticalFinishedKg * yieldRatio;
      materialUtilizationPercent = Math.max(
        0,
        Math.min(100, (goodFinishedKg / rawWeightKg) * 100)
      );
      utilizationBasis = 'weight';
    } else {
      const grossAttempted = Math.max(totalQuantityProduced, goodUnitsProduced + defectUnits);
      materialUtilizationPercent =
        grossAttempted > 0
          ? Math.max(0, Math.min(100, (goodUnitsProduced / grossAttempted) * 100))
          : 0;
      utilizationBasis = 'yield';
    }

    const costPerUnit =
      totalQuantityProduced > 0 ? totalBatchCost / totalQuantityProduced : 0;
    const netMarginPercent =
      bookedRevenue > 0 ? (netProfit / bookedRevenue) * 100 : 0;

    return {
      scopeLabel: activeRun
        ? activeRun.batchId
        : `All Filtered Batches (${filteredRuns.length})`,
      isSingleBatch: Boolean(activeRun),
      totalBatchCost,
      materialCost,
      labourCost,
      paintCost,
      returnCost,
      scrapRecovered,
      hasMaterialEst,
      hasLabourEst,
      costPerUnit,
      totalQuantityProduced,
      bookedUnits,
      labourOutputUnits,
      paintReceived,
      goodUnitsProduced,
      defectUnits,
      theoreticalFinishedKg,
      goodFinishedKg,
      rawWeightKg,
      materialUtilizationPercent,
      utilizationBasis,
      netMarginPercent
    };
  }, [activeRun, filteredRuns]);

  const realizedProfitSummary = useMemo(() => {
    const baseRuns = activeRun ? [activeRun] : filteredRuns;
    const totalTransactionValue = baseRuns.reduce((s, r) => s + r.totalTransactionValue, 0);
    const collectedTransactionValue = baseRuns.reduce((s, r) => s + r.collectedTransactionValue, 0);
    const totalRawMaterialCosts = baseRuns.reduce((s, r) => s + r.realizedRawMaterialCost, 0);
    const totalProductionOverhead = baseRuns.reduce((s, r) => s + r.realizedProductionOverhead, 0);
    const totalRealizedProfit = totalTransactionValue - totalRawMaterialCosts - totalProductionOverhead;
    const realizedMarginPercent =
      totalTransactionValue > 0 ? (totalRealizedProfit / totalTransactionValue) * 100 : 0;

    const profitableCount = baseRuns.filter(r => r.realizedProfit >= 0 && r.totalTransactionValue > 0).length;
    const lossCount = baseRuns.filter(r => r.realizedProfit < 0).length;

    const filteredProfitRuns = baseRuns
      .filter(r => {
        if (profitFilter === 'profitable') return r.realizedProfit >= 0 && r.totalTransactionValue > 0;
        if (profitFilter === 'loss') return r.realizedProfit < 0;
        return true;
      })
      .slice()
      .sort((a, b) => {
        if (profitSortBy === 'profit_desc') return b.realizedProfit - a.realizedProfit;
        if (profitSortBy === 'profit_asc') return a.realizedProfit - b.realizedProfit;
        if (profitSortBy === 'value_desc') return b.totalTransactionValue - a.totalTransactionValue;
        return b.latestDateMs - a.latestDateMs;
      });

    const displayedTransactionValue = filteredProfitRuns.reduce((s, r) => s + r.totalTransactionValue, 0);
    const displayedRawMaterialCosts = filteredProfitRuns.reduce((s, r) => s + r.realizedRawMaterialCost, 0);
    const displayedProductionOverhead = filteredProfitRuns.reduce((s, r) => s + r.realizedProductionOverhead, 0);
    const displayedRealizedProfit =
      displayedTransactionValue - displayedRawMaterialCosts - displayedProductionOverhead;
    const displayedMarginPercent =
      displayedTransactionValue > 0 ? (displayedRealizedProfit / displayedTransactionValue) * 100 : 0;

    return {
      scopeLabel: activeRun ? activeRun.batchId : `${baseRuns.length} Filtered Batches`,
      totalCount: baseRuns.length,
      profitableCount,
      lossCount,
      totalTransactionValue,
      collectedTransactionValue,
      totalRawMaterialCosts,
      totalProductionOverhead,
      totalRealizedProfit,
      realizedMarginPercent,
      rows: filteredProfitRuns,
      displayedTransactionValue,
      displayedRawMaterialCosts,
      displayedProductionOverhead,
      displayedRealizedProfit,
      displayedMarginPercent
    };
  }, [activeRun, filteredRuns, profitFilter, profitSortBy]);

  const handleResetFilters = () => {
    setSelectedBatchId('all');
    setSearchQuery('');
    setSourceFilter('all');
    setStatusFilter('all');
    setProfitFilter('all');
  };

  const handleExportRealizedProfitCSV = () => {
    const headers = [
      'Batch ID',
      'Orders',
      'Units (pcs)',
      'Total Transaction Value (Rs)',
      'Collected Cash (Rs)',
      'Raw Material Costs (Rs)',
      'Raw Cost Source',
      'Production Overhead (Rs)',
      'Overhead Source',
      'Realized Profit (Rs)',
      'Realized Margin (%)'
    ];
    const rows: (string | number)[][] = realizedProfitSummary.rows.map(r => [
      r.batchId,
      r.transactionCount,
      r.totalQuantityProduced,
      Math.round(r.totalTransactionValue),
      Math.round(r.collectedTransactionValue),
      Math.round(r.realizedRawMaterialCost),
      r.rawCostSource === 'ledger' ? 'Ledger Actual' : 'BOM Recipe',
      Math.round(r.realizedProductionOverhead),
      r.overheadSource === 'ledger' ? 'Ledger Actual' : r.overheadSource === 'hybrid' ? 'Ledger + Est.' : 'Standard Overhead',
      Math.round(r.realizedProfit),
      Number(r.realizedMarginPercent.toFixed(1))
    ]);
    downloadCSV(
      `falcon_batch_realized_profit_${selectedBatchId === 'all' ? 'all' : selectedBatchId.toLowerCase()}`,
      headers,
      rows,
      `Tx Value: ${fmt(realizedProfitSummary.displayedTransactionValue)} | Raw Material: ${fmt(realizedProfitSummary.displayedRawMaterialCosts)} | Overhead: ${fmt(realizedProfitSummary.displayedProductionOverhead)} | Realized Profit: ${fmt(realizedProfitSummary.displayedRealizedProfit)}`
    );
  };

  const handleJumpToEntryModule = (entry: UnifiedBatchLedgerEntry) => {
    if (entry.source === 'customer' && entry.customerLedgerName && onOpenCustomerLedger) {
      onOpenCustomerLedger(entry.customerLedgerName);
      return;
    }
    onNavigate(entry.targetView);
  };

  const buildExportRows = (): { headers: string[]; rows: (string | number)[][] } => {
    const headers = [
      'Batch ID',
      'Date',
      'Record Type',
      'Module',
      'Party / Customer / Worker',
      'Description & Units',
      'Debit (Rs)',
      'Credit / Value (Rs)',
      'Status'
    ];

    const txnRows: (string | number)[][] = filteredTransactions.map(txn => {
      const bId = txnBatchMap.get(String(txn.id).trim()) || resolveEffectiveBatchId(txn);
      return [
        bId,
        txn.date,
        'Order Transaction',
        'Order Booked',
        txn.factory || 'Walk-in Customer',
        `#${txn.id} · ${txn.itemsSummary} (${txn.itemCount} pcs)`,
        0,
        Math.round(Number(txn.total) || 0),
        `${txn.paid ? 'Paid' : 'Unpaid'}${txn.gatePassVerified || txn.gateSequenceNo ? ' · Gate Verified' : ''}`
      ];
    });

    const ledgerRows: (string | number)[][] = filteredLedgerEntries.map(entry => [
      entry.batchId,
      entry.date,
      'Ledger Entry',
      entry.sourceLabel,
      entry.party,
      `${entry.summary}${entry.metricsLabel !== '—' ? ` (${entry.metricsLabel})` : ''}`,
      Math.round(entry.debit),
      Math.round(entry.credit),
      entry.statusTag
    ]);

    return {
      headers,
      rows: [...txnRows, ...ledgerRows]
    };
  };

  const handleExportCSV = () => {
    const { headers, rows } = buildExportRows();
    const scopeSlug = selectedBatchId === 'all' ? 'all_batches' : selectedBatchId.toLowerCase();
    downloadCSV(
      `falcon_batch_tracking_${scopeSlug}`,
      headers,
      rows,
      `Scope: ${kpiMetrics.scopeTitle} | Booked Value: ${fmt(kpiMetrics.bookedRevenue)} | Units: ${kpiMetrics.totalUnits.toLocaleString()} pcs`
    );
  };

  const handleExportPDF = () => {
    const { headers, rows } = buildExportRows();
    openExportModal({
      title:
        selectedBatchId === 'all'
          ? 'Production Batch Tracking Report'
          : `Production Batch Dossier — ${selectedBatchId}`,
      headers,
      rows,
      filename: `batch_tracking_${selectedBatchId === 'all' ? 'all' : selectedBatchId.toLowerCase()}`,
      companyName: state.companyName || 'Falcon Rod Maker',
      subtitle: `${kpiMetrics.scopeTitle} · ${kpiMetrics.scopeCountLabel}`,
      balanceFooterText: `Booked Sales: ${fmt(kpiMetrics.bookedRevenue)} | Labour: ${fmt(kpiMetrics.labourCost)} | Paint: ${fmt(kpiMetrics.paintCost)} | Est. Net Profit: ${fmt(kpiMetrics.netProfit)}`,
      initialOrientation: 'landscape'
    });
  };

  const handlePrintBatchReport = (targetBatchId?: string) => {
    const effectiveBatch = targetBatchId ? normalizeBatchKey(targetBatchId) : selectedBatchId;
    const sourceTxns = targetBatchId ? (state.transactions || []) : filteredTransactions;
    const res = exportBatchConsolidatedTransactionsPDF({
      batchId: effectiveBatch,
      transactions: sourceTxns,
      customerPayments: state.customerPayments || [],
      companyName: state.companyName || 'Falcon Rod Maker',
      companyTagline: state.companyTagline,
      autoPrint: true
    });

    if (!res) {
      setPrintNotice({
        type: 'warn',
        text: `No transactions found for batch ${effectiveBatch === 'all' ? 'filter' : effectiveBatch} to print.`
      });
      setTimeout(() => setPrintNotice(null), 3500);
      return;
    }

    setPrintNotice({
      type: 'ok',
      text: `Consolidated Batch PDF (${res.orderCount} orders · ${res.totalUnits.toLocaleString()} pcs · ${fmt(res.grossTotal)}) generated.`
    });
    setTimeout(() => setPrintNotice(null), 3500);
  };

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 flex items-center justify-center text-[var(--yellow)] shrink-0">
              <GitBranch size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-[var(--text)] tracking-tight leading-tight">
                {t('batch_tracking_title')}
              </h1>
              <p className="text-xs text-[var(--text-dim)] mt-0.5">
                {t('batch_tracking_sub')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(selectedBatchId !== 'all' || searchQuery || sourceFilter !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>All Batches</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] hover:border-[var(--yellow)] transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download size={13} />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            className="px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] hover:border-[var(--yellow)] transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText size={13} />
            <span>Table Export</span>
          </button>
          <button
            type="button"
            id="batch-print-pdf-btn"
            onClick={() => handlePrintBatchReport()}
            disabled={filteredTransactions.length === 0}
            className="px-3 py-2 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold hover:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <Printer size={13} />
            <span>
              {selectedBatchId === 'all' ? 'Print Batch PDF' : `Print ${selectedBatchId}`}
            </span>
          </button>
        </div>
      </div>

      {printNotice && (
        <div
          className={`px-3.5 py-2 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 ${
            printNotice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-[var(--green)]'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
          }`}
        >
          <span>{printNotice.text}</span>
          <button
            type="button"
            onClick={() => setPrintNotice(null)}
            className="text-[11px] font-bold hover:underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Interactive Batch Filter Controls */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          {/* Specific batchId Dropdown */}
          <div className="md:col-span-4 min-w-0">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] mb-1">
              Production Batch ID Filter
            </label>
            <div className="relative">
              <Filter
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--yellow)] pointer-events-none"
              />
              <select
                value={selectedBatchId}
                onChange={e => setSelectedBatchId(e.target.value)}
                aria-label="Filter by Production Batch ID"
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
              >
                <option value="all">
                  All Production Batches ({batchRuns.length} runs)
                </option>
                {batchRuns.map(run => (
                  <option key={run.batchId} value={run.batchId}>
                    {run.batchId} · {run.transactionCount} orders · {run.totalLedgerEntries} ledger rows
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Search Bar */}
          <div className="md:col-span-5 min-w-0">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] mb-1">
              Search Batch, Order #, Party or Material
            </label>
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search BATCH-202609-LOT01, Order #0002, worker, customer..."
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] placeholder-[var(--text-dim)] focus:outline-none focus:border-[var(--yellow)]"
              />
            </div>
          </div>

          {/* Status Filter */}
          <div className="md:col-span-3 min-w-0">
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] mb-1">
              Verification & Alert Status
            </label>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter by Status"
              className="w-full px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending / Unpaid Due</option>
              <option value="settled">Settled / Paid</option>
              <option value="gate_verified">Gate Pass Verified</option>
              <option value="alert">Alerts / QC / Due Cheques</option>
            </select>
          </div>
        </div>

        {/* Quick Batch Selector Strip */}
        {batchRuns.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 pt-1 border-t border-[var(--steel-line)]/60">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] whitespace-nowrap shrink-0 mr-1">
              Quick Batch:
            </span>
            <button
              type="button"
              onClick={() => setSelectedBatchId('all')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold border transition whitespace-nowrap shrink-0 cursor-pointer ${
                selectedBatchId === 'all'
                  ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                  : 'bg-[var(--panel-raised)] text-[var(--text-dim)] border-[var(--steel-line)] hover:text-[var(--text)]'
              }`}
            >
              ALL ({batchRuns.length})
            </button>
            {batchRuns.slice(0, 12).map(run => {
              const isSelected = selectedBatchId === run.batchId;
              const hasAlert =
                run.dueSoonChequeCount > 0 || run.overdueChequeCount > 0 || run.paintRejected > 0 || run.returnCount > 0;
              return (
                <button
                  key={run.batchId}
                  type="button"
                  onClick={() => setSelectedBatchId(run.batchId)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                      : 'bg-[var(--panel-raised)] text-[var(--text)] border-[var(--steel-line)] hover:border-[var(--yellow)]'
                  }`}
                >
                  <span>{run.batchId}</span>
                  <span className={`text-[10px] ${isSelected ? 'text-black/75' : 'text-[var(--text-dim)]'}`}>
                    · {run.transactionCount + run.totalLedgerEntries}
                  </span>
                  {hasAlert && !isSelected && (
                    <AlertTriangle size={11} className="text-amber-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Source Module Segmented Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-[var(--steel-line)]/60">
          {(
            [
              { id: 'all', label: 'All Modules' },
              { id: 'transactions', label: `Transactions (${filteredTransactions.length})` },
              { id: 'labour', label: 'Labour' },
              { id: 'paint', label: 'Paint WIP' },
              { id: 'raw_material', label: 'Raw Material' },
              { id: 'customer', label: 'Customer Khata' },
              { id: 'cheques_qc', label: 'Cheques & QC' }
            ] as { id: SourceFilter; label: string }[]
          ).map(tab => {
            const active = sourceFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--yellow)]/15 border-[var(--yellow)] text-[var(--yellow)] font-bold'
                    : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 5-Card Production KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] truncate">
            Batch Production Scope
          </div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono text-[var(--yellow)] tabular-nums truncate">
            {kpiMetrics.scopeTitle}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-dim)] tabular-nums">
            {kpiMetrics.totalUnits.toLocaleString()} pcs · {kpiMetrics.scopeCountLabel}
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] truncate">
            Booked Orders & Gate
          </div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono text-[var(--text)] tabular-nums">
            {fmt(kpiMetrics.bookedRevenue)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-dim)] tabular-nums">
            {kpiMetrics.paidOrders}/{kpiMetrics.totalOrders} paid · {kpiMetrics.gateVerified} gate pass
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] truncate">
            Labour Cost & Rate
          </div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono text-sky-400 tabular-nums">
            {fmt(kpiMetrics.labourCost)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-dim)] tabular-nums">
            {fmtUnitCost(kpiMetrics.labourPerUnit)}/pc · Paid {fmt(kpiMetrics.labourPaid)}
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] truncate">
            Paint WIP & Rejections
          </div>
          <div className="mt-1 text-base sm:text-lg font-bold font-mono text-orange-400 tabular-nums">
            {fmt(kpiMetrics.paintCost)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-dim)] tabular-nums">
            Sent {kpiMetrics.paintDispatched} · Rcvd {kpiMetrics.paintReceived} · Rej {kpiMetrics.paintRejected}
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] truncate">
            Realized Net Profit
          </div>
          <div
            className={`mt-1 text-base sm:text-lg font-bold font-mono tabular-nums ${
              kpiMetrics.netProfit >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'
            }`}
          >
            {fmt(kpiMetrics.netProfit)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-dim)] tabular-nums">
            {kpiMetrics.marginPercent.toFixed(1)}% margin · Raw {fmt(realizedProfitSummary.totalRawMaterialCosts)}
            {kpiMetrics.alertCount > 0 ? ` · ${kpiMetrics.alertCount} alerts` : ''}
          </div>
        </div>
      </div>

      {/* Realized Profit Per Batch Summary View */}
      <div
        id="batch-realized-profit-summary"
        className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden"
      >
        <div className="p-3.5 sm:p-4 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                realizedProfitSummary.totalRealizedProfit >= 0
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-[var(--green)]'
                  : 'bg-red-500/15 border-red-500/30 text-[var(--red)]'
              }`}
            >
              {realizedProfitSummary.totalRealizedProfit >= 0 ? (
                <TrendingUp size={16} />
              ) : (
                <TrendingDown size={16} />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--text)] leading-tight">
                Realized Profit Summary (Per Batch)
              </h2>
              <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
                Transaction Value − Raw Material Costs − Production Overhead · Scope:{' '}
                <span className="font-mono font-semibold text-[var(--yellow)]">
                  {realizedProfitSummary.scopeLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Profit Filter */}
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[11px]">
              {(
                [
                  { id: 'all', label: `All (${realizedProfitSummary.totalCount})` },
                  { id: 'profitable', label: `Profit (${realizedProfitSummary.profitableCount})` },
                  { id: 'loss', label: `Loss (${realizedProfitSummary.lossCount})` }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setProfitFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    profitFilter === opt.id
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Sort Selector */}
            <select
              value={profitSortBy}
              onChange={e =>
                setProfitSortBy(
                  e.target.value as 'profit_desc' | 'profit_asc' | 'value_desc' | 'latest'
                )
              }
              aria-label="Sort batches by realized profit"
              className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[11px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
            >
              <option value="profit_desc">Highest Realized Profit</option>
              <option value="profit_asc">Lowest / Loss First</option>
              <option value="value_desc">Highest Transaction Value</option>
              <option value="latest">Latest Activity</option>
            </select>

            <button
              type="button"
              onClick={handleExportRealizedProfitCSV}
              disabled={realizedProfitSummary.rows.length === 0}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[11px] font-semibold text-[var(--text)] hover:border-[var(--yellow)] disabled:opacity-45 transition inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download size={12} />
              <span>Profit CSV</span>
            </button>
          </div>
        </div>

        {/* Equation Strip: Total Transaction Value - Raw Material Costs - Production Overhead = Realized Profit */}
        <div className="p-3.5 sm:p-4 grid grid-cols-2 lg:grid-cols-4 gap-2.5 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/20">
          <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3 min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              Total Transaction Value
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold font-mono text-[var(--text)] tabular-nums">
              {fmt(realizedProfitSummary.totalTransactionValue)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-dim)] tabular-nums">
              Paid {fmt(realizedProfitSummary.collectedTransactionValue)} ·{' '}
              {realizedProfitSummary.totalCount}{' '}
              {realizedProfitSummary.totalCount === 1 ? 'batch' : 'batches'}
            </div>
          </div>

          <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3 min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              − Raw Material Costs
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold font-mono text-emerald-400 tabular-nums">
              {fmt(realizedProfitSummary.totalRawMaterialCosts)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-dim)] tabular-nums">
              {realizedProfitSummary.totalTransactionValue > 0
                ? `${(
                    (realizedProfitSummary.totalRawMaterialCosts /
                      realizedProfitSummary.totalTransactionValue) *
                    100
                  ).toFixed(1)}% of transaction value`
                : 'BOM & supplier material spend'}
            </div>
          </div>

          <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3 min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              − Production Overhead
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold font-mono text-sky-400 tabular-nums">
              {fmt(realizedProfitSummary.totalProductionOverhead)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-dim)] tabular-nums">
              {realizedProfitSummary.totalTransactionValue > 0
                ? `${(
                    (realizedProfitSummary.totalProductionOverhead /
                      realizedProfitSummary.totalTransactionValue) *
                    100
                  ).toFixed(1)}% of transaction value`
                : 'Labour, coating & utilities'}
            </div>
          </div>

          <div
            className={`rounded-xl p-3 min-w-0 border ${
              realizedProfitSummary.totalRealizedProfit >= 0
                ? 'bg-emerald-500/10 border-emerald-500/35'
                : 'bg-red-500/10 border-red-500/35'
            }`}
          >
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
              = Realized Profit
            </div>
            <div
              className={`mt-1 text-base sm:text-lg font-bold font-mono tabular-nums ${
                realizedProfitSummary.totalRealizedProfit >= 0
                  ? 'text-[var(--green)]'
                  : 'text-[var(--red)]'
              }`}
            >
              {realizedProfitSummary.totalRealizedProfit >= 0 ? '+' : '-'}
              {fmt(Math.abs(realizedProfitSummary.totalRealizedProfit))}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-dim)] tabular-nums font-semibold">
              {realizedProfitSummary.realizedMarginPercent.toFixed(1)}% realized margin
            </div>
          </div>
        </div>

        {/* Per-Batch Realized Profit Breakdown Table (Mobile Cards + Desktop Table) */}
        <div className="max-h-[420px] overflow-auto overscroll-contain ledger-scroll-container ledger-card-shell">
          <table className="w-full text-xs text-left ledger-responsive-table">
            <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] font-mono text-[10px] uppercase border-b border-[var(--steel-line)] sticky top-0 z-10">
              <tr>
                <th className="px-3.5 py-2.5">Batch ID &amp; Orders</th>
                <th className="px-3.5 py-2.5 text-right">Transaction Value</th>
                <th className="px-3.5 py-2.5 text-right">− Raw Material</th>
                <th className="px-3.5 py-2.5 text-right">− Prod. Overhead</th>
                <th className="px-3.5 py-2.5 text-right">= Realized Profit</th>
                <th className="px-3.5 py-2.5 text-right">Margin &amp; Yield</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--steel-line)]">
              {realizedProfitSummary.rows.length === 0 ? (
                <tr className="ledger-empty-row">
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-dim)]">
                    No batches matched the selected profit filter.
                  </td>
                </tr>
              ) : (
                realizedProfitSummary.rows.map(run => {
                  const isPos = run.realizedProfit >= 0;
                  const profitPerPc =
                    run.totalQuantityProduced > 0
                      ? run.realizedProfit / run.totalQuantityProduced
                      : 0;
                  const clampedMarginBar = Math.max(0, Math.min(100, Math.abs(run.realizedMarginPercent)));
                  const isSelected = selectedBatchId === run.batchId;

                  return (
                    <tr
                      key={`prof-${run.batchId}`}
                      className={`hover:bg-[var(--panel-raised)]/45 transition ${
                        isSelected ? 'bg-[var(--yellow)]/5' : ''
                      }`}
                    >
                      <td data-card-role="primary" className="px-3.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedBatchId(run.batchId)}
                          className="font-mono font-bold text-[var(--yellow)] hover:underline cursor-pointer text-left"
                        >
                          {run.batchId}
                        </button>
                        <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                          {run.transactionCount} {run.transactionCount === 1 ? 'order' : 'orders'} ·{' '}
                          {run.totalQuantityProduced.toLocaleString()} pcs
                        </div>
                      </td>

                      <td
                        data-label="Transaction Value"
                        data-card-role="metric"
                        className="px-3.5 py-2.5 text-right font-mono tabular-nums"
                      >
                        <div className="font-bold text-[var(--text)]">
                          {fmt(run.totalTransactionValue)}
                        </div>
                        <div className="text-[10px] text-[var(--text-dim)]">
                          Paid {fmt(run.collectedTransactionValue)}
                        </div>
                      </td>

                      <td
                        data-label="Raw Material"
                        data-card-role="metric"
                        className="px-3.5 py-2.5 text-right font-mono tabular-nums"
                      >
                        <div className="font-semibold text-emerald-400">
                          {fmt(run.realizedRawMaterialCost)}
                        </div>
                        <div className="text-[10px] text-[var(--text-dim)]">
                          {run.rawCostSource === 'ledger' ? 'Ledger Actual' : 'BOM Recipe'}
                        </div>
                      </td>

                      <td
                        data-label="Prod. Overhead"
                        data-card-role="metric"
                        className="px-3.5 py-2.5 text-right font-mono tabular-nums"
                      >
                        <div className="font-semibold text-sky-400">
                          {fmt(run.realizedProductionOverhead)}
                        </div>
                        <div className="text-[10px] text-[var(--text-dim)]">
                          {run.overheadSource === 'ledger'
                            ? 'Ledger Actual'
                            : run.overheadSource === 'hybrid'
                            ? 'Ledger + Est.'
                            : 'Std Overhead'}
                        </div>
                      </td>

                      <td
                        data-label="Realized Profit"
                        data-card-role="metric"
                        className="px-3.5 py-2.5 text-right font-mono tabular-nums"
                      >
                        <div
                          className={`font-bold ${
                            isPos ? 'text-[var(--green)]' : 'text-[var(--red)]'
                          }`}
                        >
                          {isPos ? '+' : '-'}
                          {fmt(Math.abs(run.realizedProfit))}
                        </div>
                        <div className="text-[10px] text-[var(--text-dim)]">
                          {run.totalQuantityProduced > 0
                            ? `${profitPerPc >= 0 ? '+' : '-'}${fmtUnitCost(Math.abs(profitPerPc))}/pc`
                            : 'No output qty'}
                        </div>
                      </td>

                      <td
                        data-label="Margin"
                        data-card-role="metric"
                        className="px-3.5 py-2.5 text-right font-mono tabular-nums"
                      >
                        <div
                          className={`font-bold ${
                            run.totalTransactionValue === 0
                              ? 'text-[var(--text-dim)]'
                              : isPos
                              ? 'text-[var(--green)]'
                              : 'text-[var(--red)]'
                          }`}
                        >
                          {run.totalTransactionValue > 0
                            ? `${run.realizedMarginPercent.toFixed(1)}%`
                            : 'Unbilled'}
                        </div>
                        <div className="w-20 ml-auto mt-1 h-1.5 rounded-full bg-[var(--panel-raised)] border border-[var(--steel-line)] overflow-hidden">
                          <div
                            className={`h-full ${
                              isPos ? 'bg-[var(--green)]' : 'bg-[var(--red)]'
                            }`}
                            style={{ width: `${clampedMarginBar}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {realizedProfitSummary.rows.length > 1 && (
              <tfoot className="bg-[var(--panel-raised)] border-t border-[var(--steel-line)] font-mono text-xs font-bold tabular-nums">
                <tr>
                  <td data-label="Scope" className="px-3.5 py-2.5 text-[var(--text)]">
                    Total ({realizedProfitSummary.rows.length} batches)
                  </td>
                  <td data-label="Transaction Value" className="px-3.5 py-2.5 text-right text-[var(--text)]">
                    {fmt(realizedProfitSummary.displayedTransactionValue)}
                  </td>
                  <td data-label="Raw Material" className="px-3.5 py-2.5 text-right text-emerald-400">
                    {fmt(realizedProfitSummary.displayedRawMaterialCosts)}
                  </td>
                  <td data-label="Prod. Overhead" className="px-3.5 py-2.5 text-right text-sky-400">
                    {fmt(realizedProfitSummary.displayedProductionOverhead)}
                  </td>
                  <td
                    data-label="Realized Profit"
                    className={`px-3.5 py-2.5 text-right ${
                      realizedProfitSummary.displayedRealizedProfit >= 0
                        ? 'text-[var(--green)]'
                        : 'text-[var(--red)]'
                    }`}
                  >
                    {realizedProfitSummary.displayedRealizedProfit >= 0 ? '+' : '-'}
                    {fmt(Math.abs(realizedProfitSummary.displayedRealizedProfit))}
                  </td>
                  <td data-label="Margin" className="px-3.5 py-2.5 text-right text-[var(--text)]">
                    {realizedProfitSummary.displayedMarginPercent.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Batch Production, Total Cost & Material Utilization Summary Section */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[var(--steel-line)]">
          <div className="flex items-center gap-2 min-w-0">
            <Gauge size={16} className="text-[var(--yellow)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--text)] leading-tight">
                Batch Cost, Output &amp; Material Utilization Summary
              </h2>
              <div className="text-[11px] text-[var(--text-dim)] mt-0.5 truncate">
                Scope: <span className="font-mono font-semibold text-[var(--yellow)]">{batchProductionSummary.scopeLabel}</span>
                {batchProductionSummary.isSingleBatch ? ' · Selected Production Run' : ' · Select a batchId above to isolate a single run'}
              </div>
            </div>
          </div>
          <div className="text-xs font-mono tabular-nums text-[var(--text-dim)] shrink-0">
            Unit Cost: <span className="font-bold text-[var(--text)]">{fmtUnitCost(batchProductionSummary.costPerUnit)}/pc</span>
            <span> · Net Margin: </span>
            <span className={batchProductionSummary.netMarginPercent >= 0 ? 'font-bold text-[var(--green)]' : 'font-bold text-[var(--red)]'}>
              {batchProductionSummary.netMarginPercent.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Card 1: Total Batch Cost */}
          <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3.5 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
                Total Batch Cost
              </span>
              <span className="font-mono text-[11px] text-[var(--text-dim)] tabular-nums">
                {fmtUnitCost(batchProductionSummary.costPerUnit)} / pc
              </span>
            </div>
            <div className="text-xl font-bold font-mono text-[var(--text)] tabular-nums">
              {fmt(batchProductionSummary.totalBatchCost)}
            </div>
            <div className="space-y-1 pt-1.5 border-t border-[var(--steel-line)]/70 text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">
                  Raw Material ({batchProductionSummary.hasMaterialEst ? 'Recipe Est.' : 'Ledger'})
                </span>
                <span className="font-mono font-semibold text-emerald-400">
                  {fmt(batchProductionSummary.materialCost)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">
                  Labour &amp; Overhead ({batchProductionSummary.hasLabourEst ? 'Est.' : 'Ledger'})
                </span>
                <span className="font-mono font-semibold text-sky-400">
                  {fmt(batchProductionSummary.labourCost)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">Paint Coating</span>
                <span className="font-mono font-semibold text-orange-400">
                  {fmt(batchProductionSummary.paintCost)}
                </span>
              </div>
              {batchProductionSummary.returnCost > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-dim)]">Return Rework / Defect Cost</span>
                  <span className="font-mono font-semibold text-[var(--red)]">
                    {fmt(batchProductionSummary.returnCost)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Total Quantity Produced */}
          <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3.5 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
                Total Quantity Produced
              </span>
              <span className="font-mono text-[11px] text-[var(--green)] tabular-nums font-semibold">
                {batchProductionSummary.goodUnitsProduced.toLocaleString()} good pcs
              </span>
            </div>
            <div className="text-xl font-bold font-mono text-[var(--yellow)] tabular-nums">
              {batchProductionSummary.totalQuantityProduced.toLocaleString()} pcs
            </div>
            <div className="space-y-1 pt-1.5 border-t border-[var(--steel-line)]/70 text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">Booked Order Units</span>
                <span className="font-mono font-semibold text-[var(--text)]">
                  {batchProductionSummary.bookedUnits.toLocaleString()} pcs
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">Labour Logged Output</span>
                <span className="font-mono font-semibold text-[var(--text)]">
                  {batchProductionSummary.labourOutputUnits.toLocaleString()} pcs
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">Paint QC Received</span>
                <span className="font-mono font-semibold text-[var(--text)]">
                  {batchProductionSummary.paintReceived.toLocaleString()} pcs
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">BOM Finished Steel Weight</span>
                <span className="font-mono font-semibold text-[var(--text)]">
                  {batchProductionSummary.theoreticalFinishedKg.toFixed(1)} kg
                </span>
              </div>
            </div>
          </div>

          {/* Card 3: Material Utilization % */}
          <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3.5 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
                Material Utilization
              </span>
              <span className="font-mono text-[10px] uppercase text-[var(--text-dim)]">
                {batchProductionSummary.utilizationBasis === 'weight' ? 'Weight Ratio' : 'Output Yield'}
              </span>
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums ${
                batchProductionSummary.materialUtilizationPercent >= 85
                  ? 'text-[var(--green)]'
                  : batchProductionSummary.materialUtilizationPercent >= 65
                  ? 'text-[var(--yellow)]'
                  : 'text-[var(--red)]'
              }`}
            >
              {batchProductionSummary.materialUtilizationPercent.toFixed(1)}%
            </div>
            <div className="w-full h-2 rounded-full bg-[var(--panel)] overflow-hidden border border-[var(--steel-line)]">
              <div
                className={`h-full transition-all duration-300 ${
                  batchProductionSummary.materialUtilizationPercent >= 85
                    ? 'bg-[var(--green)]'
                    : batchProductionSummary.materialUtilizationPercent >= 65
                    ? 'bg-[var(--yellow)]'
                    : 'bg-[var(--red)]'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, batchProductionSummary.materialUtilizationPercent))}%` }}
              />
            </div>
            <div className="space-y-1 pt-1 text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">
                  {batchProductionSummary.utilizationBasis === 'weight'
                    ? 'Utilized / Issued Weight'
                    : 'Good / Attempted Units'}
                </span>
                <span className="font-mono font-semibold text-[var(--text)]">
                  {batchProductionSummary.utilizationBasis === 'weight'
                    ? `${batchProductionSummary.goodFinishedKg.toFixed(1)} / ${batchProductionSummary.rawWeightKg.toFixed(1)} kg`
                    : `${batchProductionSummary.goodUnitsProduced.toLocaleString()} / ${Math.max(
                        batchProductionSummary.totalQuantityProduced,
                        batchProductionSummary.goodUnitsProduced + batchProductionSummary.defectUnits
                      ).toLocaleString()} pcs`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">Rejections &amp; Returns</span>
                <span
                  className={`font-mono font-semibold ${
                    batchProductionSummary.defectUnits > 0 ? 'text-amber-400' : 'text-[var(--text)]'
                  }`}
                >
                  {batchProductionSummary.defectUnits.toLocaleString()} pcs
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-dim)]">Scrap Value Recovered</span>
                <span className="font-mono font-semibold text-teal-400">
                  {fmt(batchProductionSummary.scrapRecovered)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Selected Batch Dossier Summary Banner (when inspecting a specific batchId) */}
      {activeRun && (
        <div className="bg-[var(--panel-raised)] border border-[var(--yellow)]/40 rounded-xl p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--yellow)] font-bold">
                Active Production Run Dossier
              </div>
              <div className="text-base font-bold font-mono text-[var(--text)] mt-0.5">
                {activeRun.batchId}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => handlePrintBatchReport(activeRun.batchId)}
                disabled={activeRun.transactionCount === 0}
                className="px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold hover:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer size={13} />
                <span>Print Batch PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedBatchId('all')}
                className="px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] hover:border-[var(--yellow)] transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                Show All Batches
              </button>
            </div>
          </div>
          <div className="text-xs text-[var(--text-dim)] flex flex-wrap gap-x-3 gap-y-1">
            <span>Latest Activity: {activeRun.latestDate || 'N/A'}</span>
            <span>·</span>
            <span>Parties: {activeRun.parties.length > 0 ? activeRun.parties.join(', ') : 'Internal Stock'}</span>
            {activeRun.rawWeightKg > 0 && (
              <>
                <span>·</span>
                <span className="tabular-nums">Raw Weight In: {activeRun.rawWeightKg.toLocaleString()} kg</span>
              </>
            )}
            {activeRun.scrapRecovered > 0 && (
              <>
                <span>·</span>
                <span className="text-teal-400 tabular-nums">Scrap Recovered: {fmt(activeRun.scrapRecovered)}</span>
              </>
            )}
          </div>
          {activeRun.batchNote && (
            <div className="text-xs text-[var(--text)] bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-2">
              <span className="font-mono text-[10px] uppercase text-[var(--yellow)] font-bold mr-2">
                Run Note:
              </span>
              {activeRun.batchNote}
            </div>
          )}
        </div>
      )}

      {/* Production Runs Summary Table (All Batches View) */}
      {selectedBatchId === 'all' && (
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-[var(--steel-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[var(--panel-raised)]/50">
            <div className="flex items-center gap-2">
              <Activity size={16} className="text-[var(--yellow)] shrink-0" />
              <h2 className="text-sm font-bold text-[var(--text)]">
                Production Runs Matrix ({filteredRuns.length})
              </h2>
            </div>
            <span className="text-[11px] text-[var(--text-dim)]">
              Select any batch to filter all linked orders and cross-ledger entries
            </span>
          </div>

          <div className="ledger-scroll-container ledger-card-shell">
            <table className="w-full text-xs text-left ledger-responsive-table">
              <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] font-mono text-[10px] uppercase border-b border-[var(--steel-line)]">
                <tr>
                  <th className="px-3.5 py-2.5">Batch ID & Date</th>
                  <th className="px-3.5 py-2.5">Parties & Modules</th>
                  <th className="px-3.5 py-2.5 text-right">Units</th>
                  <th className="px-3.5 py-2.5 text-right">Booked Sales</th>
                  <th className="px-3.5 py-2.5 text-right">Labour / Paint / Raw</th>
                  <th className="px-3.5 py-2.5 text-right">Est. Profit</th>
                  <th className="px-3.5 py-2.5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]">
                {filteredRuns.length === 0 ? (
                  <tr className="ledger-empty-row">
                    <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-dim)]">
                      No production batches matched the active filter.
                    </td>
                  </tr>
                ) : (
                  filteredRuns.map(run => {
                    const units = Math.max(run.bookedUnits, run.labourOutputUnits);
                    const totalDirectCost = run.labourCost + run.paintCost + run.rawMaterialCost;
                    const hasAlerts =
                      run.dueSoonChequeCount > 0 ||
                      run.overdueChequeCount > 0 ||
                      run.paintRejected > 0 ||
                      run.returnCount > 0;

                    return (
                      <tr key={run.batchId} className="hover:bg-[var(--panel-raised)]/40 transition">
                        <td data-card-role="primary" className="px-3.5 py-2.5">
                          <div className="font-mono font-bold text-[var(--yellow)]">{run.batchId}</div>
                          <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
                            {run.latestDate || 'No date'} · {run.transactionCount} orders · {run.totalLedgerEntries} rows
                          </div>
                        </td>
                        <td data-label="Parties" data-card-role="detail" className="px-3.5 py-2.5">
                          <div className="text-[var(--text)] font-medium">
                            {run.parties.length > 0 ? run.parties.slice(0, 3).join(', ') : 'Workshop Run'}
                            {run.parties.length > 3 ? ` +${run.parties.length - 3}` : ''}
                          </div>
                          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 flex flex-wrap gap-x-2">
                            <span>Gate {run.gateVerifiedCount}/{run.transactionCount}</span>
                            {run.paintDispatched > 0 && (
                              <span>· Paint {run.paintReceived}/{run.paintDispatched}</span>
                            )}
                            {hasAlerts && (
                              <span className="text-amber-400 font-semibold">
                                · Alerts Active
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-label="Units" data-card-role="metric" className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold">
                          {units.toLocaleString()} pcs
                        </td>
                        <td data-label="Booked Sales" data-card-role="metric" className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold text-[var(--text)]">
                          {fmt(run.bookedRevenue)}
                        </td>
                        <td data-label="Ledger Spend" data-card-role="metric" className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--text-dim)]">
                          <div>{fmt(totalDirectCost)}</div>
                          <div className="text-[10px]">
                            L {fmt(run.labourCost)} · P {fmt(run.paintCost)}
                          </div>
                        </td>
                        <td data-label="Est. Profit" data-card-role="metric" className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold">
                          <span className={run.estimatedNetProfit >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'}>
                            {fmt(run.estimatedNetProfit)}
                          </span>
                          <div className="text-[10px] font-normal text-[var(--text-dim)]">
                            {run.estimatedMarginPercent.toFixed(1)}%
                          </div>
                        </td>
                        <td data-label="Action" className="px-3.5 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {run.transactionCount > 0 && (
                              <button
                                type="button"
                                onClick={() => handlePrintBatchReport(run.batchId)}
                                title={`Print consolidated PDF for ${run.batchId}`}
                                className="px-2 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] transition inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Printer size={12} />
                                <span>PDF</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedBatchId(run.batchId)}
                              className="px-2.5 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 text-[var(--yellow)] font-semibold hover:bg-[var(--yellow)] hover:text-black transition inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span>Inspect</span>
                              <ArrowRight size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Filtered Transactions Section */}
      {(sourceFilter === 'all' || sourceFilter === 'transactions') && (
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-[var(--steel-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[var(--panel-raised)]/50">
            <div className="flex items-center gap-2">
              <Boxes size={16} className="text-[var(--yellow)] shrink-0" />
              <h2 className="text-sm font-bold text-[var(--text)]">
                Batch Transactions & Orders ({filteredTransactions.length})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => handlePrintBatchReport()}
                disabled={filteredTransactions.length === 0}
                className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] disabled:opacity-45 disabled:cursor-not-allowed transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer size={12} />
                <span>Print Consolidated PDF</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="text-xs font-semibold text-[var(--yellow)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open Order Booked</span>
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          <div className="ledger-scroll-container ledger-card-shell">
            <table className="w-full text-xs text-left ledger-responsive-table">
              <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] font-mono text-[10px] uppercase border-b border-[var(--steel-line)]">
                <tr>
                  <th className="px-3.5 py-2.5">Order & Date</th>
                  <th className="px-3.5 py-2.5">Batch ID & Line Lots</th>
                  <th className="px-3.5 py-2.5">Customer & Items</th>
                  <th className="px-3.5 py-2.5 text-right">Qty / Value</th>
                  <th className="px-3.5 py-2.5 text-right">Status & Est. P/L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]">
                {filteredTransactions.length === 0 ? (
                  <tr className="ledger-empty-row">
                    <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-dim)]">
                      No booked transactions matched this batch filter.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((txn: Transaction) => {
                    const bId = txnBatchMap.get(String(txn.id).trim()) || resolveEffectiveBatchId(txn);
                    const lineBatches = txnLineBatchesMap.get(String(txn.id).trim()) || [];
                    const prof = profitabilityDataset.byTxnId[txn.id];
                    const hasGatePass = Boolean(
                      txn.gatePassVerified || txn.gatePass?.verified || txn.gateSequenceNo || txn.gatePass
                    );

                    return (
                      <tr key={txn.id} className="hover:bg-[var(--panel-raised)]/40 transition">
                        <td data-card-role="header-row" data-label="Order" className="px-3.5 py-2.5">
                          <div className="font-mono font-bold text-[var(--text)]">#{txn.id}</div>
                          <div className="text-[11px] text-[var(--text-dim)]">
                            {txn.date}{txn.time ? ` · ${txn.time}` : ''}
                          </div>
                        </td>
                        <td data-label="Batch ID" className="px-3.5 py-2.5">
                          <button
                            type="button"
                            onClick={() => setSelectedBatchId(bId)}
                            className="font-mono font-bold text-[var(--yellow)] hover:underline cursor-pointer text-left"
                          >
                            {bId}
                          </button>
                          {lineBatches.length > 0 && (
                            <div className="text-[10px] font-mono text-[var(--text-dim)] mt-0.5">
                              Lines: {lineBatches.slice(0, 3).join(', ')}
                              {lineBatches.length > 3 ? ` +${lineBatches.length - 3}` : ''}
                            </div>
                          )}
                        </td>
                        <td data-label="Customer & Items" data-card-role="detail" className="px-3.5 py-2.5">
                          <div className="font-semibold text-[var(--text)]">
                            {txn.factory || 'Walk-in Customer'}
                            {txn.isJobWork ? ' · Job-Work' : ''}
                          </div>
                          <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
                            {txn.itemsSummary}
                            {txn.sizes ? ` · ${txn.sizes}` : ''}
                            {txn.colors ? ` · ${txn.colors}` : ''}
                          </div>
                        </td>
                        <td data-label="Amount" data-card-role="metric" className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                          <div className="font-bold text-[var(--text)]">{fmt(txn.total)}</div>
                          <div className="text-[10px] text-[var(--text-dim)]">
                            {(Number(txn.itemCount) || 0).toLocaleString()} pcs
                          </div>
                        </td>
                        <td data-label="Status" data-card-role="metric" className="px-3.5 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5 font-semibold">
                            {txn.paid ? (
                              <span className="text-[var(--green)] inline-flex items-center gap-1">
                                <CheckCircle2 size={12} />
                                <span>Paid</span>
                              </span>
                            ) : (
                              <span className="text-amber-400">Due</span>
                            )}
                            <span className="text-[var(--text-dim)]">·</span>
                            <span className={hasGatePass ? 'text-sky-400' : 'text-[var(--text-dim)]'}>
                              {hasGatePass ? `GP ${txn.gateSequenceNo || 'OK'}` : 'No GP'}
                            </span>
                          </div>
                          {prof && (
                            <div
                              className={`text-[10px] font-mono tabular-nums mt-0.5 ${
                                prof.netProfit >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'
                              }`}
                            >
                              Net {fmt(prof.netProfit)} ({prof.marginPercent.toFixed(1)}%)
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cross-Ledger Entries Section */}
      {sourceFilter !== 'transactions' && (
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-[var(--steel-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[var(--panel-raised)]/50">
            <div className="flex items-center gap-2">
              <Layers size={16} className="text-sky-400 shrink-0" />
              <h2 className="text-sm font-bold text-[var(--text)]">
                Cross-Module Ledger Entries ({filteredLedgerEntries.length})
              </h2>
            </div>
            <span className="text-[11px] text-[var(--text-dim)]">
              Labour, Paint WIP, Raw Material, Customer Khata, Cheques, Returns & Scrap
            </span>
          </div>

          <div className="ledger-scroll-container ledger-card-shell">
            <table className="w-full text-xs text-left ledger-responsive-table">
              <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] font-mono text-[10px] uppercase border-b border-[var(--steel-line)]">
                <tr>
                  <th className="px-3.5 py-2.5">Date & Source</th>
                  <th className="px-3.5 py-2.5">Batch ID</th>
                  <th className="px-3.5 py-2.5">Party & Details</th>
                  <th className="px-3.5 py-2.5 text-right">Debit</th>
                  <th className="px-3.5 py-2.5 text-right">Credit</th>
                  <th className="px-3.5 py-2.5 text-right">Module</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]">
                {filteredLedgerEntries.length === 0 ? (
                  <tr className="ledger-empty-row">
                    <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-dim)]">
                      No cross-ledger entries matched this batch or module filter.
                    </td>
                  </tr>
                ) : (
                  filteredLedgerEntries.map(entry => {
                    const meta = getSourceMeta(entry.source);
                    return (
                      <tr key={entry.id} className="hover:bg-[var(--panel-raised)]/40 transition">
                        <td data-card-role="header-row" data-label="Source" className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5 font-semibold">
                            {getSourceIcon(entry.source)}
                            <span className={meta.colorClass}>{entry.sourceLabel}</span>
                          </div>
                          <div className="text-[11px] text-[var(--text-dim)] mt-0.5">{entry.date}</div>
                        </td>
                        <td data-label="Batch ID" className="px-3.5 py-2.5">
                          <button
                            type="button"
                            onClick={() => setSelectedBatchId(entry.batchId)}
                            className="font-mono font-bold text-[var(--yellow)] hover:underline cursor-pointer text-left"
                          >
                            {entry.batchId}
                          </button>
                          {entry.linkedBatchIds.length > 1 && (
                            <div className="text-[10px] text-[var(--text-dim)] font-mono">
                              +{entry.linkedBatchIds.length - 1} more
                            </div>
                          )}
                        </td>
                        <td data-label="Details" data-card-role="detail" className="px-3.5 py-2.5">
                          <div className="font-semibold text-[var(--text)]">
                            {entry.party}
                            <span className="text-[var(--text-dim)] font-normal"> · {entry.statusTag}</span>
                          </div>
                          <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
                            {entry.summary}
                            {entry.metricsLabel !== '—' ? ` · ${entry.metricsLabel}` : ''}
                          </div>
                        </td>
                        <td data-label="Debit" data-card-role="metric" className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--red)] font-semibold">
                          {entry.debit > 0 ? fmt(entry.debit) : '—'}
                        </td>
                        <td data-label="Credit" data-card-role="metric" className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[var(--green)] font-semibold">
                          {entry.credit > 0 ? fmt(entry.credit) : '—'}
                        </td>
                        <td data-label="Open" className="px-3.5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleJumpToEntryModule(entry)}
                            className="px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px] font-semibold text-[var(--text)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] transition inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <span>Open</span>
                            <ArrowRight size={11} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
