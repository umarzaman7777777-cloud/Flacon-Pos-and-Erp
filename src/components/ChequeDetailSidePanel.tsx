import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  History,
  Layers,
  Package,
  Receipt,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  StickyNote,
  TrendingDown,
  TrendingUp,
  Truck,
  X,
  XCircle
} from 'lucide-react';
import { AppState, ChequeRecord, ChequeStatus } from '../types';
import { dmyToISO, fmt, parseDMY, todayISO } from '../utils/helpers';
import {
  BatchKpiTrendPoint,
  computeBatchKpiTrends,
  resolveChequeDetailContext
} from '../utils/chequeManager';
import { hapticTap } from '../utils/haptics';

interface StatusVisualStyle {
  label: string;
  badgeBg: string;
  rowBg: string;
  cardBg: string;
  calendarCellBg: string;
  calendarPillCls: string;
  dotCls: string;
  textAccent: string;
}

interface ChequeDetailSidePanelProps {
  state: AppState;
  cheque: ChequeRecord | null;
  allCheques: ChequeRecord[];
  filteredCheques: ChequeRecord[];
  activeDateFilter?: string | null;
  onFilterByMaturityDate?: (isoDate: string | null) => void;
  onClose: () => void;
  onSelectCheque: (cheque: ChequeRecord) => void;
  onUpdateStatus: (cheque: ChequeRecord, newStatus: ChequeStatus) => void;
  onSaveBatchNote?: (batchKey: string, note: string) => void;
  onNavigateToView?: (view: any) => void;
  getStatusStyle: (status: ChequeStatus) => StatusVisualStyle;
}

type DetailSectionTab = 'all' | 'history' | 'invoice' | 'batch' | 'calendar';

const normalizeMaturityISO = (raw?: string): string => {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const fromDmy = dmyToISO(trimmed);
  if (fromDmy) return fromDmy;
  const parsed = parseDMY(trimmed);
  if (parsed) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
  }
  return '';
};

const formatCompactAmount = (amount: number): string => {
  if (amount >= 100000) return `${(amount / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (amount >= 1000) return `${Math.round(amount / 1000)}k`;
  return String(Math.round(amount));
};

const formatStatusLabel = (status: ChequeStatus | 'created'): string => {
  if (status === 'created') return 'Created';
  return status.charAt(0).toUpperCase() + status.slice(1);
};

const getAuditBadgeClass = (status: ChequeStatus | 'created'): string => {
  switch (status) {
    case 'cleared':
      return 'bg-emerald-600/35 text-emerald-100 border-emerald-400/65';
    case 'bounced':
      return 'bg-red-600/40 text-red-100 border-red-400/70';
    case 'presented':
      return 'bg-amber-500/30 text-amber-100 border-amber-400/70';
    case 'overdue':
      return 'bg-orange-600/35 text-orange-100 border-orange-400/70';
    case 'pending':
      return 'bg-slate-600/45 text-slate-100 border-slate-400/55';
    case 'created':
    default:
      return 'bg-zinc-800 text-zinc-200 border-zinc-600';
  }
};

export const ChequeDetailSidePanel: React.FC<ChequeDetailSidePanelProps> = ({
  state,
  cheque,
  allCheques,
  filteredCheques,
  activeDateFilter,
  onFilterByMaturityDate,
  onClose,
  onSelectCheque,
  onUpdateStatus,
  onSaveBatchNote,
  onNavigateToView,
  getStatusStyle
}) => {
  const todayStr = todayISO();
  const [todayYear, todayMonth] = todayStr.split('-').map(Number);

  const [activeTab, setActiveTab] = useState<DetailSectionTab>('all');
  const [showCostLines, setShowCostLines] = useState<boolean>(true);
  const [materialDeltaPct, setMaterialDeltaPct] = useState<number>(0);
  const [timelineDeltaDays, setTimelineDeltaDays] = useState<number>(0);
  const [forecastRevenueMode, setForecastRevenueMode] = useState<'received' | 'billed'>('received');
  const [kpiBasisMode, setKpiBasisMode] = useState<'with_cheques' | 'cash_only'>('with_cheques');
  const [inspectedBatchId, setInspectedBatchId] = useState<string | null>(null);
  const [selectedNoteBatchOverride, setSelectedNoteBatchOverride] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => ({
    year: todayYear,
    month: todayMonth - 1
  }));

  useEffect(() => {
    setActiveTab('all');
    setShowCostLines(true);
    setMaterialDeltaPct(0);
    setTimelineDeltaDays(0);
    setForecastRevenueMode('received');
    setKpiBasisMode('with_cheques');
    setInspectedBatchId(null);
    setSelectedNoteBatchOverride(null);
    setCalendarMonth({ year: todayYear, month: todayMonth - 1 });
  }, [cheque?.id, todayYear, todayMonth]);

  useEffect(() => {
    if (!cheque) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cheque, onClose]);

  const context = useMemo(() => {
    if (!cheque) return null;
    return resolveChequeDetailContext(state, cheque);
  }, [state, cheque]);

  const batchKpi = useMemo(
    () => computeBatchKpiTrends(state, cheque, allCheques, kpiBasisMode),
    [state, cheque, allCheques, kpiBasisMode]
  );

  const activeKpiPoint: BatchKpiTrendPoint | null = useMemo(() => {
    if (batchKpi.points.length === 0) return null;
    if (inspectedBatchId) {
      const matched = batchKpi.points.find(p => p.batchId === inspectedBatchId);
      if (matched) return matched;
    }
    return batchKpi.selectedBatchPoint || batchKpi.points[batchKpi.points.length - 1];
  }, [batchKpi, inspectedBatchId]);

  const sparklineChart = useMemo(() => {
    const pts = batchKpi.points;
    const width = 380;
    const height = 126;
    const padLeft = 22;
    const padRight = 22;
    const padTop = 16;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    if (pts.length === 0) {
      return {
        width,
        height,
        padLeft,
        padRight,
        padTop,
        padBottom,
        zeroY: padTop + plotH,
        showZeroLine: false,
        projectedPath: '',
        actualPath: '',
        actualAreaPath: '',
        nodes: [] as Array<{
          point: BatchKpiTrendPoint;
          x: number;
          projY: number;
          actY: number;
          index: number;
        }>
      };
    }

    const allValues = pts.flatMap(p => [p.projectedProfit, p.actualProfit, 0]);
    let minVal = Math.min(...allValues);
    let maxVal = Math.max(...allValues);
    if (maxVal === minVal) {
      maxVal += 1000;
      minVal -= 1000;
    }
    const span = maxVal - minVal;
    const yFor = (val: number) =>
      Number((padTop + ((maxVal - val) / span) * plotH).toFixed(2));

    const zeroY = yFor(0);
    const showZeroLine = minVal < 0 && maxVal > 0;

    const nodes = pts.map((point, index) => {
      const x =
        pts.length === 1
          ? Number((padLeft + plotW / 2).toFixed(2))
          : Number((padLeft + (index / (pts.length - 1)) * plotW).toFixed(2));
      return {
        point,
        x,
        projY: yFor(point.projectedProfit),
        actY: yFor(point.actualProfit),
        index
      };
    });

    const projectedPath =
      nodes.length >= 2
        ? nodes.map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x} ${n.projY}`).join(' ')
        : '';
    const actualPath =
      nodes.length >= 2
        ? nodes.map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x} ${n.actY}`).join(' ')
        : '';

    const baselineY = Math.min(padTop + plotH, Math.max(padTop, zeroY));
    const actualAreaPath =
      nodes.length >= 2
        ? `${actualPath} L ${nodes[nodes.length - 1].x} ${baselineY} L ${nodes[0].x} ${baselineY} Z`
        : '';

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      zeroY,
      showZeroLine,
      projectedPath,
      actualPath,
      actualAreaPath,
      nodes
    };
  }, [batchKpi.points]);

  const activeNoteBatchKey = useMemo(() => {
    if (!cheque) return '';
    if (context && context.batchIds.length > 0) {
      if (selectedNoteBatchOverride && context.batchIds.includes(selectedNoteBatchOverride)) {
        return selectedNoteBatchOverride;
      }
      return context.batchIds[0];
    }
    return `cheque:${cheque.id}`;
  }, [cheque, context, selectedNoteBatchOverride]);

  const persistedBatchNoteEntry = activeNoteBatchKey ? state.batchNotes?.[activeNoteBatchKey] : undefined;
  const legacyTxnBatchNote = useMemo(() => {
    if (!context || !activeNoteBatchKey || activeNoteBatchKey.startsWith('cheque:')) return '';
    const batchMeta = context.batchMetadataList.find(m => m.batchId === activeNoteBatchKey);
    const txnWithNote = batchMeta?.linkedTransactions.find(t => Boolean(t.batchNotes?.trim()));
    return txnWithNote?.batchNotes?.trim() || '';
  }, [context, activeNoteBatchKey]);

  const savedBatchNoteText = persistedBatchNoteEntry?.note ?? legacyTxnBatchNote;

  useEffect(() => {
    setNoteDraft(savedBatchNoteText);
  }, [cheque?.id, activeNoteBatchKey, savedBatchNoteText]);

  useEffect(() => {
    if (!activeNoteBatchKey || !onSaveBatchNote) return;
    if (noteDraft === savedBatchNoteText) return;
    const timer = window.setTimeout(() => {
      onSaveBatchNote(activeNoteBatchKey, noteDraft);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [noteDraft, savedBatchNoteText, activeNoteBatchKey, onSaveBatchNote]);

  const maturityCalendar = useMemo(() => {
    const monthNames = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December'
    ];
    const monthNamesShort = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec'
    ];

    const pad = (n: number) => String(n).padStart(2, '0');
    const { year, month } = calendarMonth;
    const isCurrentCalendarMonth = year === todayYear && month === todayMonth - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDowMondayStart = (new Date(year, month, 1).getDay() + 6) % 7;

    const upcomingByDate = new Map<string, ChequeRecord[]>();
    const allByDate = new Map<string, ChequeRecord[]>();
    const otherUpcomingMonthsMap = new Map<
      string,
      { year: number; month: number; label: string; count: number }
    >();

    let currentMonthUpcomingTotalCount = 0;

    (allCheques || []).forEach(c => {
      const iso = normalizeMaturityISO(c.chequeDate);
      if (!iso) return;

      const allArr = allByDate.get(iso) || [];
      allArr.push(c);
      allByDate.set(iso, allArr);

      const isUpcomingStatus =
        c.status === 'pending' || c.status === 'presented' || (c.status === 'overdue' && iso >= todayStr);
      if (iso >= todayStr && isUpcomingStatus) {
        const upArr = upcomingByDate.get(iso) || [];
        upArr.push(c);
        upcomingByDate.set(iso, upArr);

        const [cy, cm] = iso.split('-').map(Number);
        if (cy === todayYear && cm === todayMonth) {
          currentMonthUpcomingTotalCount += 1;
        }
        const mKey = `${cy}-${cm - 1}`;
        if (!(cy === year && cm - 1 === month)) {
          const existing = otherUpcomingMonthsMap.get(mKey) || {
            year: cy,
            month: cm - 1,
            label: `${monthNamesShort[cm - 1]} ${cy}`,
            count: 0
          };
          existing.count += 1;
          otherUpcomingMonthsMap.set(mKey, existing);
        }
      }
    });

    const selectedChequeDueISO = cheque ? normalizeMaturityISO(cheque.chequeDate) : '';

    const cells: Array<{
      day: number;
      isoDate: string;
      isToday: boolean;
      isPast: boolean;
      isSelectedChequeDay: boolean;
      upcomingCheques: ChequeRecord[];
      allDayCheques: ChequeRecord[];
      upcomingAmount: number;
      hasUrgent: boolean;
      hasPresented: boolean;
    }> = [];

    const upcomingScheduleList: Array<{
      isoDate: string;
      day: number;
      daysLeft: number;
      cheques: ChequeRecord[];
      totalAmount: number;
      hasUrgent: boolean;
    }> = [];

    let monthUpcomingCount = 0;
    let monthUpcomingAmount = 0;

    const [ty, tm, td] = todayStr.split('-').map(Number);
    const todayDateObj = new Date(ty, tm - 1, td);

    for (let day = 1; day <= daysInMonth; day++) {
      const isoDate = `${year}-${pad(month + 1)}-${pad(day)}`;
      const isToday = isoDate === todayStr;
      const isPast = isoDate < todayStr;
      const upcomingCheques = upcomingByDate.get(isoDate) || [];
      const allDayCheques = allByDate.get(isoDate) || [];
      const upcomingAmount = upcomingCheques.reduce((s, ch) => s + ch.amount, 0);

      const cellDateObj = new Date(year, month, day);
      const daysLeft = Math.round(
        (cellDateObj.getTime() - todayDateObj.getTime()) / (1000 * 60 * 60 * 24)
      );
      const hasUrgent = upcomingCheques.length > 0 && daysLeft >= 0 && daysLeft <= 3;

      if (upcomingCheques.length > 0) {
        monthUpcomingCount += upcomingCheques.length;
        monthUpcomingAmount += upcomingAmount;
        upcomingScheduleList.push({
          isoDate,
          day,
          daysLeft,
          cheques: upcomingCheques,
          totalAmount: upcomingAmount,
          hasUrgent
        });
      }

      cells.push({
        day,
        isoDate,
        isToday,
        isPast,
        isSelectedChequeDay: Boolean(selectedChequeDueISO && selectedChequeDueISO === isoDate),
        upcomingCheques,
        allDayCheques,
        upcomingAmount,
        hasUrgent,
        hasPresented: upcomingCheques.some(ch => ch.status === 'presented')
      });
    }

    return {
      monthTitle: `${monthNames[month]} ${year}`,
      monthShortLabel: `${monthNamesShort[month]} ${year}`,
      isCurrentCalendarMonth,
      firstDowMondayStart,
      cells,
      monthUpcomingCount,
      monthUpcomingAmount,
      currentMonthUpcomingTotalCount,
      upcomingScheduleList,
      otherUpcomingMonths: Array.from(otherUpcomingMonthsMap.values()).sort(
        (a, b) => a.year - b.year || a.month - b.month
      )
    };
  }, [allCheques, calendarMonth, cheque, todayMonth, todayStr, todayYear]);

  const forecaster = useMemo(() => {
    if (!cheque || !context) return null;

    const batchProf = context.batchProfitability;
    const hasLinkedInvoices = batchProf.hasInvoices;

    // Extract live M.S. Steel Pipe rate from rawSuppliers ledger (fallback 290/kg)
    let baseSteelRate = 290;
    (state.rawSuppliers || []).forEach(sup => {
      (sup.entries || []).forEach(entry => {
        if (entry.isReversal || entry.isReturn || !entry.stockName) return;
        const nameLower = entry.stockName.toLowerCase();
        if (nameLower.includes('steel pipe') || nameLower.includes('heavy pipe')) {
          if (entry.rate && entry.rate > 0) {
            baseSteelRate = entry.rate;
          } else if (entry.credit > 0 && entry.weightIn && entry.weightIn > 0) {
            baseSteelRate = Math.round(entry.credit / entry.weightIn);
          }
        }
      });
    });

    const adjustedSteelRate = Math.round(baseSteelRate * (1 + materialDeltaPct / 100));

    // Determine revenue & baseline cost anchors
    const activeRevenueMode: 'received' | 'billed' =
      hasLinkedInvoices && forecastRevenueMode === 'received' && batchProf.totalReceived === 0 && batchProf.invoiceBilledTotal > 0
        ? 'billed'
        : forecastRevenueMode;

    const baseRevenue = hasLinkedInvoices
      ? activeRevenueMode === 'billed'
        ? batchProf.invoiceBilledTotal
        : batchProf.totalReceived
      : cheque.amount;

    const baseCost = hasLinkedInvoices
      ? batchProf.projectedCost
      : Math.round(cheque.amount * 0.78);

    // Derive share of cost driven by raw materials vs conversion/overhead
    const matchedProj = context.batchMetadataList.find(m => m.relatedProject)?.relatedProject;
    let materialShare = 0.9;
    if (matchedProj && matchedProj.totalProductionCost > 0) {
      materialShare = Math.min(
        0.98,
        Math.max(0.4, matchedProj.totalMaterialCost / matchedProj.totalProductionCost)
      );
    } else if (hasLinkedInvoices && batchProf.itemBreakdown.length > 0) {
      const hasJobWork = batchProf.itemBreakdown.some(l => l.isJobWork);
      materialShare = hasJobWork ? 0.58 : 0.92;
    }

    const baseMaterialCost = Number((baseCost * materialShare).toFixed(2));
    const baselineCycleDays = hasLinkedInvoices
      ? Math.max(3, Math.min(12, Math.ceil((batchProf.totalUnits || 50) / 30)))
      : 7;

    const materialCostImpact = Number(((baseMaterialCost * materialDeltaPct) / 100).toFixed(2));

    // Compressing timeline adds rush overtime/power (~1.8%/day); delays add holding/idle carry (~0.8%/day)
    let timelineCostImpact = 0;
    if (timelineDeltaDays < 0) {
      timelineCostImpact = Number(
        (Math.abs(timelineDeltaDays) * Math.max(450, baseCost * 0.018)).toFixed(2)
      );
    } else if (timelineDeltaDays > 0) {
      timelineCostImpact = Number(
        (timelineDeltaDays * Math.max(250, baseCost * 0.008)).toFixed(2)
      );
    }

    const simulatedCost = Number(Math.max(0, baseCost + materialCostImpact + timelineCostImpact).toFixed(2));
    const baselineProfit = Number((baseRevenue - baseCost).toFixed(2));
    const simulatedProfit = Number((baseRevenue - simulatedCost).toFixed(2));
    const profitVariance = Number((simulatedProfit - baselineProfit).toFixed(2));

    const baselineMarginPct =
      baseRevenue > 0 ? Number(((baselineProfit / baseRevenue) * 100).toFixed(1)) : null;
    const simulatedMarginPct =
      baseRevenue > 0 ? Number(((simulatedProfit / baseRevenue) * 100).toFixed(1)) : null;

    const simulatedCycleDays = Math.max(1, baselineCycleDays + timelineDeltaDays);
    const maturityBufferDays = cheque.daysRemaining - timelineDeltaDays;

    const scaleMax = Math.max(1, baseRevenue, baseCost, simulatedCost);
    const baseCostBarPct = Math.min(100, Math.round((baseCost / scaleMax) * 100));
    const simCostBarPct = Math.min(100, Math.round((simulatedCost / scaleMax) * 100));
    const revenueBarPct = Math.min(100, Math.round((baseRevenue / scaleMax) * 100));

    return {
      hasLinkedInvoices,
      activeRevenueMode,
      baseSteelRate,
      adjustedSteelRate,
      baseRevenue,
      baseCost,
      baseMaterialCost,
      materialCostImpact,
      timelineCostImpact,
      simulatedCost,
      baselineProfit,
      simulatedProfit,
      profitVariance,
      baselineMarginPct,
      simulatedMarginPct,
      baselineCycleDays,
      simulatedCycleDays,
      maturityBufferDays,
      baseCostBarPct,
      simCostBarPct,
      revenueBarPct
    };
  }, [cheque, context, state.rawSuppliers, materialDeltaPct, timelineDeltaDays, forecastRevenueMode]);

  if (!cheque || !context || !forecaster) return null;

  const statusStyle = getStatusStyle(cheque.status);
  const currentIndex = filteredCheques.findIndex(c => c.id === cheque.id);
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < filteredCheques.length - 1;

  const isPresented = cheque.status === 'presented';
  const isCleared = cheque.status === 'cleared';
  const isBounced = cheque.status === 'bounced';
  const isOverdue = cheque.status === 'overdue';
  const isEndorsed = cheque.chequeType === 'endorsed_to_supplier';

  const routeTypeLabel = isEndorsed
    ? '3rd-Party Endorsed'
    : cheque.chequeType === 'company_issued'
    ? 'Company Issued'
    : 'Customer Receipt';

  const directInvoicesCount = context.invoiceReferences.filter(inv => inv.isDirectMatch).length;
  const bp = context.batchProfitability;
  const isBatchProfitPositive = bp.netProfit >= 0;
  const cashCoveragePct =
    bp.projectedCost > 0
      ? Math.min(100, Math.round((bp.cashAndClearedReceived / bp.projectedCost) * 100))
      : bp.cashAndClearedReceived > 0
      ? 100
      : 0;
  const pendingCoveragePct =
    bp.projectedCost > 0
      ? Math.min(
          Math.max(0, 100 - cashCoveragePct),
          Math.round((bp.pendingChequeAmount / bp.projectedCost) * 100)
        )
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
      onClick={onClose}
      role="presentation"
    >
      <aside
        aria-label="Cheque Detail Side Panel"
        className="relative w-full sm:w-[470px] lg:w-[540px] h-full bg-[var(--panel)] border-l border-[var(--steel-line)] shadow-2xl flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Sticky Panel Header */}
        <header className="px-4 py-3.5 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/80 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-black text-lg text-[var(--yellow)] tabular-nums">
                  #{cheque.chequeNo}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-bold uppercase ${statusStyle.badgeBg}`}
                >
                  {isCleared && <CheckCircle2 size={12} />}
                  {isPresented && <Clock size={12} />}
                  {isBounced && <XCircle size={12} />}
                  {isOverdue && <AlertTriangle size={12} />}
                  {cheque.status === 'pending' && <Clock size={12} />}
                  <span>{statusStyle.label}</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-zinc-400 mt-1 flex-wrap">
                <span className="text-zinc-200 font-medium">{cheque.bankName || 'Bank Cheque'}</span>
                <span aria-hidden="true">·</span>
                <span>{routeTypeLabel}</span>
                {cheque.isCrossLinked && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-300 font-medium">Cross-Linked</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {currentIndex >= 0 && (
                <div className="inline-flex items-center gap-1 mr-1 font-mono text-[11px] text-zinc-400">
                  <button
                    type="button"
                    disabled={!hasPrev}
                    onClick={() => {
                      if (hasPrev) {
                        hapticTap();
                        onSelectCheque(filteredCheques[currentIndex - 1]);
                      }
                    }}
                    title="Previous Cheque"
                    className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-zinc-300 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span className="px-1.5 tabular-nums whitespace-nowrap">
                    {currentIndex + 1}/{filteredCheques.length}
                  </span>
                  <button
                    type="button"
                    disabled={!hasNext}
                    onClick={() => {
                      if (hasNext) {
                        hapticTap();
                        onSelectCheque(filteredCheques[currentIndex + 1]);
                      }
                    }}
                    title="Next Cheque"
                    className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-zinc-300 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Close side panel"
                className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-zinc-400 hover:text-white transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Key Financial & Maturity Figures */}
          <div className="grid grid-cols-3 gap-2 pt-1 font-mono">
            <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
              <span className="text-[10px] text-zinc-400 block">Amount (PKR)</span>
              <span className="text-sm font-bold text-[var(--text)] tabular-nums">
                {fmt(cheque.amount)}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
              <span className="text-[10px] text-zinc-400 block">Maturity Date</span>
              <span className="text-xs font-bold text-[var(--text)] tabular-nums block">
                {cheque.chequeDate}
              </span>
              <span className={`text-[10px] font-sans ${statusStyle.textAccent}`}>
                {isCleared
                  ? 'Settled'
                  : isBounced
                  ? 'Dishonoured'
                  : cheque.daysRemaining < 0
                  ? `${Math.abs(cheque.daysRemaining)}d overdue`
                  : cheque.daysRemaining === 0
                  ? 'Due today'
                  : `In ${cheque.daysRemaining}d`}
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
              <span className="text-[10px] text-zinc-400 block">Issue Date</span>
              <span className="text-xs font-bold text-zinc-200 tabular-nums block">
                {cheque.issueDate || '—'}
              </span>
              <span className="text-[10px] font-sans text-zinc-400 truncate block">
                {cheque.isCrossLinked ? '2-Ledger Link' : 'Single Ledger'}
              </span>
            </div>
          </div>

          {/* Segmented Section Tabs */}
          <div className="flex sm:grid sm:grid-cols-5 items-center gap-1 p-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[11px] font-mono overflow-x-auto no-scrollbar">
            {[
              { id: 'all', label: 'All View' },
              { id: 'history', label: `History (${context.historyTimeline.length})` },
              { id: 'invoice', label: `Invoice (${context.invoiceReferences.length})` },
              { id: 'batch', label: `Batch (${context.batchIds.length})` },
              { id: 'calendar', label: `Calendar (${maturityCalendar.currentMonthUpcomingTotalCount})` }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticTap();
                  setActiveTab(tab.id as DetailSectionTab);
                }}
                className={`py-1.5 px-2.5 sm:px-1.5 rounded-md font-bold text-center transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-amber-500 text-black'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </header>

        {/* Scrollable Detail Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
          {/* Party Flow & Cross-Ledger Status (Shown in All View) */}
          {activeTab === 'all' && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-sky-400" />
                  <span>Party Flow & Ledger Protection</span>
                </h3>
                {cheque.reversalApplied && (
                  <span className="text-[10px] font-mono font-bold text-red-300">
                    Auto-Reversal Posted
                  </span>
                )}
              </div>

              <div className="p-3 rounded-xl bg-[var(--panel-raised)]/70 border border-[var(--steel-line)] space-y-2.5">
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <div>
                    <span className="text-[10px] text-zinc-400 block">From (Payer)</span>
                    <span className="font-semibold text-emerald-300">{cheque.payerParty}</span>
                  </div>
                  <ArrowRight size={14} className="text-zinc-500 shrink-0" />
                  {isEndorsed && (
                    <>
                      <div>
                        <span className="text-[10px] text-zinc-400 block">Via</span>
                        <span className="font-mono text-zinc-200">Falcon</span>
                      </div>
                      <ArrowRight size={14} className="text-zinc-500 shrink-0" />
                    </>
                  )}
                  <div>
                    <span className="text-[10px] text-zinc-400 block">To (Payee)</span>
                    <span className="font-semibold text-sky-300">{cheque.payeeParty}</span>
                  </div>
                </div>

                {cheque.notes && (
                  <div className="pt-2 border-t border-[var(--steel-line)]/70 text-[11px] text-zinc-300 leading-relaxed">
                    <span className="text-zinc-400 font-medium">Memo: </span>
                    {cheque.notes}
                  </div>
                )}

                {context.sourceVouchers.length > 0 && (
                  <div className="pt-2 border-t border-[var(--steel-line)]/70 space-y-1.5">
                    <div className="text-[10px] font-mono uppercase text-zinc-400">
                      Source Ledger Vouchers ({context.sourceVouchers.length})
                    </div>
                    {context.sourceVouchers.map(v => (
                      <div
                        key={`${v.ledgerType}_${v.entryId}`}
                        className="flex items-start justify-between gap-2 text-[11px] py-1 border-b border-[var(--steel-line)]/40 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-200 truncate">
                            {v.ledgerType}: {v.ledgerName}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-400 tabular-nums">
                            {v.date}
                            {v.time ? ` · ${v.time}` : ''} · Voucher {v.entryId}
                            {v.accountNumber ? ` · A/C ${v.accountNumber}` : ''}
                          </div>
                        </div>
                        <div className="font-mono font-bold text-right shrink-0 tabular-nums text-zinc-200">
                          {v.credit > 0 ? `+Cr ${fmt(v.credit)}` : `Dr ${fmt(v.debit)}`}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* BATCH PROFITABILITY: TOTAL RECEIVED VS. PROJECTED COST */}
          {(activeTab === 'all' || activeTab === 'batch') && (
            <section className="space-y-2.5" id="cheque-sidepanel-profitability">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1.5 gap-2">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  {bp.hasInvoices && !isBatchProfitPositive ? (
                    <TrendingDown size={14} className="text-rose-400" />
                  ) : (
                    <TrendingUp size={14} className="text-emerald-400" />
                  )}
                  <span>Batch Profitability</span>
                </h3>
                <span className="text-[10px] font-mono text-zinc-400 tabular-nums truncate">
                  {bp.hasInvoices
                    ? `${bp.scopeLabel} · ${bp.invoiceCount} inv · ${bp.totalUnits} pcs`
                    : 'No Linked Invoices'}
                </span>
              </div>

              {!bp.hasInvoices ? (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)]/50 border border-[var(--steel-line)] text-center space-y-1">
                  <div className="text-xs font-semibold text-zinc-300">
                    No Linked Invoice Items for Costing
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed max-w-xs mx-auto">
                    Tag this cheque with an Order ID or Batch ID to compare total customer receipts
                    against projected BOM &amp; workshop production costs.
                  </p>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)]/70 border border-[var(--steel-line)] space-y-3">
                  {bp.scopeType === 'customer_fallback' && (
                    <div className="text-[10px] font-sans text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                      Estimated from recent orders for {cheque.payerParty} (no explicit Order or
                      Batch ID was tagged on this voucher).
                    </div>
                  )}

                  {/* Top 3 Core Figures: Total Received vs Projected Cost = Net Profit */}
                  <div className="grid grid-cols-3 gap-2 font-mono">
                    <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                      <span className="text-[10px] font-sans text-zinc-400 block">
                        Total Received
                      </span>
                      <span className="text-sm font-bold text-sky-300 tabular-nums block mt-0.5">
                        {fmt(bp.totalReceived)}
                      </span>
                      <span className="text-[10px] text-zinc-400 tabular-nums block mt-0.5">
                        {bp.collectionRatePercent !== null
                          ? `${bp.collectionRatePercent}% of billed`
                          : 'No billing'}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                      <span className="text-[10px] font-sans text-zinc-400 block">
                        Projected Cost
                      </span>
                      <span className="text-sm font-bold text-[var(--text)] tabular-nums block mt-0.5">
                        {fmt(bp.projectedCost)}
                      </span>
                      <span className="text-[10px] text-zinc-400 tabular-nums block mt-0.5">
                        {bp.totalUnits} pcs BOM
                      </span>
                    </div>

                    <div
                      className={`p-2.5 rounded-lg bg-[var(--panel)] border ${
                        isBatchProfitPositive
                          ? 'border-emerald-500/40'
                          : 'border-rose-500/45'
                      }`}
                    >
                      <span className="text-[10px] font-sans text-zinc-400 block">
                        {isBatchProfitPositive ? 'Batch Profit' : 'Cost Gap'}
                      </span>
                      <span
                        className={`text-sm font-bold tabular-nums block mt-0.5 ${
                          isBatchProfitPositive ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {bp.netProfit > 0 ? '+' : ''}
                        {fmt(bp.netProfit)}
                      </span>
                      <span
                        className={`text-[10px] tabular-nums block mt-0.5 ${
                          isBatchProfitPositive ? 'text-emerald-300/80' : 'text-rose-300/80'
                        }`}
                      >
                        {bp.profitMarginPercent !== null
                          ? `${bp.profitMarginPercent > 0 ? '+' : ''}${bp.profitMarginPercent}% margin`
                          : 'Awaiting receipt'}
                      </span>
                    </div>
                  </div>

                  {/* Cost Recovery Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                      <span className="text-zinc-400">
                        Projected Cost Recovery:{' '}
                        <strong
                          className={
                            bp.costCoveragePercent !== null && bp.costCoveragePercent >= 100
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                          }
                        >
                          {bp.costCoveragePercent !== null ? `${bp.costCoveragePercent}%` : '—'}
                        </strong>
                      </span>
                      <span className="text-zinc-400">
                        Billed Margin:{' '}
                        <strong className="text-zinc-200">
                          {bp.projectedProfitOnBilled > 0 ? '+' : ''}
                          {fmt(bp.projectedProfitOnBilled)}
                        </strong>
                      </span>
                    </div>

                    <div className="h-2 rounded-full bg-[var(--panel)] border border-[var(--steel-line)] overflow-hidden">
                      <svg
                        viewBox="0 0 100 8"
                        preserveAspectRatio="none"
                        className="w-full h-full block"
                        role="img"
                        aria-label={`Projected cost recovery ${bp.costCoveragePercent ?? 0}%`}
                      >
                        {cashCoveragePct > 0 && (
                          <rect
                            x="0"
                            y="0"
                            width={cashCoveragePct}
                            height="8"
                            className="fill-emerald-500"
                          >
                            <title>{`Cash & Cleared: ${fmt(bp.cashAndClearedReceived)}`}</title>
                          </rect>
                        )}
                        {pendingCoveragePct > 0 && (
                          <rect
                            x={cashCoveragePct}
                            y="0"
                            width={pendingCoveragePct}
                            height="8"
                            className="fill-amber-400"
                          >
                            <title>{`In-Transit Cheques: ${fmt(bp.pendingChequeAmount)}`}</title>
                          </rect>
                        )}
                      </svg>
                    </div>
                  </div>

                  {/* Receipt & Billing Breakdown Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[var(--steel-line)]/60 font-mono text-[10px] tabular-nums">
                    <div>
                      <span className="text-zinc-400 font-sans block">Cash &amp; Cleared</span>
                      <span className="font-bold text-emerald-300">
                        {fmt(bp.cashAndClearedReceived)}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400 font-sans block">Pending Cheques</span>
                      <span className="font-bold text-amber-300">
                        {fmt(bp.pendingChequeAmount)}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400 font-sans block">Invoice Billed</span>
                      <span className="font-bold text-zinc-200">
                        {fmt(bp.invoiceBilledTotal)}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400 font-sans block">
                        {bp.bouncedChequeAmount > 0 ? 'Bounced Excluded' : 'Cash Net Profit'}
                      </span>
                      {bp.bouncedChequeAmount > 0 ? (
                        <span className="font-bold text-rose-400">
                          {fmt(bp.bouncedChequeAmount)}
                        </span>
                      ) : (
                        <span
                          className={`font-bold ${
                            bp.realizedCashProfit >= 0 ? 'text-emerald-300' : 'text-zinc-300'
                          }`}
                        >
                          {bp.realizedCashProfit > 0 ? '+' : ''}
                          {fmt(bp.realizedCashProfit)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Per-Item Costing Breakdown */}
                  {bp.itemBreakdown.length > 0 && (
                    <div className="pt-2 border-t border-[var(--steel-line)]/60 space-y-2">
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap();
                          setShowCostLines(prev => !prev);
                        }}
                        className="w-full flex items-center justify-between text-[11px] font-mono text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <span>
                          Underlying Invoice Items Costing ({bp.itemBreakdown.length})
                        </span>
                        {showCostLines ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>

                      {showCostLines && (
                        <div className="space-y-1.5">
                          {bp.itemBreakdown.map(line => (
                            <div
                              key={line.key}
                              className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]/75 flex items-start justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-zinc-200 truncate">
                                  {line.itemName}
                                  {line.size ? ` (${line.size})` : ''}
                                </div>
                                <div className="text-[10px] font-mono text-zinc-400 tabular-nums mt-0.5">
                                  #{line.txnId} · {line.qty} pcs · {line.costBasis}
                                  {line.isJobWork ? ' (Customer Pipe)' : ''}
                                </div>
                              </div>

                              <div className="text-right font-mono shrink-0 tabular-nums">
                                <div className="font-bold text-zinc-200">
                                  Cost {fmt(line.projectedTotalCost)}
                                </div>
                                <div className="text-[10px] text-zinc-400">
                                  {fmt(line.projectedUnitCost)}/pc vs {fmt(line.sellRate)}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* BATCH KPI DASHBOARD: BATCH-TO-BATCH PROJECTED VS ACTUAL EFFICIENCY SPARKLINE */}
          {(activeTab === 'all' || activeTab === 'batch') && (
            <section className="space-y-2.5" id="cheque-sidepanel-batch-kpi-dashboard">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1.5 gap-2 flex-wrap">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Activity size={14} className="text-sky-400" />
                  <span>Batch KPI Dashboard</span>
                </h3>
                <div className="inline-flex p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] font-mono">
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setKpiBasisMode('with_cheques');
                    }}
                    className={`px-2 py-0.5 rounded-md font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      kpiBasisMode === 'with_cheques'
                        ? 'bg-amber-500 text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Incl. Cheques
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setKpiBasisMode('cash_only');
                    }}
                    className={`px-2 py-0.5 rounded-md font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      kpiBasisMode === 'cash_only'
                        ? 'bg-amber-500 text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Cash Cleared
                  </button>
                </div>
              </div>

              {batchKpi.points.length === 0 ? (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)]/50 border border-[var(--steel-line)] text-center space-y-1">
                  <div className="text-xs font-semibold text-zinc-300">
                    No Production Batches Recorded Yet
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed max-w-xs mx-auto">
                    Complete sales orders with batch tags to track projected vs actual efficiency
                    trends across batches.
                  </p>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)]/70 border border-[var(--steel-line)] space-y-3">
                  {/* Top 3 Efficiency & Profitability KPIs */}
                  <div className="grid grid-cols-3 gap-2 font-mono">
                    <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                      <span className="text-[10px] font-sans text-zinc-400 block">
                        Batch Efficiency
                      </span>
                      <span
                        className={`text-sm font-bold tabular-nums block mt-0.5 ${
                          batchKpi.avgEfficiencyPct !== null && batchKpi.avgEfficiencyPct >= 85
                            ? 'text-emerald-400'
                            : batchKpi.avgEfficiencyPct !== null && batchKpi.avgEfficiencyPct >= 40
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {batchKpi.avgEfficiencyPct !== null ? `${batchKpi.avgEfficiencyPct}%` : '—'}
                      </span>
                      <span className="text-[10px] text-zinc-400 tabular-nums block mt-0.5 truncate">
                        {batchKpi.efficiencyDeltaTrendPct !== null
                          ? `${batchKpi.efficiencyDeltaTrendPct > 0 ? '+' : ''}${batchKpi.efficiencyDeltaTrendPct}% vs prev`
                          : `${batchKpi.totalBatches} batch tracked`}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                      <span className="text-[10px] font-sans text-zinc-400 block">
                        Projected Profit
                      </span>
                      <span className="text-sm font-bold text-sky-300 tabular-nums block mt-0.5">
                        {batchKpi.totalProjectedProfit > 0 ? '+' : ''}
                        {fmt(batchKpi.totalProjectedProfit)}
                      </span>
                      <span className="text-[10px] text-zinc-400 tabular-nums block mt-0.5 truncate">
                        Billed − BOM Cost
                      </span>
                    </div>

                    <div
                      className={`p-2.5 rounded-lg bg-[var(--panel)] border ${
                        batchKpi.totalActualProfit >= 0
                          ? 'border-emerald-500/40'
                          : 'border-rose-500/45'
                      }`}
                    >
                      <span className="text-[10px] font-sans text-zinc-400 block">
                        Actual Profit
                      </span>
                      <span
                        className={`text-sm font-bold tabular-nums block mt-0.5 ${
                          batchKpi.totalActualProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {batchKpi.totalActualProfit > 0 ? '+' : ''}
                        {fmt(batchKpi.totalActualProfit)}
                      </span>
                      <span
                        className={`text-[10px] tabular-nums block mt-0.5 truncate ${
                          batchKpi.overallVariance >= 0 ? 'text-emerald-300/80' : 'text-amber-300/90'
                        }`}
                      >
                        Δ {batchKpi.overallVariance > 0 ? '+' : ''}
                        {fmt(batchKpi.overallVariance)}
                      </span>
                    </div>
                  </div>

                  {/* Sparkline Legend & Chart Frame */}
                  <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] font-mono">
                      <div className="flex items-center gap-3 text-zinc-300">
                        <span className="inline-flex items-center gap-1.5">
                          <svg width="16" height="4" aria-hidden="true">
                            <line
                              x1="0"
                              y1="2"
                              x2="16"
                              y2="2"
                              stroke="#38bdf8"
                              strokeWidth="2"
                              strokeDasharray="3 2"
                            />
                          </svg>
                          <span>Projected</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <svg width="16" height="4" aria-hidden="true">
                            <line
                              x1="0"
                              y1="2"
                              x2="16"
                              y2="2"
                              stroke="#10b981"
                              strokeWidth="2.2"
                            />
                          </svg>
                          <span>Actual</span>
                        </span>
                      </div>
                      <span className="text-zinc-400 tabular-nums">
                        {batchKpi.totalBatches} batch{batchKpi.totalBatches === 1 ? '' : 'es'} chronological
                      </span>
                    </div>

                    <svg
                      viewBox={`0 0 ${sparklineChart.width} ${sparklineChart.height}`}
                      className="w-full h-[126px] block overflow-visible"
                      role="img"
                      aria-label="Batch-to-batch projected versus actual profitability sparkline chart"
                    >
                      <defs>
                        <linearGradient id="batchKpiActualFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity="0.26" />
                          <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>

                      {/* Horizontal Rs 0 reference hairline when actual dips negative */}
                      {sparklineChart.showZeroLine && (
                        <g>
                          <line
                            x1={sparklineChart.padLeft - 6}
                            y1={sparklineChart.zeroY}
                            x2={sparklineChart.width - sparklineChart.padRight + 6}
                            y2={sparklineChart.zeroY}
                            stroke="#52525b"
                            strokeWidth="1"
                            strokeDasharray="2 3"
                          />
                          <text
                            x={sparklineChart.padLeft - 8}
                            y={sparklineChart.zeroY + 3}
                            textAnchor="end"
                            className="fill-zinc-500 text-[8px] font-mono"
                          >
                            0
                          </text>
                        </g>
                      )}

                      {/* Single-batch horizontal reference comparison when only 1 batch exists */}
                      {sparklineChart.nodes.length === 1 && (
                        <>
                          <line
                            x1={sparklineChart.padLeft + 16}
                            y1={sparklineChart.nodes[0].projY}
                            x2={sparklineChart.width - sparklineChart.padRight - 16}
                            y2={sparklineChart.nodes[0].projY}
                            stroke="#38bdf8"
                            strokeWidth="1.75"
                            strokeDasharray="4 3"
                          />
                          <line
                            x1={sparklineChart.padLeft + 16}
                            y1={sparklineChart.nodes[0].actY}
                            x2={sparklineChart.width - sparklineChart.padRight - 16}
                            y2={sparklineChart.nodes[0].actY}
                            stroke={
                              sparklineChart.nodes[0].point.actualProfit >= 0 ? '#10b981' : '#f43f5e'
                            }
                            strokeWidth="2.2"
                          />
                        </>
                      )}

                      {/* Multi-batch sparkline paths */}
                      {sparklineChart.nodes.length >= 2 && (
                        <>
                          <path
                            d={sparklineChart.actualAreaPath}
                            fill="url(#batchKpiActualFill)"
                          />
                          <path
                            d={sparklineChart.projectedPath}
                            fill="none"
                            stroke="#38bdf8"
                            strokeWidth="1.75"
                            strokeDasharray="4 3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d={sparklineChart.actualPath}
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="2.25"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </>
                      )}

                      {/* Interactive Batch Nodes */}
                      {sparklineChart.nodes.map(node => {
                        const isInspected = activeKpiPoint?.batchId === node.point.batchId;
                        const isNegativeActual = node.point.actualProfit < 0;

                        return (
                          <g
                            key={node.point.batchId}
                            className="cursor-pointer"
                            onClick={() => {
                              hapticTap();
                              setInspectedBatchId(node.point.batchId);
                            }}
                            onMouseEnter={() => setInspectedBatchId(node.point.batchId)}
                          >
                            <title>
                              {`${node.point.batchId} (${node.point.earliestDateLabel}) — Projected: ${fmt(
                                node.point.projectedProfit
                              )} | Actual: ${fmt(node.point.actualProfit)} | Efficiency: ${
                                node.point.efficiencyPct !== null
                                  ? `${node.point.efficiencyPct}%`
                                  : '—'
                              }`}
                            </title>

                            {/* Vertical active hairline */}
                            {isInspected && (
                              <line
                                x1={node.x}
                                y1={sparklineChart.padTop - 4}
                                x2={node.x}
                                y2={sparklineChart.height - sparklineChart.padBottom + 2}
                                stroke="#f59e0b"
                                strokeOpacity="0.45"
                                strokeWidth="1"
                                strokeDasharray="2 2"
                              />
                            )}

                            {/* Projected vertex */}
                            <circle
                              cx={node.x}
                              cy={node.projY}
                              r={isInspected ? 4 : 3}
                              fill="#0f172a"
                              stroke="#38bdf8"
                              strokeWidth="1.75"
                            />

                            {/* Halo ring for inspected / selected batch */}
                            {isInspected && (
                              <circle
                                cx={node.x}
                                cy={node.actY}
                                r={7.5}
                                fill="none"
                                stroke={node.point.isSelectedChequeBatch ? '#f59e0b' : '#10b981'}
                                strokeOpacity="0.55"
                                strokeWidth="1.5"
                              />
                            )}

                            {/* Actual vertex */}
                            <circle
                              cx={node.x}
                              cy={node.actY}
                              r={isInspected ? 4.5 : 3.5}
                              fill={isNegativeActual ? '#f43f5e' : '#10b981'}
                              stroke="#09090b"
                              strokeWidth="1.5"
                            />

                            {/* X-axis compact batch label */}
                            <text
                              x={node.x}
                              y={sparklineChart.height - 8}
                              textAnchor="middle"
                              className={`text-[9px] font-mono ${
                                isInspected
                                  ? 'fill-amber-300 font-bold'
                                  : node.point.isSelectedChequeBatch
                                  ? 'fill-sky-300 font-semibold'
                                  : 'fill-zinc-400'
                              }`}
                            >
                              {node.point.displayLabel}
                            </text>

                            {/* Invisible touch/click column target */}
                            <rect
                              x={node.x - 18}
                              y={0}
                              width={36}
                              height={sparklineChart.height}
                              fill="transparent"
                            />
                          </g>
                        );
                      })}
                    </svg>

                    {!batchKpi.hasMultipleBatches && (
                      <div className="text-[10px] font-sans text-zinc-400 text-center">
                        Showing baseline comparison for 1 batch — new sales batches automatically extend the trendline.
                      </div>
                    )}
                  </div>

                  {/* Inspected Batch Readout & Selector Strip */}
                  {activeKpiPoint && (
                    <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-mono text-[11px]">
                            <span className="font-bold text-amber-300 truncate">
                              {activeKpiPoint.batchId}
                            </span>
                            {activeKpiPoint.isSelectedChequeBatch && (
                              <span className="text-[10px] font-sans text-sky-300 font-semibold whitespace-nowrap">
                                · Current Cheque Batch
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-400 tabular-nums mt-0.5">
                            {activeKpiPoint.earliestDateLabel} · {activeKpiPoint.invoiceCount} inv ·{' '}
                            {activeKpiPoint.totalUnits} pcs ·{' '}
                            {activeKpiPoint.collectionRatePercent !== null
                              ? `${activeKpiPoint.collectionRatePercent}% collected`
                              : '0% collected'}
                          </div>
                        </div>

                        {activeKpiPoint.primaryChequeId &&
                          activeKpiPoint.primaryChequeId !== cheque.id && (
                            <button
                              type="button"
                              onClick={() => {
                                const target = allCheques.find(
                                  c => c.id === activeKpiPoint.primaryChequeId
                                );
                                if (target) {
                                  hapticTap();
                                  onSelectCheque(target);
                                }
                              }}
                              className="px-2 py-1 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-amber-400 text-[10px] font-mono font-bold text-amber-300 transition cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Inspect Cheque
                            </button>
                          )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5 border-t border-[var(--steel-line)]/50 font-mono text-[10px] tabular-nums">
                        <div>
                          <span className="text-zinc-400 font-sans block">Projected</span>
                          <span className="font-bold text-sky-300">
                            {activeKpiPoint.projectedProfit > 0 ? '+' : ''}
                            {fmt(activeKpiPoint.projectedProfit)}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 font-sans block">Actual</span>
                          <span
                            className={`font-bold ${
                              activeKpiPoint.actualProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {activeKpiPoint.actualProfit > 0 ? '+' : ''}
                            {fmt(activeKpiPoint.actualProfit)}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 font-sans block">Efficiency</span>
                          <span
                            className={`font-bold ${
                              activeKpiPoint.efficiencyPct !== null &&
                              activeKpiPoint.efficiencyPct >= 85
                                ? 'text-emerald-300'
                                : activeKpiPoint.efficiencyPct !== null &&
                                  activeKpiPoint.efficiencyPct >= 40
                                ? 'text-amber-300'
                                : 'text-rose-300'
                            }`}
                          >
                            {activeKpiPoint.efficiencyPct !== null
                              ? `${activeKpiPoint.efficiencyPct}%`
                              : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-400 font-sans block">Variance</span>
                          <span
                            className={`font-bold ${
                              activeKpiPoint.profitVariance >= 0 ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                          >
                            {activeKpiPoint.profitVariance > 0 ? '+' : ''}
                            {fmt(activeKpiPoint.profitVariance)}
                          </span>
                        </div>
                      </div>

                      {batchKpi.points.length > 1 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto pt-1.5 border-t border-[var(--steel-line)]/40 font-mono text-[10px]">
                          {batchKpi.points.map(pt => {
                            const isActive = activeKpiPoint.batchId === pt.batchId;
                            return (
                              <button
                                key={pt.batchId}
                                type="button"
                                onClick={() => {
                                  hapticTap();
                                  setInspectedBatchId(pt.batchId);
                                }}
                                className={`px-2 py-1 rounded border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                                  isActive
                                    ? 'bg-amber-500 text-black border-amber-400 font-bold'
                                    : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-zinc-300 hover:border-amber-400/60'
                                }`}
                              >
                                {pt.displayLabel}{' '}
                                {pt.efficiencyPct !== null ? `(${pt.efficiencyPct}%)` : ''}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* BATCH PROFITABILITY FORECASTER: RAW MATERIAL & TIMELINE SIMULATION */}
          {(activeTab === 'all' || activeTab === 'batch') && (
            <section className="space-y-2.5" id="cheque-sidepanel-profitability-forecaster">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1.5 gap-2">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <SlidersHorizontal size={14} className="text-amber-400" />
                  <span>Batch Profitability Forecaster</span>
                </h3>
                <div className="flex items-center gap-2">
                  {(materialDeltaPct !== 0 || timelineDeltaDays !== 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setMaterialDeltaPct(0);
                        setTimelineDeltaDays(0);
                      }}
                      className="text-[10px] font-mono text-amber-300 hover:text-amber-200 font-bold cursor-pointer whitespace-nowrap"
                    >
                      Reset Scenario
                    </button>
                  )}
                  <span className="text-[10px] font-mono text-zinc-400 tabular-nums whitespace-nowrap">
                    {forecaster.hasLinkedInvoices ? 'Live BOM Basis' : 'Cheque Amount Basis'}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)]/70 border border-[var(--steel-line)] space-y-3.5">
                {!forecaster.hasLinkedInvoices && (
                  <div className="text-[10px] font-sans text-zinc-300 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5">
                    Simulating against cheque value ({fmt(cheque.amount)}) with standard 78% cost
                    ratio because no invoice or batch BOM is linked yet.
                  </div>
                )}

                {forecaster.hasLinkedInvoices && (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] font-mono text-zinc-400">
                      Simulate Revenue Against:
                    </span>
                    <div className="inline-flex p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] font-mono">
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap();
                          setForecastRevenueMode('received');
                        }}
                        className={`px-2 py-1 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                          forecaster.activeRevenueMode === 'received'
                            ? 'bg-amber-500 text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Received ({fmt(bp.totalReceived)})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap();
                          setForecastRevenueMode('billed');
                        }}
                        className={`px-2 py-1 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                          forecaster.activeRevenueMode === 'billed'
                            ? 'bg-amber-500 text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Billed ({fmt(bp.invoiceBilledTotal)})
                      </button>
                    </div>
                  </div>
                )}

                {/* Forecast KPI Output Strip */}
                <div className="grid grid-cols-3 gap-2 font-mono">
                  <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <span className="text-[10px] font-sans text-zinc-400 block">
                      Forecast Cost
                    </span>
                    <span className="text-sm font-bold text-[var(--text)] tabular-nums block mt-0.5">
                      {fmt(forecaster.simulatedCost)}
                    </span>
                    <span className="text-[10px] text-zinc-400 tabular-nums block mt-0.5">
                      Base {fmt(forecaster.baseCost)}
                    </span>
                  </div>

                  <div
                    className={`p-2.5 rounded-lg bg-[var(--panel)] border ${
                      forecaster.simulatedProfit >= 0
                        ? 'border-emerald-500/40'
                        : 'border-rose-500/45'
                    }`}
                  >
                    <span className="text-[10px] font-sans text-zinc-400 block">
                      Forecast Profit
                    </span>
                    <span
                      className={`text-sm font-bold tabular-nums block mt-0.5 ${
                        forecaster.simulatedProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {forecaster.simulatedProfit > 0 ? '+' : ''}
                      {fmt(forecaster.simulatedProfit)}
                    </span>
                    <span className="text-[10px] text-zinc-400 tabular-nums block mt-0.5">
                      {forecaster.simulatedMarginPct !== null
                        ? `${forecaster.simulatedMarginPct > 0 ? '+' : ''}${forecaster.simulatedMarginPct}% margin`
                        : 'No revenue'}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                    <span className="text-[10px] font-sans text-zinc-400 block">
                      Scenario Δ
                    </span>
                    <span
                      className={`text-sm font-bold tabular-nums block mt-0.5 ${
                        forecaster.profitVariance > 0
                          ? 'text-emerald-400'
                          : forecaster.profitVariance < 0
                          ? 'text-rose-400'
                          : 'text-zinc-300'
                      }`}
                    >
                      {forecaster.profitVariance > 0 ? '+' : ''}
                      {fmt(forecaster.profitVariance)}
                    </span>
                    <span className="text-[10px] text-zinc-400 tabular-nums block mt-0.5">
                      {forecaster.simulatedCycleDays}d cycle
                    </span>
                  </div>
                </div>

                {/* Slider 1: Raw Material Cost Sensitivity */}
                <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <label
                      htmlFor="forecaster-material-slider"
                      className="font-sans font-semibold text-zinc-200"
                    >
                      Raw Material Cost Shift
                    </label>
                    <span
                      className={`font-bold tabular-nums ${
                        materialDeltaPct > 0
                          ? 'text-rose-300'
                          : materialDeltaPct < 0
                          ? 'text-emerald-300'
                          : 'text-zinc-300'
                      }`}
                    >
                      {materialDeltaPct > 0 ? '+' : ''}
                      {materialDeltaPct}% · ~Rs {forecaster.adjustedSteelRate}/kg
                    </span>
                  </div>

                  <input
                    id="forecaster-material-slider"
                    type="range"
                    min={-25}
                    max={40}
                    step={1}
                    value={materialDeltaPct}
                    onChange={e => setMaterialDeltaPct(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                  />

                  <div className="flex items-center justify-between gap-1.5 flex-wrap text-[10px] font-mono">
                    <div className="flex items-center gap-1 flex-wrap">
                      {[
                        { val: -10, label: '-10%' },
                        { val: 0, label: '0%' },
                        { val: 10, label: '+10%' },
                        { val: 20, label: '+20%' }
                      ].map(preset => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => {
                            hapticTap();
                            setMaterialDeltaPct(preset.val);
                          }}
                          className={`px-1.5 py-0.5 rounded border transition cursor-pointer ${
                            materialDeltaPct === preset.val
                              ? 'bg-amber-500 text-black border-amber-400 font-bold'
                              : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-zinc-400 tabular-nums">
                      Impact:{' '}
                      <strong
                        className={
                          forecaster.materialCostImpact > 0
                            ? 'text-rose-300'
                            : forecaster.materialCostImpact < 0
                            ? 'text-emerald-300'
                            : 'text-zinc-300'
                        }
                      >
                        {forecaster.materialCostImpact > 0 ? '+' : ''}
                        {fmt(forecaster.materialCostImpact)}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Slider 2: Manufacturing Timeline Shift */}
                <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <label
                      htmlFor="forecaster-timeline-slider"
                      className="font-sans font-semibold text-zinc-200"
                    >
                      Manufacturing Timeline
                    </label>
                    <span
                      className={`font-bold tabular-nums ${
                        timelineDeltaDays > 0
                          ? 'text-amber-300'
                          : timelineDeltaDays < 0
                          ? 'text-sky-300'
                          : 'text-zinc-300'
                      }`}
                    >
                      {timelineDeltaDays === 0
                        ? `${forecaster.baselineCycleDays}d Planned`
                        : timelineDeltaDays < 0
                        ? `${forecaster.simulatedCycleDays}d (${Math.abs(timelineDeltaDays)}d Rush)`
                        : `${forecaster.simulatedCycleDays}d (+${timelineDeltaDays}d Delay)`}
                    </span>
                  </div>

                  <input
                    id="forecaster-timeline-slider"
                    type="range"
                    min={-5}
                    max={10}
                    step={1}
                    value={timelineDeltaDays}
                    onChange={e => setTimelineDeltaDays(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                  />

                  <div className="flex items-center justify-between gap-1.5 flex-wrap text-[10px] font-mono">
                    <div className="flex items-center gap-1 flex-wrap">
                      {[
                        { val: -3, label: '-3d Rush' },
                        { val: 0, label: '0d Base' },
                        { val: 3, label: '+3d Delay' },
                        { val: 7, label: '+7d Delay' }
                      ].map(preset => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => {
                            hapticTap();
                            setTimelineDeltaDays(preset.val);
                          }}
                          className={`px-1.5 py-0.5 rounded border transition cursor-pointer ${
                            timelineDeltaDays === preset.val
                              ? 'bg-amber-500 text-black border-amber-400 font-bold'
                              : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-zinc-400 tabular-nums">
                      {timelineDeltaDays < 0 ? 'Overtime:' : 'Hold Cost:'}{' '}
                      <strong
                        className={
                          forecaster.timelineCostImpact > 0 ? 'text-rose-300' : 'text-zinc-300'
                        }
                      >
                        {forecaster.timelineCostImpact > 0 ? '+' : ''}
                        {fmt(forecaster.timelineCostImpact)}
                      </strong>
                    </span>
                  </div>

                  <div className="pt-1 border-t border-[var(--steel-line)]/50 flex items-center justify-between text-[10px] font-mono tabular-nums">
                    <span className="text-zinc-400">Cheque Maturity Buffer:</span>
                    <span
                      className={
                        forecaster.maturityBufferDays < 0
                          ? 'text-rose-300 font-bold'
                          : forecaster.maturityBufferDays <= 2
                          ? 'text-amber-300 font-semibold'
                          : 'text-emerald-300 font-semibold'
                      }
                    >
                      {cheque.status === 'cleared'
                        ? 'Cheque already cleared'
                        : forecaster.maturityBufferDays < 0
                        ? `Slips past maturity by ${Math.abs(forecaster.maturityBufferDays)}d`
                        : forecaster.maturityBufferDays === 0
                        ? 'Completes on maturity day'
                        : `${forecaster.maturityBufferDays}d before maturity`}
                    </span>
                  </div>
                </div>

                {/* SVG Baseline vs Forecasted Cost Bar Comparison */}
                <div className="space-y-1.5 font-mono text-[10px] tabular-nums">
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Revenue Cap: {fmt(forecaster.baseRevenue)}</span>
                    <span>
                      Forecast Cost vs Base:{' '}
                      <strong className="text-zinc-200">
                        {fmt(forecaster.simulatedCost)} / {fmt(forecaster.baseCost)}
                      </strong>
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="w-12 text-zinc-400 shrink-0">Base</span>
                      <svg
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                        className="flex-1 h-1.5 rounded-full overflow-hidden bg-zinc-800/80"
                        role="img"
                        aria-label={`Baseline cost ${fmt(forecaster.baseCost)}`}
                      >
                        <rect
                          x="0"
                          y="0"
                          width={forecaster.baseCostBarPct}
                          height="6"
                          className="fill-zinc-400"
                        />
                      </svg>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-12 text-amber-300 shrink-0">Forecast</span>
                      <svg
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                        className="flex-1 h-1.5 rounded-full overflow-hidden bg-zinc-800/80"
                        role="img"
                        aria-label={`Forecasted cost ${fmt(forecaster.simulatedCost)}`}
                      >
                        <rect
                          x="0"
                          y="0"
                          width={forecaster.simCostBarPct}
                          height="6"
                          className={
                            forecaster.simulatedProfit >= 0 ? 'fill-emerald-400' : 'fill-rose-500'
                          }
                        />
                      </svg>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* BATCH NOTES: PERSISTED ANNOTATIONS & REMINDERS ALONGSIDE PROFITABILITY */}
          {(activeTab === 'all' || activeTab === 'batch') && (
            <section className="space-y-2.5" id="cheque-sidepanel-batch-notes">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1.5 gap-2">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <StickyNote size={14} className="text-amber-400" />
                  <span>Batch Notes</span>
                </h3>
                <span className="text-[10px] font-mono text-zinc-400 tabular-nums truncate">
                  {context.batchIds.length > 0
                    ? activeNoteBatchKey
                    : `Cheque #${cheque.chequeNo} Context`}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)]/70 border border-[var(--steel-line)] space-y-2.5">
                {context.batchIds.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-mono">
                    <span className="text-zinc-400">Batch:</span>
                    {context.batchIds.map(bId => {
                      const isActive = bId === activeNoteBatchKey;
                      return (
                        <button
                          key={bId}
                          type="button"
                          onClick={() => {
                            hapticTap();
                            if (activeNoteBatchKey && noteDraft !== savedBatchNoteText) {
                              onSaveBatchNote?.(activeNoteBatchKey, noteDraft);
                            }
                            setSelectedNoteBatchOverride(bId);
                          }}
                          className={`px-2 py-0.5 rounded border transition cursor-pointer ${
                            isActive
                              ? 'bg-amber-500 text-black border-amber-400 font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-zinc-300 hover:border-amber-400/60'
                          }`}
                        >
                          {bId}
                        </button>
                      );
                    })}
                  </div>
                )}

                <label htmlFor="batch-notes-textarea" className="sr-only">
                  Batch Notes and Reminders
                </label>
                <textarea
                  id="batch-notes-textarea"
                  rows={3}
                  value={noteDraft}
                  onChange={e => setNoteDraft(e.target.value)}
                  onBlur={() => {
                    if (activeNoteBatchKey && noteDraft !== savedBatchNoteText) {
                      onSaveBatchNote?.(activeNoteBatchKey, noteDraft);
                    }
                  }}
                  placeholder={
                    context.batchIds.length > 0
                      ? `Add reminders, steel rate notes, or collection follow-ups for ${activeNoteBatchKey}...`
                      : `Add informal annotations or collection reminders for cheque #${cheque.chequeNo}...`
                  }
                  className="w-full rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] focus:border-amber-400 focus:outline-hidden p-2.5 text-xs text-[var(--text)] placeholder-zinc-500 leading-relaxed resize-y"
                />

                <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] font-mono">
                  <span className="text-zinc-400 tabular-nums">
                    {noteDraft !== savedBatchNoteText ? (
                      <span className="text-amber-300 font-semibold">Unsaved changes…</span>
                    ) : persistedBatchNoteEntry?.updatedAt ? (
                      `Saved · ${new Date(persistedBatchNoteEntry.updatedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}`
                    ) : savedBatchNoteText ? (
                      'Synced from order note'
                    ) : (
                      'Persists across sessions & linked batch cheques'
                    )}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {noteDraft.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap();
                          setNoteDraft('');
                          if (activeNoteBatchKey) {
                            onSaveBatchNote?.(activeNoteBatchKey, '');
                          }
                        }}
                        className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition cursor-pointer whitespace-nowrap"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={noteDraft === savedBatchNoteText}
                      onClick={() => {
                        hapticTap();
                        if (activeNoteBatchKey) {
                          onSaveBatchNote?.(activeNoteBatchKey, noteDraft);
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500 hover:text-black disabled:opacity-40 disabled:cursor-not-allowed font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      Save Note
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* SECTION 1: AGGREGATED CHEQUE HISTORY TIMELINE */}
          {(activeTab === 'all' || activeTab === 'history') && (
            <section className="space-y-2.5" id="cheque-sidepanel-history">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1.5">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <History size={14} className="text-amber-400" />
                  <span>Cheque History & Status Audit Trail</span>
                </h3>
                <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                  {context.historyTimeline.length} event{context.historyTimeline.length === 1 ? '' : 's'}
                </span>
              </div>

              {context.historyTimeline.length === 0 ? (
                <div className="p-4 rounded-xl bg-[var(--panel-raised)]/50 border border-[var(--steel-line)] text-center text-zinc-400 text-xs">
                  No status change events recorded for #{cheque.chequeNo} yet.
                </div>
              ) : (
                <ol className="space-y-2">
                  {context.historyTimeline.map((entry, idx) => (
                    <li
                      key={entry.id}
                      className="p-3 rounded-xl bg-[var(--panel-raised)]/65 border border-[var(--steel-line)] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 font-mono text-[11px]">
                          <span
                            className={`px-1.5 py-0.5 rounded border font-semibold ${getAuditBadgeClass(
                              entry.previousStatus
                            )}`}
                          >
                            {formatStatusLabel(entry.previousStatus)}
                          </span>
                          <ArrowRight size={11} className="text-zinc-500" />
                          <span
                            className={`px-1.5 py-0.5 rounded border font-bold ${getAuditBadgeClass(
                              entry.newStatus
                            )}`}
                          >
                            {formatStatusLabel(entry.newStatus)}
                          </span>
                          {idx === 0 && (
                            <span className="text-[10px] text-amber-300 font-semibold ml-1">
                              Latest
                            </span>
                          )}
                        </div>

                        <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
                          {entry.date} · {entry.time}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                        <span>Source: {entry.source || 'Ledger Record'}</span>
                        {entry.isBaselineRecord && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Ledger Baseline</span>
                          </>
                        )}
                      </div>

                      {entry.notes && (
                        <p className="text-[11px] text-zinc-200 leading-relaxed">{entry.notes}</p>
                      )}

                      {entry.reversedParties && entry.reversedParties.length > 0 && (
                        <div className="text-[10px] font-mono text-red-300 pt-1 border-t border-[var(--steel-line)]/50">
                          Auto-Reversed: {entry.reversedParties.join(' · ')}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}

          {/* SECTION 2: ORIGINAL INVOICE REFERENCE & PAYMENT LINKAGE */}
          {(activeTab === 'all' || activeTab === 'invoice') && (
            <section className="space-y-2.5" id="cheque-sidepanel-invoice">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1.5">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Receipt size={14} className="text-emerald-400" />
                  <span>Original Invoice Reference</span>
                </h3>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                    {directInvoicesCount > 0
                      ? `${directInvoicesCount} linked`
                      : `${context.invoiceReferences.length} related`}
                  </span>
                  {onNavigateToView && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateToView('transactions');
                      }}
                      className="text-[10px] font-mono text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Orders</span>
                      <ExternalLink size={10} />
                    </button>
                  )}
                </div>
              </div>

              {context.invoiceReferences.length === 0 ? (
                <div className="p-4 rounded-xl bg-[var(--panel-raised)]/50 border border-[var(--steel-line)] space-y-2 text-center">
                  <FileText size={22} className="mx-auto text-zinc-500" />
                  <div className="text-xs font-semibold text-zinc-300">
                    No Original Sales Invoice Linked
                  </div>
                  <p className="text-[11px] text-zinc-400 max-w-xs mx-auto leading-relaxed">
                    This cheque was entered directly on{' '}
                    <span className="text-zinc-200 font-medium">{cheque.payerParty}</span>'s
                    ledger without referencing a specific Order/Invoice ID or Batch #.
                  </p>
                  {onNavigateToView && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateToView(
                          cheque.chequeType === 'company_issued' ? 'raw_material' : 'factories'
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-amber-300 hover:border-amber-400 text-[11px] font-mono font-bold transition cursor-pointer"
                    >
                      <Building size={12} />
                      <span>
                        Open {cheque.chequeType === 'company_issued' ? 'Supplier' : 'Customer'} Ledger
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {context.invoiceReferences.map(inv => (
                    <div
                      key={inv.txnId}
                      className="p-3 rounded-xl bg-[var(--panel-raised)]/65 border border-[var(--steel-line)] space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap font-mono">
                            <span className="font-bold text-sm text-emerald-300 tabular-nums">
                              Invoice #{inv.txnId}
                            </span>
                            <span
                              className={`text-[10px] font-sans font-medium ${
                                inv.isDirectMatch ? 'text-sky-300' : 'text-zinc-400'
                              }`}
                            >
                              {inv.matchReason}
                            </span>
                          </div>
                          <div className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                            {inv.date} · {inv.time} · {inv.factory}
                          </div>
                        </div>

                        <div className="text-right font-mono shrink-0">
                          <div className="font-bold text-sm text-[var(--text)] tabular-nums">
                            {fmt(inv.total)}
                          </div>
                          <span
                            className={`text-[10px] font-semibold ${
                              inv.paid ? 'text-emerald-400' : 'text-amber-300'
                            }`}
                          >
                            {inv.paid ? 'Paid in Full' : 'Credit / Partial'}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-zinc-200 leading-relaxed pt-1 border-t border-[var(--steel-line)]/50">
                        {inv.itemsSummary}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-[10px] font-mono text-zinc-400 tabular-nums">
                        <span>Qty: {inv.itemCount}</span>
                        {inv.sizes && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Sizes: {inv.sizes}</span>
                          </>
                        )}
                        {inv.colors && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Colors: {inv.colors}</span>
                          </>
                        )}
                        {inv.method && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Method: {inv.method}</span>
                          </>
                        )}
                      </div>

                      {(inv.batchId || inv.trackingNumber || inv.gateSequenceNo || inv.gatePassNo) && (
                        <div className="flex items-center gap-2 flex-wrap text-[10px] font-mono text-zinc-300 pt-1 border-t border-[var(--steel-line)]/40">
                          {inv.batchId && (
                            <span className="inline-flex items-center gap-1 text-amber-300">
                              <Package size={10} />
                              <span>{inv.batchId}</span>
                            </span>
                          )}
                          {inv.trackingNumber && (
                            <span className="inline-flex items-center gap-1 text-sky-300">
                              <Truck size={10} />
                              <span>{inv.trackingNumber}</span>
                            </span>
                          )}
                          {(inv.gateSequenceNo || inv.gatePassNo) && (
                            <span className="text-zinc-300">
                              Gate Pass: {inv.gateSequenceNo || inv.gatePassNo}
                            </span>
                          )}
                        </div>
                      )}

                      {inv.payments.length > 0 && (
                        <div className="pt-1.5 border-t border-[var(--steel-line)]/50 space-y-1">
                          <div className="text-[10px] font-mono text-zinc-400 flex items-center justify-between">
                            <span>Recorded Invoice Payments ({inv.payments.length})</span>
                            <span className="text-emerald-300 tabular-nums">
                              {fmt(inv.totalPaidOnInvoice)} paid
                            </span>
                          </div>
                          {inv.payments.slice(0, 4).map(p => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between text-[10px] font-mono text-zinc-300 tabular-nums"
                            >
                              <span className="truncate pr-2">
                                {p.date} · {p.method}
                                {p.detail ? ` (${p.detail})` : ''}
                              </span>
                              <span className="font-bold text-emerald-300 shrink-0">
                                {fmt(p.amount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* SECTION 3: ASSOCIATED BATCH METADATA */}
          {(activeTab === 'all' || activeTab === 'batch') && (
            <section className="space-y-2.5" id="cheque-sidepanel-batch">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1.5">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Layers size={14} className="text-amber-400" />
                  <span>Associated Batch Metadata</span>
                </h3>
                <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                  {context.batchIds.length} batch{context.batchIds.length === 1 ? '' : 'es'}
                </span>
              </div>

              {/* 3-Day Batch Due Proximity Alert */}
              {context.batchDueAlert.urgencyLevel !== 'none' && (
                <div
                  className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                    context.batchDueAlert.isOverdue
                      ? 'bg-orange-950/35 border-orange-500/50 text-orange-100'
                      : 'bg-amber-500/12 border-amber-400/50 text-amber-100'
                  }`}
                >
                  <AlertTriangle size={15} className="text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      Batch Maturity Watch · {context.batchDueAlert.label}
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      {context.batchDueAlert.isOverdue
                        ? 'This cheque has crossed maturity date. Confirm bank clearance or log bounce reversal.'
                        : 'Due within the 3-day proximity window. Verify funds or bank presentation status.'}
                    </p>
                  </div>
                </div>
              )}

              {context.batchMetadataList.length === 0 ? (
                <div className="p-4 rounded-xl bg-[var(--panel-raised)]/50 border border-[var(--steel-line)] space-y-1.5 text-center">
                  <Package size={22} className="mx-auto text-zinc-500" />
                  <div className="text-xs font-semibold text-zinc-300">
                    No Production Batch ID Assigned
                  </div>
                  <p className="text-[11px] text-zinc-400 max-w-xs mx-auto leading-relaxed">
                    Endorsements or orders tagged with a Batch ID (e.g.{' '}
                    <span className="font-mono text-zinc-300">BATCH-202611-0001</span>) display
                    full batch exposure, linked shipments, and sibling cheques here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {context.batchMetadataList.map(meta => (
                    <div
                      key={meta.batchId}
                      className="p-3.5 rounded-xl bg-[var(--panel-raised)]/65 border border-[var(--steel-line)] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 font-mono">
                            <Package size={13} className="text-amber-400 shrink-0" />
                            <span className="font-bold text-sm text-amber-300">{meta.batchId}</span>
                          </div>
                          {meta.trackingNumbers.length > 0 && (
                            <div className="text-[10px] font-mono text-sky-300 mt-0.5 flex items-center gap-1 flex-wrap">
                              <Truck size={11} className="shrink-0" />
                              <span>Tracking: {meta.trackingNumbers.join(', ')}</span>
                            </div>
                          )}
                        </div>

                        {meta.batchSummary && (
                          <div className="text-right font-mono text-[10px]">
                            <span className="font-bold text-zinc-200 tabular-nums block">
                              {fmt(meta.batchSummary.totalAmount)} total
                            </span>
                            <span className="text-zinc-400">
                              {meta.batchSummary.chequeCount} cheque
                              {meta.batchSummary.chequeCount === 1 ? '' : 's'} ·{' '}
                              {meta.batchSummary.alertLabel}
                            </span>
                          </div>
                        )}
                      </div>

                      {meta.batchSummary && (
                        <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-[var(--steel-line)]/50 font-mono text-[10px] tabular-nums">
                          <div>
                            <span className="text-zinc-400 block">Active Cheques</span>
                            <span className="font-bold text-zinc-200">
                              {meta.batchSummary.activeCount} / {meta.batchSummary.chequeCount}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-400 block">Earliest Due</span>
                            <span className="font-bold text-zinc-200">
                              {meta.batchSummary.earliestDueDate || '—'}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-400 block">Overdue Count</span>
                            <span
                              className={`font-bold ${
                                meta.batchSummary.overdueCount > 0
                                  ? 'text-orange-400'
                                  : 'text-emerald-400'
                              }`}
                            >
                              {meta.batchSummary.overdueCount}
                            </span>
                          </div>
                        </div>
                      )}

                      {meta.linkedTransactions.length > 0 && (
                        <div className="pt-2 border-t border-[var(--steel-line)]/50 space-y-1">
                          <div className="text-[10px] font-mono uppercase text-zinc-400">
                            Production Orders in Batch ({meta.linkedTransactions.length})
                          </div>
                          {meta.linkedTransactions.map(t => (
                            <div
                              key={t.id}
                              className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-[var(--steel-line)]/35 last:border-b-0"
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-semibold text-zinc-200 truncate">
                                  Order #{t.id} · {t.factory || 'Workshop Order'}
                                </div>
                                <div className="text-[10px] text-zinc-400 truncate">
                                  {t.itemsSummary} ({t.itemCount} pcs)
                                </div>
                              </div>
                              <span className="font-mono font-bold text-zinc-200 shrink-0 tabular-nums">
                                {fmt(t.total)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {meta.relatedProject && (
                        <div className="pt-2 border-t border-[var(--steel-line)]/50 space-y-1 text-[11px]">
                          <div className="text-[10px] font-mono uppercase text-zinc-400">
                            Matched Project Costing Spec
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-200 truncate">
                              {meta.relatedProject.projectName}
                            </span>
                            <span className="font-mono text-zinc-300 tabular-nums shrink-0">
                              {meta.relatedProject.rodSize}
                              {meta.relatedProject.gauge ? ` · ${meta.relatedProject.gauge}` : ''} ·{' '}
                              {meta.relatedProject.batchQuantity} pcs
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-zinc-400 tabular-nums">
                            Cost/pc: {fmt(meta.relatedProject.productionCostPerUnit)} · Quoted:{' '}
                            {fmt(meta.relatedProject.quotedPricePerUnit)} · Margin:{' '}
                            {meta.relatedProject.profitMarginPercent.toFixed(1)}%
                          </div>
                        </div>
                      )}

                      {meta.relatedCheques.length > 0 && (
                        <div className="pt-2 border-t border-[var(--steel-line)]/50 space-y-1.5">
                          <div className="text-[10px] font-mono uppercase text-zinc-400">
                            Other Cheques in {meta.batchId} ({meta.relatedCheques.length})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {meta.relatedCheques.map(sib => {
                              const sibStyle = getStatusStyle(sib.status);
                              return (
                                <button
                                  key={sib.id}
                                  type="button"
                                  onClick={() => {
                                    hapticTap();
                                    onSelectCheque(sib);
                                  }}
                                  className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-amber-400 text-[10px] font-mono flex items-center gap-1.5 cursor-pointer transition tabular-nums"
                                >
                                  <span className="font-bold text-amber-300">#{sib.chequeNo}</span>
                                  <span className="text-zinc-300">{fmt(sib.amount)}</span>
                                  <span className={sibStyle.textAccent}>{sibStyle.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* SECTION 4: MATURITY CALENDAR WIDGET (CURRENT MONTH UPCOMING GRID WITH TAP-TO-FILTER) */}
          {(activeTab === 'all' || activeTab === 'calendar') && (
            <section className="space-y-2.5" id="cheque-sidepanel-maturity-calendar">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1.5 gap-2">
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Calendar size={14} className="text-amber-400" />
                  <span>Maturity Calendar</span>
                </h3>
                <span className="text-[10px] font-mono text-zinc-400 tabular-nums whitespace-nowrap">
                  {maturityCalendar.monthUpcomingCount} upcoming · {fmt(maturityCalendar.monthUpcomingAmount)}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)]/70 border border-[var(--steel-line)] space-y-3">
                {/* Month Header & Navigation Controls */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-serif font-bold text-sm text-[var(--text)]">
                      {maturityCalendar.monthTitle}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {maturityCalendar.isCurrentCalendarMonth ? 'Current Month' : 'Scheduled Month'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 font-mono text-[10px]">
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setCalendarMonth(prev => {
                          const d = new Date(prev.year, prev.month - 1, 1);
                          return { year: d.getFullYear(), month: d.getMonth() };
                        });
                      }}
                      aria-label="Previous month"
                      className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-zinc-300 hover:text-white hover:border-amber-400 transition cursor-pointer"
                    >
                      <ChevronLeft size={13} />
                    </button>
                    {!maturityCalendar.isCurrentCalendarMonth && (
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap();
                          setCalendarMonth({ year: todayYear, month: todayMonth - 1 });
                        }}
                        className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-amber-300 hover:bg-amber-500 hover:text-black font-bold transition cursor-pointer whitespace-nowrap"
                      >
                        Today
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setCalendarMonth(prev => {
                          const d = new Date(prev.year, prev.month + 1, 1);
                          return { year: d.getFullYear(), month: d.getMonth() };
                        });
                      }}
                      aria-label="Next month"
                      className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-zinc-300 hover:text-white hover:border-amber-400 transition cursor-pointer"
                    >
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>

                {/* Active Main List Filter Banner */}
                {activeDateFilter && (
                  <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-400/50 flex items-center justify-between gap-2 flex-wrap text-[11px]">
                    <div className="font-mono text-amber-100 tabular-nums">
                      Main list filtered: <strong>{activeDateFilter}</strong> ·{' '}
                      <span>{filteredCheques.length} cheque{filteredCheques.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {onFilterByMaturityDate && (
                        <button
                          type="button"
                          onClick={() => onFilterByMaturityDate(null)}
                          className="px-2 py-1 rounded-md bg-zinc-900/80 border border-[var(--steel-line)] text-zinc-200 hover:text-white font-mono text-[10px] font-bold transition cursor-pointer whitespace-nowrap"
                        >
                          Clear Filter
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap();
                          onClose();
                        }}
                        className="px-2 py-1 rounded-md bg-amber-500 text-black hover:bg-amber-400 font-mono text-[10px] font-bold transition cursor-pointer whitespace-nowrap"
                      >
                        View List
                      </button>
                    </div>
                  </div>
                )}

                {/* Weekday Headers */}
                <div className="grid grid-cols-7 gap-1 text-center font-mono text-[10px] text-zinc-400 font-bold">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(wd => (
                    <div key={wd} className="py-0.5">
                      {wd}
                    </div>
                  ))}
                </div>

                {/* 7-Column Calendar Grid */}
                <div className="grid grid-cols-7 gap-1 font-mono">
                  {Array.from({ length: maturityCalendar.firstDowMondayStart }).map((_, i) => (
                    <div
                      key={`sp_cal_blank_${i}`}
                      className="min-h-[46px] rounded-lg bg-black/15 border border-transparent"
                    />
                  ))}

                  {maturityCalendar.cells.map(cell => {
                    const isFilteredDate = activeDateFilter === cell.isoDate;
                    const hasUpcoming = cell.upcomingCheques.length > 0;
                    const hasAnyCheque = cell.allDayCheques.length > 0;

                    return (
                      <button
                        key={cell.isoDate}
                        type="button"
                        onClick={() => onFilterByMaturityDate?.(cell.isoDate)}
                        title={
                          hasUpcoming
                            ? `${cell.isoDate}: ${cell.upcomingCheques.length} upcoming cheque(s) totaling ${fmt(cell.upcomingAmount)} — Tap to filter list`
                            : hasAnyCheque
                            ? `${cell.isoDate}: ${cell.allDayCheques.length} cheque(s) recorded — Tap to filter list`
                            : `${cell.isoDate}: No cheques maturing — Tap to filter`
                        }
                        className={`min-h-[46px] p-1 rounded-lg border text-left flex flex-col justify-between transition cursor-pointer overflow-hidden ${
                          isFilteredDate
                            ? 'bg-amber-500 text-black border-amber-300 ring-1 ring-amber-300'
                            : hasUpcoming && cell.hasUrgent
                            ? 'bg-amber-500/15 border-amber-400/60 text-amber-100 hover:border-amber-300'
                            : hasUpcoming
                            ? 'bg-sky-500/15 border-sky-400/55 text-sky-100 hover:border-sky-300'
                            : cell.isToday
                            ? 'bg-[var(--panel)] border-amber-400/50 text-zinc-100 hover:border-amber-400'
                            : cell.isPast
                            ? 'bg-[var(--panel)]/50 border-[var(--steel-line)]/60 text-zinc-500 hover:border-zinc-500'
                            : 'bg-[var(--panel)] border-[var(--steel-line)] text-zinc-300 hover:border-zinc-500'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full gap-0.5 leading-none">
                          <span
                            className={`text-[11px] font-bold tabular-nums ${
                              isFilteredDate
                                ? 'text-black'
                                : cell.isToday
                                ? 'text-amber-300 underline decoration-amber-400 underline-offset-2'
                                : ''
                            }`}
                          >
                            {cell.day}
                          </span>
                          {hasUpcoming && (
                            <span
                              className={`text-[9px] font-bold tabular-nums px-1 rounded ${
                                isFilteredDate
                                  ? 'bg-black/20 text-black'
                                  : cell.hasUrgent
                                  ? 'bg-amber-500/25 text-amber-200'
                                  : 'bg-sky-500/25 text-sky-200'
                              }`}
                            >
                              {cell.upcomingCheques.length}
                            </span>
                          )}
                        </div>

                        {hasUpcoming ? (
                          <span
                            className={`text-[9px] font-bold tabular-nums truncate w-full leading-tight ${
                              isFilteredDate
                                ? 'text-black'
                                : cell.hasUrgent
                                ? 'text-amber-300'
                                : 'text-sky-300'
                            }`}
                          >
                            {formatCompactAmount(cell.upcomingAmount)}
                          </span>
                        ) : cell.isSelectedChequeDay ? (
                          <span
                            className={`text-[8px] truncate w-full leading-tight ${
                              isFilteredDate ? 'text-black font-bold' : 'text-zinc-400'
                            }`}
                          >
                            Selected
                          </span>
                        ) : (
                          <span className="text-[8px] text-transparent select-none">.</span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Scannable Upcoming Maturity Dates List (Tap any row to filter main list) */}
                {maturityCalendar.upcomingScheduleList.length > 0 ? (
                  <div className="pt-2 border-t border-[var(--steel-line)]/60 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                      <span>Upcoming Maturities in {maturityCalendar.monthShortLabel}</span>
                      <span>Tap date to filter list</span>
                    </div>
                    <div className="space-y-1">
                      {maturityCalendar.upcomingScheduleList.map(item => {
                        const isFiltered = activeDateFilter === item.isoDate;
                        const countdownText =
                          item.daysLeft === 0
                            ? 'Due today'
                            : item.daysLeft === 1
                            ? '1 day left'
                            : `${item.daysLeft} days left`;

                        return (
                          <button
                            key={item.isoDate}
                            type="button"
                            onClick={() => onFilterByMaturityDate?.(item.isoDate)}
                            className={`w-full px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                              isFiltered
                                ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                                : 'bg-[var(--panel)] border-[var(--steel-line)] text-zinc-200 hover:border-amber-400/60'
                            }`}
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="font-mono font-bold text-[11px] tabular-nums shrink-0 text-amber-300">
                                {item.isoDate}
                              </span>
                              <span className="text-[10px] text-zinc-400 truncate">
                                {item.cheques.length} cheque{item.cheques.length === 1 ? '' : 's'} ·{' '}
                                {countdownText}
                              </span>
                            </div>
                            <span className="font-mono font-bold text-[11px] tabular-nums shrink-0 text-[var(--text)]">
                              {fmt(item.totalAmount)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-[var(--steel-line)]/60 text-center space-y-2 py-1">
                    <div className="text-[11px] text-zinc-400">
                      No upcoming cheque maturity dates remaining in {maturityCalendar.monthTitle}.
                    </div>
                    {maturityCalendar.otherUpcomingMonths.length > 0 && (
                      <div className="flex items-center justify-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono text-zinc-400">Upcoming in:</span>
                        {maturityCalendar.otherUpcomingMonths.map(om => (
                          <button
                            key={`${om.year}_${om.month}`}
                            type="button"
                            onClick={() => {
                              hapticTap();
                              setCalendarMonth({ year: om.year, month: om.month });
                            }}
                            className="px-2 py-1 rounded-md bg-[var(--panel)] border border-[var(--steel-line)] hover:border-amber-400 text-[10px] font-mono text-amber-300 font-bold cursor-pointer transition whitespace-nowrap"
                          >
                            {om.label} ({om.count})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Sticky Bottom Status Actions Footer */}
        <footer className="px-4 py-3 border-t border-[var(--steel-line)] bg-[var(--panel-raised)]/85 flex items-center justify-between gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {!isPresented && !isCleared && !isBounced && (
              <button
                type="button"
                onClick={() => onUpdateStatus(cheque, 'presented')}
                className="px-3 py-1.5 rounded-lg bg-amber-500/25 text-amber-200 border border-amber-500/40 hover:bg-amber-500 hover:text-black font-bold text-xs transition cursor-pointer"
              >
                Present
              </button>
            )}
            {!isCleared && (
              <button
                type="button"
                onClick={() => onUpdateStatus(cheque, 'cleared')}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/25 text-emerald-200 border border-emerald-500/40 hover:bg-emerald-500 hover:text-black font-bold text-xs transition cursor-pointer"
              >
                Clear
              </button>
            )}
            {!isBounced && (
              <button
                type="button"
                onClick={() => onUpdateStatus(cheque, 'bounced')}
                className="px-3 py-1.5 rounded-lg bg-red-500/25 text-red-200 border border-red-500/40 hover:bg-red-600 hover:text-white font-bold text-xs transition cursor-pointer"
              >
                Bounce
              </button>
            )}
            {(isCleared || isBounced || isPresented) && (
              <button
                type="button"
                onClick={() => onUpdateStatus(cheque, 'pending')}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer"
              >
                <RefreshCw size={12} />
                <span>Reset</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-zinc-300 hover:text-white text-xs font-semibold cursor-pointer transition ml-auto"
          >
            Close
          </button>
        </footer>
      </aside>
    </div>
  );
};
