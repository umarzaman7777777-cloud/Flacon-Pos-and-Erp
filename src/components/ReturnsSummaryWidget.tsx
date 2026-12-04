import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell
} from 'recharts';
import {
  RotateCcw,
  ArrowUpRight,
  Clock,
  AlertTriangle,
  Package,
  BarChart3,
  TrendingUp,
  PackageCheck,
  Flame,
  Plus,
  Receipt,
  Calculator,
  Recycle,
  RotateCw
} from 'lucide-react';
import { ProductReturn, Product, Factory, Transaction, ScrapBuyer, AppLanguage } from '../types';
import { fmt, parseDMY } from '../utils/helpers';
import {
  ReturnLifecycleTimeline,
  computeTurnaroundMs,
  formatDurationMs
} from './ReturnLifecycleTimeline';
import { LogReturnModal } from './LogReturnModal';
import { computeAllReturnsNetLossGain, ReturnNetLossGainResult } from '../utils/returnScrapMath';

interface ReturnsSummaryWidgetProps {
  returns: ProductReturn[];
  products?: Product[];
  factories?: Factory[];
  transactions?: Transaction[];
  scrapBuyers?: ScrapBuyer[];
  language: AppLanguage;
  onNavigate: (view: any) => void;
  onLogReturn?: (entry: Omit<ProductReturn, 'id' | 'status'>) => boolean | void;
}

type ChartMetric = 'qty' | 'count';
type ChartKind = 'bar' | 'line';
type ResolutionScope = '30d' | 'all';

const SERIES_COLORS = [
  '#F59E0B', // Amber
  '#EF4444', // Crimson
  '#0EA5E9', // Sky
  '#10B981', // Emerald
  '#8B5CF6', // Violet
  '#64748B'  // Slate (Other)
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toLocalMidnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function toISODateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseReturnDate(raw?: string): Date | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const dt = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    return isNaN(dt.getTime()) ? null : dt;
  }

  const dmy = parseDMY(trimmed);
  if (dmy && !isNaN(dmy.getTime())) {
    return toLocalMidnight(dmy);
  }

  const parsed = new Date(trimmed);
  return isNaN(parsed.getTime()) ? null : toLocalMidnight(parsed);
}

export const ReturnsSummaryWidget: React.FC<ReturnsSummaryWidgetProps> = ({
  returns,
  products = [],
  factories = [],
  transactions = [],
  scrapBuyers = [],
  language,
  onNavigate,
  onLogReturn
}) => {
  const [chartMetric, setChartMetric] = useState<ChartMetric>('qty');
  const [chartKind, setChartKind] = useState<ChartKind>('bar');
  const [resolutionScope, setResolutionScope] = useState<ResolutionScope>('30d');
  const [focusedProduct, setFocusedProduct] = useState<string | null>(null);
  const [showAllTimelines, setShowAllTimelines] = useState(false);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [selectedCalcReturnId, setSelectedCalcReturnId] = useState<string>('');
  const [calcFilter, setCalcFilter] = useState<'all' | 'scrapped' | 'with_activity'>('all');
  const [simProcCostInput, setSimProcCostInput] = useState<string | null>(null);
  const [simScrapInput, setSimScrapInput] = useState<string | null>(null);

  const analytics = useMemo(() => {
    const nowMidnight = toLocalMidnight(new Date());
    const currentYear = nowMidnight.getFullYear();
    const currentMonth = nowMidnight.getMonth();
    const currentMonthLabel = `${SHORT_MONTHS[currentMonth]} ${currentYear}`;
    const startMidnight = new Date(nowMidnight);
    startMidnight.setDate(startMidnight.getDate() - 29);

    // Build 30 consecutive day buckets ending today
    const dayBuckets: Array<{
      dateKey: string;
      label: string;
      fullDate: string;
      totalQty: number;
      totalBatches: number;
      [series: string]: string | number;
    }> = [];
    const bucketByKey = new Map<string, (typeof dayBuckets)[number]>();

    for (let i = 0; i < 30; i++) {
      const d = new Date(startMidnight);
      d.setDate(startMidnight.getDate() + i);
      const key = toISODateKey(d);
      const bucket = {
        dateKey: key,
        label: `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`,
        fullDate: key,
        totalQty: 0,
        totalBatches: 0
      };
      dayBuckets.push(bucket);
      bucketByKey.set(key, bucket);
    }

    const recentReturns: Array<{
      ret: ProductReturn;
      dateKey: string;
      product: string;
      qty: number;
      reason: string;
    }> = [];

    let historicalCount = 0;
    let historicalQty = 0;
    let totalPendingAllTime = 0;
    let allProcessingCost = 0;
    let allProcessingCostBatches = 0;

    let allReworkedQty = 0;
    let allReworkedBatches = 0;
    let allScrappedQty = 0;
    let allScrappedBatches = 0;
    let allTimeScrappedValue = 0;

    let currentMonthScrappedValue = 0;
    let currentMonthScrappedBatches = 0;
    let currentMonthScrappedQty = 0;

    for (const r of returns) {
      const q = Math.max(1, Number(r.qty ?? r.quantity ?? 1) || 1);
      const procCost = Math.max(0, Number(r.estimatedProcessingCost) || 0);
      historicalCount++;
      historicalQty += q;
      if (procCost > 0) {
        allProcessingCost += procCost;
        allProcessingCostBatches++;
      }

      if (r.status === 'pending') {
        totalPendingAllTime++;
      } else if (r.status === 'resolved') {
        if (r.resolution === 'reworked') {
          allReworkedQty += q;
          allReworkedBatches += 1;
        } else if (r.resolution === 'scrapped') {
          allScrappedQty += q;
          allScrappedBatches += 1;
          allTimeScrappedValue += procCost;

          const effectiveScrapDate = parseReturnDate(r.resolvedAt) || parseReturnDate(r.date);
          if (
            effectiveScrapDate &&
            effectiveScrapDate.getFullYear() === currentYear &&
            effectiveScrapDate.getMonth() === currentMonth
          ) {
            currentMonthScrappedValue += procCost;
            currentMonthScrappedBatches += 1;
            currentMonthScrappedQty += q;
          }
        }
      }

      const parsed = parseReturnDate(r.date);
      if (!parsed) continue;
      const key = toISODateKey(parsed);
      if (!bucketByKey.has(key)) continue;

      recentReturns.push({
        ret: r,
        dateKey: key,
        product: (r.productName || r.product || 'Unspecified Product').trim(),
        qty: q,
        reason: (r.reason || 'Unspecified').trim()
      });
    }

    // Aggregate per product over 30 days
    const productTotals = new Map<string, { qty: number; count: number }>();
    const reasonTotals = new Map<string, { qty: number; count: number }>();

    let recentReworkedQty = 0;
    let recentReworkedBatches = 0;
    let recentScrappedQty = 0;
    let recentScrappedBatches = 0;

    for (const item of recentReturns) {
      const prevProd = productTotals.get(item.product) || { qty: 0, count: 0 };
      prevProd.qty += item.qty;
      prevProd.count += 1;
      productTotals.set(item.product, prevProd);

      const prevReason = reasonTotals.get(item.reason) || { qty: 0, count: 0 };
      prevReason.qty += item.qty;
      prevReason.count += 1;
      reasonTotals.set(item.reason, prevReason);

      if (item.ret.status === 'resolved') {
        if (item.ret.resolution === 'reworked') {
          recentReworkedQty += item.qty;
          recentReworkedBatches += 1;
        } else if (item.ret.resolution === 'scrapped') {
          recentScrappedQty += item.qty;
          recentScrappedBatches += 1;
        }
      }
    }

    const rankedProducts = Array.from(productTotals.entries())
      .map(([name, info]) => ({ name, qty: info.qty, count: info.count }))
      .sort((a, b) => (chartMetric === 'qty' ? b.qty - a.qty : b.count - a.count));

    const maxNamed = 5;
    const hasOther = rankedProducts.length > maxNamed;
    const seriesKeys = rankedProducts.slice(0, maxNamed).map(p => p.name);
    if (hasOther) seriesKeys.push('Other Products');

    for (const bucket of dayBuckets) {
      for (const key of seriesKeys) {
        bucket[key] = 0;
      }
    }

    const topSet = new Set(rankedProducts.slice(0, maxNamed).map(p => p.name));

    for (const item of recentReturns) {
      const bucket = bucketByKey.get(item.dateKey);
      if (!bucket) continue;
      const seriesKey = topSet.has(item.product) ? item.product : 'Other Products';
      const increment = chartMetric === 'qty' ? item.qty : 1;
      bucket[seriesKey] = Number(bucket[seriesKey] || 0) + increment;
      bucket.totalQty += item.qty;
      bucket.totalBatches += 1;
    }

    const recentQty = recentReturns.reduce((s, r) => s + r.qty, 0);
    const recentPendingCount = recentReturns.filter(r => r.ret.status === 'pending').length;
    const recentProcessingCost = recentReturns.reduce(
      (s, r) => s + Math.max(0, Number(r.ret.estimatedProcessingCost) || 0),
      0
    );
    const recentProcessingCostBatches = recentReturns.filter(
      r => (Number(r.ret.estimatedProcessingCost) || 0) > 0
    ).length;

    const topProduct = rankedProducts[0] || null;
    const topReason =
      Array.from(reasonTotals.entries())
        .map(([reason, info]) => ({ reason, qty: info.qty, count: info.count }))
        .sort((a, b) => b.count - a.count || b.qty - a.qty)[0] || null;

    return {
      dayBuckets,
      seriesKeys,
      rankedProducts,
      recentReturnsCount: recentReturns.length,
      recentQty,
      recentPendingCount,
      recentProcessingCost,
      recentProcessingCostBatches,
      allProcessingCost,
      allProcessingCostBatches,
      recentReworkedQty,
      recentReworkedBatches,
      recentScrappedQty,
      recentScrappedBatches,
      allReworkedQty,
      allReworkedBatches,
      allScrappedQty,
      allScrappedBatches,
      allTimeScrappedValue,
      currentMonthScrappedValue,
      currentMonthScrappedBatches,
      currentMonthScrappedQty,
      currentMonthLabel,
      topProduct,
      topReason,
      historicalCount,
      historicalQty,
      totalPendingAllTime,
      windowLabel: `${dayBuckets[0]?.label || ''} – ${dayBuckets[dayBuckets.length - 1]?.label || ''}`
    };
  }, [returns, chartMetric]);

  const resolutionStats = useMemo(() => {
    const useAll = resolutionScope === 'all';
    const reworkedQty = useAll ? analytics.allReworkedQty : analytics.recentReworkedQty;
    const reworkedBatches = useAll ? analytics.allReworkedBatches : analytics.recentReworkedBatches;
    const scrappedQty = useAll ? analytics.allScrappedQty : analytics.recentScrappedQty;
    const scrappedBatches = useAll ? analytics.allScrappedBatches : analytics.recentScrappedBatches;

    const totalResolvedQty = reworkedQty + scrappedQty;
    const totalResolvedBatches = reworkedBatches + scrappedBatches;

    const reworkedSharePct =
      totalResolvedQty > 0 ? Math.round((reworkedQty / totalResolvedQty) * 100) : 0;
    const scrappedSharePct = totalResolvedQty > 0 ? 100 - reworkedSharePct : 0;

    const reworkedBatchSharePct =
      totalResolvedBatches > 0 ? Math.round((reworkedBatches / totalResolvedBatches) * 100) : 0;
    const scrappedBatchSharePct =
      totalResolvedBatches > 0 ? 100 - reworkedBatchSharePct : 0;

    const recoveryPct = chartMetric === 'qty' ? reworkedSharePct : reworkedBatchSharePct;

    const chartData = [
      {
        name: 'Reworked',
        fullLabel: 'Reworked & Restocked',
        value: chartMetric === 'qty' ? reworkedQty : reworkedBatches,
        qty: reworkedQty,
        batches: reworkedBatches,
        sharePct: chartMetric === 'qty' ? reworkedSharePct : reworkedBatchSharePct,
        color: '#10B981'
      },
      {
        name: 'Scrapped',
        fullLabel: 'Scrapped / Write-Off',
        value: chartMetric === 'qty' ? scrappedQty : scrappedBatches,
        qty: scrappedQty,
        batches: scrappedBatches,
        sharePct: chartMetric === 'qty' ? scrappedSharePct : scrappedBatchSharePct,
        color: '#EF4444'
      }
    ];

    return {
      reworkedQty,
      reworkedBatches,
      scrappedQty,
      scrappedBatches,
      totalResolvedQty,
      totalResolvedBatches,
      reworkedSharePct,
      scrappedSharePct,
      recoveryPct,
      chartData
    };
  }, [analytics, resolutionScope, chartMetric]);

  const activeSeries = useMemo(() => {
    if (focusedProduct && analytics.seriesKeys.includes(focusedProduct)) {
      return [focusedProduct];
    }
    return analytics.seriesKeys;
  }, [focusedProduct, analytics.seriesKeys]);

  const resolvedTimelineStats = useMemo(() => {
    const resolved = returns
      .filter(r => r.status === 'resolved')
      .sort((a, b) => {
        const ta = a.resolvedAt || a.loggedAt || a.date || '';
        const tb = b.resolvedAt || b.loggedAt || b.date || '';
        return tb.localeCompare(ta);
      });

    const durations = resolved
      .map(r => computeTurnaroundMs(r))
      .filter((d): d is number => d !== null);

    const avgMs =
      durations.length > 0
        ? Math.round(durations.reduce((sum, d) => sum + d, 0) / durations.length)
        : null;

    return {
      items: resolved,
      avgTurnaroundLabel: formatDurationMs(avgMs)
    };
  }, [returns]);

  const netLossGainSummary = useMemo(
    () => computeAllReturnsNetLossGain(returns, scrapBuyers),
    [returns, scrapBuyers]
  );

  const calcFilteredItems = useMemo(() => {
    const sorted = [...netLossGainSummary.items].sort((a, b) => {
      // Prioritize scrapped items with cost/scrap activity first
      const aScore =
        (a.resolution === 'scrapped' ? 4 : 0) +
        (a.recoveredScrapValue > 0 ? 2 : 0) +
        (a.estimatedProcessingCost > 0 ? 1 : 0);
      const bScore =
        (b.resolution === 'scrapped' ? 4 : 0) +
        (b.recoveredScrapValue > 0 ? 2 : 0) +
        (b.estimatedProcessingCost > 0 ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return (b.date || '').localeCompare(a.date || '');
    });

    if (calcFilter === 'scrapped') {
      return sorted.filter(i => i.status === 'resolved' && i.resolution === 'scrapped');
    }
    if (calcFilter === 'with_activity') {
      return sorted.filter(i => i.estimatedProcessingCost > 0 || i.recoveredScrapValue > 0);
    }
    return sorted;
  }, [netLossGainSummary.items, calcFilter]);

  const activeCalcItem: ReturnNetLossGainResult | null = useMemo(() => {
    if (selectedCalcReturnId) {
      const found = netLossGainSummary.byReturnId.get(selectedCalcReturnId);
      if (found) return found;
    }
    return calcFilteredItems[0] || netLossGainSummary.items[0] || null;
  }, [selectedCalcReturnId, netLossGainSummary, calcFilteredItems]);

  const handleSelectCalcItem = (id: string) => {
    setSelectedCalcReturnId(id);
    setSimProcCostInput(null);
    setSimScrapInput(null);
  };

  const activeSimMetrics = useMemo(() => {
    if (!activeCalcItem) {
      return {
        procCost: 0,
        scrapVal: 0,
        netDiff: 0,
        outcome: 'breakeven' as const,
        recoveryPct: 0,
        isSimulated: false
      };
    }
    const isSimProc = simProcCostInput !== null;
    const isSimScrap = simScrapInput !== null;
    const procCost = isSimProc
      ? Math.max(0, Number(simProcCostInput) || 0)
      : activeCalcItem.estimatedProcessingCost;
    const scrapVal = isSimScrap
      ? Math.max(0, Number(simScrapInput) || 0)
      : activeCalcItem.recoveredScrapValue;
    const netDiff = scrapVal - procCost;
    const outcome: 'gain' | 'loss' | 'breakeven' =
      netDiff > 0 ? 'gain' : netDiff < 0 ? 'loss' : 'breakeven';
    const recoveryPct =
      procCost > 0 ? Math.round((scrapVal / procCost) * 100) : scrapVal > 0 ? 100 : 0;

    return {
      procCost,
      scrapVal,
      netDiff,
      outcome,
      recoveryPct,
      isSimulated: isSimProc || isSimScrap
    };
  }, [activeCalcItem, simProcCostInput, simScrapInput]);

  const scrapDisposalRecoveryStats = useMemo(() => {
    const scrappedItems = netLossGainSummary.items.filter(
      i => i.status === 'resolved' && i.resolution === 'scrapped'
    );
    const totalProcCost = netLossGainSummary.totals.scrappedOnlyProcessingCost;
    const totalRecovered = netLossGainSummary.totals.scrappedOnlyRecoveredScrapValue;
    const unrecoveredGap = Math.max(0, totalProcCost - totalRecovered);
    const overallRatioPct =
      totalProcCost > 0
        ? Math.round((totalRecovered / totalProcCost) * 100)
        : totalRecovered > 0
        ? 100
        : 0;

    const chartData = scrappedItems
      .filter(i => i.estimatedProcessingCost > 0 || i.recoveredScrapValue > 0)
      .slice(0, 6)
      .map(i => ({
        returnId: i.returnId,
        label: i.productName.length > 16 ? `${i.productName.slice(0, 14)}…` : i.productName,
        fullName: i.productName,
        procCost: i.estimatedProcessingCost,
        scrapRecovered: i.recoveredScrapValue,
        recoveryPct: i.recoveryPct,
        netDiff: i.netDifference
      }));

    return {
      scrappedCount: scrappedItems.length,
      totalProcCost,
      totalRecovered,
      unrecoveredGap,
      overallRatioPct,
      chartData
    };
  }, [netLossGainSummary]);

  const defectCostRecoveryKpi = useMemo(() => {
    const nowMidnight = toLocalMidnight(new Date());
    const currentYear = nowMidnight.getFullYear();
    const currentMonth = nowMidnight.getMonth();
    const monthLabel = `${SHORT_MONTHS[currentMonth]} ${currentYear}`;

    let scrappedProcCost = 0;
    let recoveredScrapValue = 0;
    let monthScrappedCount = 0;

    for (const r of returns) {
      if (r.status !== 'resolved' || r.resolution !== 'scrapped') continue;
      const effectiveScrapDate = parseReturnDate(r.resolvedAt) || parseReturnDate(r.date);
      if (
        !effectiveScrapDate ||
        effectiveScrapDate.getFullYear() !== currentYear ||
        effectiveScrapDate.getMonth() !== currentMonth
      ) {
        continue;
      }
      monthScrappedCount += 1;
      scrappedProcCost += Math.max(0, Number(r.estimatedProcessingCost) || 0);
      recoveredScrapValue += netLossGainSummary.byReturnId.get(r.id)?.recoveredScrapValue || 0;
    }

    const ratioPct =
      scrappedProcCost > 0
        ? Math.round((recoveredScrapValue / scrappedProcCost) * 1000) / 10
        : recoveredScrapValue > 0
        ? 100
        : 0;

    const formattedPct = `${Number.isInteger(ratioPct) ? ratioPct : ratioPct.toFixed(1)}%`;

    return {
      monthLabel,
      monthScrappedCount,
      scrappedProcCost,
      recoveredScrapValue,
      ratioPct,
      formattedPct,
      hasMonthData: scrappedProcCost > 0 || recoveredScrapValue > 0
    };
  }, [returns, netLossGainSummary]);

  const lowRecoveryAlert = useMemo(() => {
    if (defectCostRecoveryKpi.scrappedProcCost > 0 && defectCostRecoveryKpi.ratioPct < 30) {
      return {
        triggered: true,
        scopeLabel: defectCostRecoveryKpi.monthLabel,
        ratioFormatted: defectCostRecoveryKpi.formattedPct,
        ratioPct: defectCostRecoveryKpi.ratioPct,
        procCost: defectCostRecoveryKpi.scrappedProcCost,
        recovered: defectCostRecoveryKpi.recoveredScrapValue,
        unrecoveredGap: Math.max(
          0,
          defectCostRecoveryKpi.scrappedProcCost - defectCostRecoveryKpi.recoveredScrapValue
        ),
        scrappedCount: defectCostRecoveryKpi.monthScrappedCount
      };
    }

    if (
      defectCostRecoveryKpi.scrappedProcCost === 0 &&
      scrapDisposalRecoveryStats.totalProcCost > 0 &&
      scrapDisposalRecoveryStats.overallRatioPct < 30
    ) {
      return {
        triggered: true,
        scopeLabel: 'All-Time Scraps',
        ratioFormatted: `${scrapDisposalRecoveryStats.overallRatioPct}%`,
        ratioPct: scrapDisposalRecoveryStats.overallRatioPct,
        procCost: scrapDisposalRecoveryStats.totalProcCost,
        recovered: scrapDisposalRecoveryStats.totalRecovered,
        unrecoveredGap: scrapDisposalRecoveryStats.unrecoveredGap,
        scrappedCount: scrapDisposalRecoveryStats.scrappedCount
      };
    }

    return null;
  }, [defectCostRecoveryKpi, scrapDisposalRecoveryStats]);

  const formatSignedCurrency = (val: number) => {
    if (val > 0) return `+${fmt(val)}`;
    if (val < 0) return `-${fmt(Math.abs(val))}`;
    return fmt(0);
  };

  const isUrdu = language === 'ur';

  return (
    <section
      aria-label="Returns Summary"
      className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-sm space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <RotateCcw size={17} />
          </div>
          <div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className="font-serif font-bold text-base text-[var(--text)]">
                Returns Summary
              </h3>
              <span className="font-serif text-sm font-semibold text-amber-700 dark:text-[var(--yellow)]">
                {isUrdu ? 'واپسی اور مرمت کا خلاصہ (آخری 30 دن)' : '30-Day Trends & Defect Recovery'}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-dim)] font-mono">
              Product return trends ({analytics.windowLabel}) &amp; Reworked vs Scrapped recovery performance
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono">
          {/* Metric Segmented Switch */}
          <div className="flex items-center p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <button
              type="button"
              onClick={() => setChartMetric('qty')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition whitespace-nowrap shrink-0 ${
                chartMetric === 'qty'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Units (pcs)
            </button>
            <button
              type="button"
              onClick={() => setChartMetric('count')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition whitespace-nowrap shrink-0 ${
                chartMetric === 'count'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Batches
            </button>
          </div>

          {onLogReturn && (
            <button
              type="button"
              onClick={() => setLogModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold uppercase hover:bg-amber-400 transition flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 font-sans shadow-xs"
            >
              <Plus size={13} />
              <span>Log Return</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('returns')}
            className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/25 transition flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Open Returns</span>
            <ArrowUpRight size={13} />
          </button>
        </div>
      </div>

      {/* 7 Compact Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 font-mono">
        <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>30d Returned</span>
            <RotateCcw size={12} className="text-amber-700 dark:text-amber-400" />
          </div>
          <div className="text-lg font-bold text-[var(--text)] mt-1 tabular-nums">
            {analytics.recentQty.toLocaleString()} pcs
          </div>
          <div className="text-[11px] text-[var(--text-dim)] tabular-nums">
            {analytics.recentReturnsCount} {analytics.recentReturnsCount === 1 ? 'batch' : 'batches'} in 30d
          </div>
        </div>

        <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Pending QC</span>
            <Clock size={12} className="text-amber-700 dark:text-amber-400" />
          </div>
          <div className="text-lg font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {analytics.totalPendingAllTime} open
          </div>
          <div className="text-[11px] text-[var(--text-dim)] tabular-nums">
            {analytics.recentPendingCount} logged last 30d
          </div>
        </div>

        <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Top Returned Item</span>
            <Package size={12} className="text-sky-700 dark:text-sky-400" />
          </div>
          {analytics.topProduct ? (
            <>
              <div
                className="text-sm font-bold text-[var(--text)] mt-1 truncate font-sans"
                title={analytics.topProduct.name}
              >
                {analytics.topProduct.name}
              </div>
              <div className="text-[11px] text-sky-700 dark:text-sky-400 tabular-nums">
                {analytics.topProduct.qty.toLocaleString()} pcs ({analytics.topProduct.count}x)
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--text-dim)] mt-2">None in 30d</div>
          )}
        </div>

        <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Top Return Reason</span>
            <AlertTriangle size={12} className="text-red-700 dark:text-red-400" />
          </div>
          {analytics.topReason ? (
            <>
              <div
                className="text-sm font-bold text-red-700 dark:text-red-400 mt-1 truncate font-sans"
                title={analytics.topReason.reason}
              >
                {analytics.topReason.reason}
              </div>
              <div className="text-[11px] text-[var(--text-dim)] tabular-nums">
                {analytics.topReason.count} {analytics.topReason.count === 1 ? 'case' : 'cases'} ·{' '}
                {analytics.topReason.qty} pcs
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--text-dim)] mt-2">No defects in 30d</div>
          )}
        </div>

        <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Est. Proc. Cost</span>
            <Receipt size={12} className="text-amber-700 dark:text-amber-400" />
          </div>
          <div className="text-lg font-bold text-amber-700 dark:text-[var(--yellow)] mt-1 tabular-nums">
            {fmt(analytics.recentProcessingCost)}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] tabular-nums">
            {analytics.recentProcessingCostBatches > 0
              ? `${analytics.recentProcessingCostBatches} in 30d · All: ${fmt(analytics.allProcessingCost)}`
              : analytics.allProcessingCost > 0
              ? `All-time: ${fmt(analytics.allProcessingCost)}`
              : 'Hidden handling cost'}
          </div>
        </div>

        <div
          className={`p-3 rounded-lg bg-[var(--panel-raised)] border ${
            analytics.currentMonthScrappedValue > 0
              ? 'border-red-500/35'
              : 'border-[var(--steel-line)]'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold gap-1">
            <span className="truncate">Total Value Scrapped</span>
            <Flame size={12} className="text-red-700 dark:text-red-400 shrink-0" />
          </div>
          <div className="text-lg font-bold text-red-700 dark:text-red-400 mt-1 tabular-nums">
            {fmt(analytics.currentMonthScrappedValue)}
          </div>
          <div
            className="text-[11px] text-[var(--text-dim)] tabular-nums truncate"
            title={
              analytics.currentMonthScrappedBatches > 0
                ? `${analytics.currentMonthLabel}: ${analytics.currentMonthScrappedBatches} scrapped (${analytics.currentMonthScrappedQty} pcs)`
                : `${analytics.currentMonthLabel}: 0 scrapped`
            }
          >
            {analytics.currentMonthScrappedBatches > 0
              ? `${analytics.currentMonthLabel} · ${analytics.currentMonthScrappedBatches} ${
                  analytics.currentMonthScrappedBatches === 1 ? 'batch' : 'batches'
                } (${analytics.currentMonthScrappedQty} pcs)`
              : analytics.allTimeScrappedValue > 0
              ? `${analytics.currentMonthLabel} · All: ${fmt(analytics.allTimeScrappedValue)}`
              : `${analytics.currentMonthLabel} · No scraps yet`}
          </div>
        </div>

        <div
          className={`p-3 rounded-lg bg-[var(--panel-raised)] border col-span-2 sm:col-span-3 lg:col-span-1 xl:col-span-1 ${
            defectCostRecoveryKpi.hasMonthData
              ? defectCostRecoveryKpi.ratioPct >= 75
                ? 'border-emerald-500/35'
                : defectCostRecoveryKpi.ratioPct >= 30
                ? 'border-amber-500/35'
                : 'border-red-500/50'
              : 'border-[var(--steel-line)]'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold gap-1">
            <span className="truncate" title="Defect Cost Recovery Ratio">
              Defect Cost Recovery Ratio
            </span>
            <Recycle
              size={12}
              className={
                !defectCostRecoveryKpi.hasMonthData
                  ? 'text-[var(--text-dim)] shrink-0'
                  : defectCostRecoveryKpi.ratioPct >= 75
                  ? 'text-emerald-700 dark:text-emerald-400 shrink-0'
                  : defectCostRecoveryKpi.ratioPct >= 30
                  ? 'text-amber-700 dark:text-amber-400 shrink-0'
                  : 'text-red-700 dark:text-red-400 shrink-0'
              }
            />
          </div>
          <div
            className={`text-lg font-bold mt-1 tabular-nums ${
              !defectCostRecoveryKpi.hasMonthData
                ? 'text-[var(--text)]'
                : defectCostRecoveryKpi.ratioPct >= 75
                ? 'text-emerald-700 dark:text-emerald-400'
                : defectCostRecoveryKpi.ratioPct >= 30
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {defectCostRecoveryKpi.formattedPct}
          </div>
          <div
            className="text-[11px] text-[var(--text-dim)] tabular-nums truncate"
            title={`${defectCostRecoveryKpi.monthLabel}: ${fmt(defectCostRecoveryKpi.recoveredScrapValue)} scrap / ${fmt(defectCostRecoveryKpi.scrappedProcCost)} cost`}
          >
            {defectCostRecoveryKpi.scrappedProcCost > 0
              ? `${fmt(defectCostRecoveryKpi.recoveredScrapValue)} / ${fmt(defectCostRecoveryKpi.scrappedProcCost)}`
              : defectCostRecoveryKpi.recoveredScrapValue > 0
              ? `${defectCostRecoveryKpi.monthLabel} · ${fmt(defectCostRecoveryKpi.recoveredScrapValue)} scrap`
              : scrapDisposalRecoveryStats.totalProcCost > 0
              ? `${defectCostRecoveryKpi.monthLabel} · All: ${scrapDisposalRecoveryStats.overallRatioPct}%`
              : `${defectCostRecoveryKpi.monthLabel} · No scraps`}
          </div>
        </div>
      </div>

      {/* Automated Alert: Low Defect Cost Recovery Ratio (< 30%) */}
      {lowRecoveryAlert && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/45 bg-red-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-red-500/20 border border-red-500/40 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
              <AlertTriangle size={16} />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-red-800 dark:text-red-300 font-sans">
                  Inefficient Scrap Processing Alert
                </span>
                <span className="text-[11px] font-mono font-bold text-red-700 dark:text-red-400 tabular-nums">
                  {lowRecoveryAlert.ratioFormatted} recovered (below 30% threshold)
                </span>
              </div>
              <p className="text-[11px] text-[var(--text)] font-mono tabular-nums">
                {lowRecoveryAlert.scopeLabel}: Only{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {fmt(lowRecoveryAlert.recovered)}
                </strong>{' '}
                recovered from{' '}
                <strong className="text-amber-700 dark:text-amber-400">
                  {fmt(lowRecoveryAlert.procCost)}
                </strong>{' '}
                processing cost across {lowRecoveryAlert.scrappedCount}{' '}
                {lowRecoveryAlert.scrappedCount === 1 ? 'scrapped item' : 'scrapped items'} —{' '}
                <strong className="text-red-700 dark:text-red-400">
                  {fmt(lowRecoveryAlert.unrecoveredGap)}
                </strong>{' '}
                unrecovered write-off.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 font-mono">
            <button
              type="button"
              onClick={() => {
                document
                  .getElementById('returns-net-calc-section')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
              className="px-2.5 py-1.5 rounded-lg border border-red-500/35 bg-[var(--panel)] text-[11px] font-semibold text-[var(--text)] hover:border-red-500 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              Inspect Recovery ↓
            </button>
            <button
              type="button"
              onClick={() => onNavigate('scrapledger')}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold uppercase transition cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1"
            >
              <Recycle size={12} />
              <span>Record Scrap Sale</span>
            </button>
          </div>
        </div>
      )}

      {/* Dual Chart Grid: 30-Day Product Trends (Left) + Reworked vs Scrapped Recovery Comparison (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left Panel: 30-Day Product Return Trends */}
        <div className="xl:col-span-7 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)]/40 p-4 flex flex-col justify-between space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text)] font-sans">
                30-Day Return Trends by Product
              </h4>
              <p className="text-[11px] text-[var(--text-dim)] font-mono">
                {chartMetric === 'qty' ? 'Units returned per product daily' : 'Return batches logged per product daily'}
              </p>
            </div>

            <div className="flex items-center p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
              <button
                type="button"
                onClick={() => setChartKind('bar')}
                className={`p-1.5 rounded-md cursor-pointer transition ${
                  chartKind === 'bar'
                    ? 'bg-[var(--yellow)] text-black'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
                title="Stacked Bar Chart"
                aria-label="Stacked Bar Chart"
              >
                <BarChart3 size={13} />
              </button>
              <button
                type="button"
                onClick={() => setChartKind('line')}
                className={`p-1.5 rounded-md cursor-pointer transition ${
                  chartKind === 'line'
                    ? 'bg-[var(--yellow)] text-black'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
                title="Product Trend Lines"
                aria-label="Product Trend Lines"
              >
                <TrendingUp size={13} />
              </button>
            </div>
          </div>

          {analytics.recentReturnsCount === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--steel-line)] bg-[var(--panel)]/60 px-4 py-10 text-center space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text)] font-sans">
                No product returns recorded in the last 30 days
              </div>
              <p className="text-[11px] text-[var(--text-dim)] max-w-sm font-mono">
                Daily return trends by product will plot automatically here once returns are logged in the 30-day window.
                {analytics.historicalCount > 0 && (
                  <>
                    {' '}
                    Earlier records: <strong className="text-[var(--text)] tabular-nums">{analytics.historicalCount}</strong> ({analytics.historicalQty} pcs).
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => (onLogReturn ? setLogModalOpen(true) : onNavigate('returns'))}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-[11px] uppercase hover:bg-amber-400 transition cursor-pointer whitespace-nowrap"
              >
                {onLogReturn ? '+ Log Return' : 'Log or Inspect Returns'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 flex-1 flex flex-col justify-between">
              {/* Interactive Product Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {analytics.seriesKeys.map((seriesName, idx) => {
                    const color = SERIES_COLORS[idx % SERIES_COLORS.length];
                    const isIsolated = focusedProduct === seriesName;
                    const isDimmed = focusedProduct !== null && !isIsolated;
                    const prodStat = analytics.rankedProducts.find(p => p.name === seriesName);
                    return (
                      <button
                        key={seriesName}
                        type="button"
                        onClick={() => setFocusedProduct(isIsolated ? null : seriesName)}
                        className={`flex items-center gap-1.5 px-2 py-1 rounded-md border transition cursor-pointer ${
                          isIsolated
                            ? 'border-[var(--yellow)] bg-[var(--panel)] text-[var(--text)] font-bold'
                            : isDimmed
                            ? 'border-[var(--steel-line)] opacity-45 text-[var(--text-dim)]'
                            : 'border-[var(--steel-line)] bg-[var(--panel)]/80 text-[var(--text)] hover:border-[var(--yellow)]/60'
                        }`}
                        title={isIsolated ? 'Click to show all products' : `Isolate ${seriesName}`}
                      >
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="font-sans truncate max-w-[140px]">{seriesName}</span>
                        {prodStat && (
                          <span className="text-[10px] text-[var(--text-dim)] tabular-nums">
                            ({chartMetric === 'qty' ? `${prodStat.qty}p` : `${prodStat.count}x`})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {focusedProduct && (
                  <button
                    type="button"
                    onClick={() => setFocusedProduct(null)}
                    className="text-[11px] text-amber-700 dark:text-[var(--yellow)] hover:underline cursor-pointer font-mono whitespace-nowrap"
                  >
                    Show All
                  </button>
                )}
              </div>

              {/* 30-Day Recharts Container */}
              <div className="w-full h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  {chartKind === 'bar' ? (
                    <BarChart
                      data={analytics.dayBuckets}
                      margin={{ top: 8, right: 10, left: -16, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--steel-line)"
                        vertical={false}
                        opacity={0.45}
                      />
                      <XAxis
                        dataKey="label"
                        interval={4}
                        stroke="var(--steel-line)"
                        tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        stroke="var(--steel-line)"
                        tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--panel)', opacity: 0.55 }}
                        content={({ active, payload, label }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const nonZero = payload.filter(entry => Number(entry.value) > 0);
                          const dayTotal = nonZero.reduce((s, e) => s + Number(e.value || 0), 0);
                          return (
                            <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-3 shadow-xl text-xs font-mono space-y-1.5 min-w-[180px]">
                              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1">
                                <span className="font-bold text-[var(--text)]">{label}</span>
                                <span className="font-bold text-amber-700 dark:text-[var(--yellow)] tabular-nums">
                                  {dayTotal} {chartMetric === 'qty' ? 'pcs' : 'returns'}
                                </span>
                              </div>
                              {nonZero.length === 0 ? (
                                <div className="text-[11px] text-[var(--text-dim)]">No returns on this day</div>
                              ) : (
                                <div className="space-y-1">
                                  {nonZero.map(item => (
                                    <div
                                      key={String(item.dataKey)}
                                      className="flex items-center justify-between gap-3 text-[11px]"
                                    >
                                      <span className="flex items-center gap-1.5 text-[var(--text)] font-sans truncate max-w-[150px]">
                                        <span
                                          className="w-2 h-2 rounded-xs shrink-0"
                                          style={{ backgroundColor: item.color }}
                                        />
                                        {item.name}
                                      </span>
                                      <span className="font-bold text-[var(--text)] tabular-nums">
                                        {item.value} {chartMetric === 'qty' ? 'pcs' : ''}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        }}
                      />
                      {activeSeries.map((seriesName, idx) => {
                        const colorIdx = analytics.seriesKeys.indexOf(seriesName);
                        const color = SERIES_COLORS[(colorIdx >= 0 ? colorIdx : idx) % SERIES_COLORS.length];
                        const isTopSeries = idx === activeSeries.length - 1;
                        return (
                          <Bar
                            key={seriesName}
                            dataKey={seriesName}
                            name={seriesName}
                            stackId="returns"
                            fill={color}
                            radius={isTopSeries ? [3, 3, 0, 0] : [0, 0, 0, 0]}
                            maxBarSize={20}
                          />
                        );
                      })}
                    </BarChart>
                  ) : (
                    <LineChart
                      data={analytics.dayBuckets}
                      margin={{ top: 8, right: 10, left: -16, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--steel-line)"
                        vertical={false}
                        opacity={0.45}
                      />
                      <XAxis
                        dataKey="label"
                        interval={4}
                        stroke="var(--steel-line)"
                        tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        stroke="var(--steel-line)"
                        tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const nonZero = payload.filter(entry => Number(entry.value) > 0);
                          const dayTotal = nonZero.reduce((s, e) => s + Number(e.value || 0), 0);
                          return (
                            <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-3 shadow-xl text-xs font-mono space-y-1.5 min-w-[180px]">
                              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-1">
                                <span className="font-bold text-[var(--text)]">{label}</span>
                                <span className="font-bold text-amber-700 dark:text-[var(--yellow)] tabular-nums">
                                  {dayTotal} {chartMetric === 'qty' ? 'pcs' : 'returns'}
                                </span>
                              </div>
                              {nonZero.length === 0 ? (
                                <div className="text-[11px] text-[var(--text-dim)]">No returns on this day</div>
                              ) : (
                                <div className="space-y-1">
                                  {nonZero.map(item => (
                                    <div
                                      key={String(item.dataKey)}
                                      className="flex items-center justify-between gap-3 text-[11px]"
                                    >
                                      <span className="flex items-center gap-1.5 text-[var(--text)] font-sans truncate max-w-[150px]">
                                        <span
                                          className="w-2 h-2 rounded-xs shrink-0"
                                          style={{ backgroundColor: item.color }}
                                        />
                                        {item.name}
                                      </span>
                                      <span className="font-bold text-[var(--text)] tabular-nums">
                                        {item.value} {chartMetric === 'qty' ? 'pcs' : ''}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        }}
                      />
                      {activeSeries.map((seriesName, idx) => {
                        const colorIdx = analytics.seriesKeys.indexOf(seriesName);
                        const color = SERIES_COLORS[(colorIdx >= 0 ? colorIdx : idx) % SERIES_COLORS.length];
                        return (
                          <Line
                            key={seriesName}
                            type="monotone"
                            dataKey={seriesName}
                            name={seriesName}
                            stroke={color}
                            strokeWidth={2}
                            dot={{ r: 2.5 }}
                            activeDot={{ r: 5 }}
                          />
                        );
                      })}
                    </LineChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>

        {/* Right Panel: Reworked vs Scrapped Resolution Comparison Bar Chart */}
        <div className="xl:col-span-5 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)]/40 p-4 flex flex-col justify-between space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text)] font-sans">
                Reworked vs Scrapped Recovery
              </h4>
              <p className="text-[11px] text-[var(--text-dim)] font-mono">
                Resolution outcomes &amp; defect recovery rate
              </p>
            </div>

            <div className="flex items-center p-0.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] font-mono">
              <button
                type="button"
                onClick={() => setResolutionScope('30d')}
                className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer transition whitespace-nowrap shrink-0 ${
                  resolutionScope === '30d'
                    ? 'bg-[var(--yellow)] text-black'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                30 Days
              </button>
              <button
                type="button"
                onClick={() => setResolutionScope('all')}
                className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer transition whitespace-nowrap shrink-0 ${
                  resolutionScope === 'all'
                    ? 'bg-[var(--yellow)] text-black'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                All Time
              </button>
            </div>
          </div>

          {resolutionStats.totalResolvedBatches === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--steel-line)] bg-[var(--panel)]/60 px-4 py-10 text-center space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text)] font-sans">
                No resolved returns {resolutionScope === '30d' ? 'in the last 30 days' : 'on record'}
              </div>
              <p className="text-[11px] text-[var(--text-dim)] font-mono max-w-xs">
                {analytics.totalPendingAllTime > 0
                  ? `${analytics.totalPendingAllTime} pending batch${analytics.totalPendingAllTime > 1 ? 'es' : ''} awaiting QC inspection to compare Reworked vs Scrapped recovery.`
                  : 'Resolve logged returns as Reworked or Scrapped to track defect recovery rate here.'}
              </p>
              <div className="flex items-center gap-2">
                {resolutionScope === '30d' && analytics.allReworkedBatches + analytics.allScrappedBatches > 0 && (
                  <button
                    type="button"
                    onClick={() => setResolutionScope('all')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-[11px] font-semibold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap"
                  >
                    View All Time
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('returns')}
                  className="px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-[11px] uppercase hover:bg-amber-400 transition cursor-pointer whitespace-nowrap"
                >
                  Resolve Returns
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 flex-1 flex flex-col justify-between">
              {/* Recovery Performance KPI Strip */}
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2 font-mono text-xs">
                <div className="p-2 sm:p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] min-w-0">
                  <div className="text-[9.5px] sm:text-[10px] uppercase text-[var(--text-dim)] font-bold truncate">Recovery</div>
                  <div
                    className={`text-sm sm:text-base font-bold mt-0.5 tabular-nums ${
                      resolutionStats.recoveryPct >= 70
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : resolutionStats.recoveryPct >= 40
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {resolutionStats.recoveryPct}%
                  </div>
                </div>
                <div className="p-2 sm:p-2.5 rounded-lg bg-[var(--panel)] border border-emerald-500/30 min-w-0">
                  <div className="text-[9.5px] sm:text-[10px] uppercase text-[var(--text-dim)] font-bold flex items-center gap-1 truncate">
                    <PackageCheck size={11} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">Reworked</span>
                  </div>
                  <div className="text-sm sm:text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums truncate">
                    {chartMetric === 'qty'
                      ? `${resolutionStats.reworkedQty} pcs`
                      : `${resolutionStats.reworkedBatches}x`}
                  </div>
                </div>
                <div className="p-2 sm:p-2.5 rounded-lg bg-[var(--panel)] border border-red-500/30 min-w-0">
                  <div className="text-[9.5px] sm:text-[10px] uppercase text-[var(--text-dim)] font-bold flex items-center gap-1 truncate">
                    <Flame size={11} className="text-red-700 dark:text-red-400 shrink-0" />
                    <span className="truncate">Scrapped</span>
                  </div>
                  <div className="text-sm sm:text-base font-bold text-red-700 dark:text-red-400 mt-0.5 tabular-nums truncate">
                    {chartMetric === 'qty'
                      ? `${resolutionStats.scrappedQty} pcs`
                      : `${resolutionStats.scrappedBatches}x`}
                  </div>
                </div>
              </div>

              {/* Reworked vs Scrapped Recharts Bar Chart */}
              <div className="w-full h-[185px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={resolutionStats.chartData}
                    margin={{ top: 10, right: 16, left: -14, bottom: 4 }}
                    barCategoryGap="32%"
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--steel-line)"
                      vertical={false}
                      opacity={0.45}
                    />
                    <XAxis
                      dataKey="name"
                      stroke="var(--steel-line)"
                      tick={{ fill: 'var(--text)', fontSize: 11, fontWeight: 700, fontFamily: 'sans-serif' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      stroke="var(--steel-line)"
                      tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--panel)', opacity: 0.55 }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const row = payload[0]?.payload as (typeof resolutionStats.chartData)[number] | undefined;
                        if (!row) return null;
                        return (
                          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-3 shadow-xl text-xs font-mono space-y-1 min-w-[175px]">
                            <div className="font-bold font-sans text-[var(--text)] border-b border-[var(--steel-line)] pb-1">
                              {row.fullLabel}
                            </div>
                            <div className="flex justify-between gap-3 text-[11px]">
                              <span className="text-[var(--text-dim)]">Units:</span>
                              <span className="font-bold text-[var(--text)] tabular-nums">
                                {row.qty.toLocaleString()} pcs
                              </span>
                            </div>
                            <div className="flex justify-between gap-3 text-[11px]">
                              <span className="text-[var(--text-dim)]">Batches:</span>
                              <span className="font-bold text-[var(--text)] tabular-nums">
                                {row.batches}
                              </span>
                            </div>
                            <div className="flex justify-between gap-3 text-[11px]">
                              <span className="text-[var(--text-dim)]">Share:</span>
                              <span
                                className="font-bold tabular-nums"
                                style={{ color: row.color }}
                              >
                                {row.sharePct}%
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="value"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={68}
                    >
                      {resolutionStats.chartData.map(entry => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Outcome Breakdown Footer */}
              <div className="flex items-center justify-between text-[11px] text-[var(--text-dim)] font-mono border-t border-[var(--steel-line)] pt-2 tabular-nums">
                <span>
                  Resolved: <strong className="text-[var(--text)]">{resolutionStats.totalResolvedBatches} batches</strong> ({resolutionStats.totalResolvedQty} pcs)
                </span>
                <span>
                  {resolutionStats.reworkedSharePct}% restocked · {resolutionStats.scrappedSharePct}% scrapped
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Automatic Net Loss / Gain Calculator (Processing Cost vs. Scrap Ledger Recovery) */}
      <div
        id="returns-net-calc-section"
        className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)]/40 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Calculator size={15} />
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text)] font-sans">
                Net Loss / Gain Calculator
              </h4>
              <p className="text-[11px] text-[var(--text-dim)] font-mono">
                Automatic difference between Estimated Processing Cost &amp; Scrap Ledger recovery per returned item
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className="text-[var(--text-dim)]">
              Total Proc. Cost:{' '}
              <strong className="text-amber-700 dark:text-amber-400">
                {fmt(netLossGainSummary.totals.totalEstimatedProcessingCost)}
              </strong>
            </span>
            <span className="text-[var(--text-dim)]">
              Scrap Recovered:{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">
                {fmt(netLossGainSummary.totals.totalRecoveredScrapValue)}
              </strong>
            </span>
            <span
              className={`font-bold ${
                netLossGainSummary.totals.totalNetDifference > 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : netLossGainSummary.totals.totalNetDifference < 0
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-[var(--text)]'
              }`}
            >
              Portfolio Net: {formatSignedCurrency(netLossGainSummary.totals.totalNetDifference)}
            </span>
          </div>
        </div>

        {netLossGainSummary.items.length === 0 ? (
          <div className="text-xs text-[var(--text-dim)] font-mono py-4 text-center border border-dashed border-[var(--steel-line)] rounded-lg bg-[var(--panel)]/50">
            No returned items logged yet — log a return and record scrap recovery in the Scrap Ledger to calculate automatic Net Loss/Gain.
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            {/* Left: Interactive Single-Item Calculator */}
            <div className="xl:col-span-6 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] p-3.5 space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="returns-net-calc-select"
                    className="text-[10px] font-bold uppercase text-[var(--text-dim)] font-mono"
                  >
                    Select Returned Item
                  </label>
                  {activeSimMetrics.isSimulated && (
                    <button
                      type="button"
                      onClick={() => {
                        setSimProcCostInput(null);
                        setSimScrapInput(null);
                      }}
                      className="text-[10px] font-mono font-semibold text-amber-700 dark:text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCw size={10} />
                      <span>Reset to Ledger Values</span>
                    </button>
                  )}
                </div>

                <select
                  id="returns-net-calc-select"
                  value={activeCalcItem?.returnId || ''}
                  onChange={e => handleSelectCalcItem(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)] font-sans focus:outline-none focus:border-[var(--yellow)]"
                >
                  {netLossGainSummary.items.map(item => (
                    <option key={item.returnId} value={item.returnId}>
                      {item.productName} ({item.qty} pcs ·{' '}
                      {item.status === 'pending'
                        ? 'Pending QC'
                        : item.resolution === 'scrapped'
                        ? 'Scrapped'
                        : 'Reworked'}
                      ) — Cost {fmt(item.estimatedProcessingCost)} vs Scrap {fmt(item.recoveredScrapValue)}
                    </option>
                  ))}
                </select>

                {activeCalcItem && (
                  <>
                    {/* Formula Breakdown Inputs & Live Result */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono">
                      <div className="p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                        <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
                          <span>Scrap Recovered</span>
                          <Recycle size={11} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          aria-label="Recovered scrap value for selected item"
                          value={
                            simScrapInput !== null
                              ? simScrapInput
                              : String(activeCalcItem.recoveredScrapValue)
                          }
                          onChange={e => setSimScrapInput(e.target.value)}
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums focus:outline-none focus:border-[var(--yellow)]"
                        />
                        <div className="text-[10px] text-[var(--text-dim)] truncate">
                          {simScrapInput !== null
                            ? `Ledger: ${fmt(activeCalcItem.recoveredScrapValue)}`
                            : activeCalcItem.matchSource === 'batch_link'
                            ? 'Exact batch link'
                            : activeCalcItem.matchSource === 'item_match'
                            ? 'Matched by item'
                            : 'No scrap entry'}
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                        <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
                          <span>Est. Proc. Cost</span>
                          <Receipt size={11} className="text-amber-700 dark:text-amber-400 shrink-0" />
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          aria-label="Estimated processing cost for selected item"
                          value={
                            simProcCostInput !== null
                              ? simProcCostInput
                              : String(activeCalcItem.estimatedProcessingCost)
                          }
                          onChange={e => setSimProcCostInput(e.target.value)}
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-sm font-bold text-amber-700 dark:text-[var(--yellow)] tabular-nums focus:outline-none focus:border-[var(--yellow)]"
                        />
                        <div className="text-[10px] text-[var(--text-dim)] truncate">
                          {simProcCostInput !== null
                            ? `Logged: ${fmt(activeCalcItem.estimatedProcessingCost)}`
                            : activeCalcItem.estimatedProcessingCost > 0
                            ? 'Logged handling cost'
                            : 'Not set on return'}
                        </div>
                      </div>

                      <div
                        className={`p-2.5 rounded-lg border space-y-1 ${
                          activeSimMetrics.outcome === 'gain'
                            ? 'bg-emerald-500/10 border-emerald-500/35'
                            : activeSimMetrics.outcome === 'loss'
                            ? 'bg-red-500/10 border-red-500/35'
                            : 'bg-[var(--panel-raised)] border-[var(--steel-line)]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
                          <span>
                            {activeSimMetrics.outcome === 'gain'
                              ? 'Net Gain'
                              : activeSimMetrics.outcome === 'loss'
                              ? 'Net Loss'
                              : 'Break-Even'}
                          </span>
                          <span className="tabular-nums text-[var(--text)]">
                            {activeSimMetrics.recoveryPct}%
                          </span>
                        </div>
                        <div
                          className={`text-base font-bold tabular-nums pt-0.5 ${
                            activeSimMetrics.outcome === 'gain'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : activeSimMetrics.outcome === 'loss'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-[var(--text)]'
                          }`}
                        >
                          {formatSignedCurrency(activeSimMetrics.netDiff)}
                        </div>
                        <div className="w-full h-1.5 rounded bg-[var(--panel)] overflow-hidden">
                          <div
                            className={`h-full rounded transition-all ${
                              activeSimMetrics.recoveryPct >= 75
                                ? 'bg-emerald-500'
                                : activeSimMetrics.recoveryPct >= 35
                                ? 'bg-[var(--yellow)]'
                                : 'bg-red-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, activeSimMetrics.recoveryPct))}%` }}
                          />
                        </div>
                        <div className="text-[10px] text-[var(--text-dim)] tabular-nums truncate">
                          {activeSimMetrics.procCost > 0
                            ? `${activeSimMetrics.recoveryPct}% cost recovered`
                            : activeSimMetrics.scrapVal > 0
                            ? '100% scrap recovery'
                            : 'Zero cost & scrap'}
                        </div>
                      </div>
                    </div>

                    {/* Matched Scrap Ledger Details */}
                    <div className="rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)]/50 p-2.5 space-y-1.5 text-[11px] font-mono">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold uppercase text-[10px] text-[var(--text-dim)]">
                          Scrap Ledger Entries Matched ({activeCalcItem.matchedEntries.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigate('scrapledger')}
                          className="text-[10px] font-bold text-amber-700 dark:text-[var(--yellow)] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Open Scrap Ledger →
                        </button>
                      </div>

                      {activeCalcItem.matchedEntries.length === 0 ? (
                        <div className="text-[11px] text-[var(--text-dim)] font-sans py-1">
                          No Scrap Ledger sale matched for <strong className="text-[var(--text)]">{activeCalcItem.productName}</strong>.
                          {netLossGainSummary.avgScrapRatePerKg > 0 && (
                            <span className="ml-1 font-mono text-[10px]">
                              (Yard avg rate: {fmt(netLossGainSummary.avgScrapRatePerKg)}/kg)
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                          {activeCalcItem.matchedEntries.map(m => (
                            <div
                              key={`${m.buyerName}-${m.entryId}`}
                              className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-[var(--steel-line)]/60 pt-1 first:border-t-0 first:pt-0"
                            >
                              <div className="min-w-0 truncate font-sans">
                                <strong className="text-[var(--text)]">{m.buyerName}</strong>
                                <span className="text-[var(--text-dim)]"> · {m.date}</span>
                                {m.weightKg > 0 && (
                                  <span className="text-[var(--text-dim)] font-mono tabular-nums">
                                    {' '}
                                    · {m.weightKg} kg
                                    {m.ratePerKg > 0 ? ` @ ${fmt(m.ratePerKg)}/kg` : ''}
                                  </span>
                                )}
                              </div>
                              <div className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                                +{fmt(m.allocatedValue)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {activeCalcItem && (
                <div className="text-[10px] text-[var(--text-dim)] font-mono border-t border-[var(--steel-line)] pt-2 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                  <span>
                    Formula: {fmt(activeSimMetrics.scrapVal)} (Scrap) − {fmt(activeSimMetrics.procCost)} (Proc. Cost)
                  </span>
                  <span className="font-bold text-[var(--text)]">
                    = {formatSignedCurrency(activeSimMetrics.netDiff)}
                  </span>
                </div>
              )}
            </div>

            {/* Right: Item-by-Item Net Loss/Gain Comparison */}
            <div className="xl:col-span-6 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] p-3.5 flex flex-col justify-between space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase text-[var(--text-dim)] font-mono">
                  Item-Wise Scrap Recovery vs. Processing Cost
                </span>
                <div className="flex items-center p-0.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] font-mono">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'scrapped', label: 'Scrapped' },
                      { id: 'with_activity', label: 'With Cost/Scrap' }
                    ] as const
                  ).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCalcFilter(tab.id)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition whitespace-nowrap ${
                        calcFilter === tab.id
                          ? 'bg-[var(--yellow)] text-black'
                          : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {calcFilteredItems.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-dim)] font-mono py-6 border border-dashed border-[var(--steel-line)] rounded-lg">
                  No returned items in this filter.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[260px] sm:max-h-[225px] overflow-y-auto border border-[var(--steel-line)] rounded-lg ledger-card-shell p-1.5 sm:p-0">
                  <table className="w-full text-left text-[11px] border-collapse sm:min-w-[460px] ledger-responsive-table">
                    <thead className="bg-[var(--panel-raised)] text-[10px] uppercase text-[var(--text-dim)] font-mono sticky top-0 border-b border-[var(--steel-line)]">
                      <tr>
                        <th className="py-2 px-2.5">Item</th>
                        <th className="py-2 px-2 text-right whitespace-nowrap">Proc. Cost</th>
                        <th className="py-2 px-2 text-right whitespace-nowrap">Scrap Ledger</th>
                        <th className="py-2 px-2 text-right whitespace-nowrap">Ratio</th>
                        <th className="py-2 px-2.5 text-right whitespace-nowrap">Net Loss/Gain</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--steel-line)] font-mono">
                      {calcFilteredItems.map(item => {
                        const isSelected = activeCalcItem?.returnId === item.returnId;
                        return (
                          <tr
                            key={item.returnId}
                            onClick={() => handleSelectCalcItem(item.returnId)}
                            className={`cursor-pointer transition ${
                              isSelected
                                ? 'bg-amber-500/15'
                                : 'hover:bg-[var(--panel-raised)]/60'
                            }`}
                          >
                            <td className="py-2 px-2.5 font-sans" data-label="Item" data-card-role="primary">
                              <div className="font-semibold text-[var(--text)] truncate max-w-full sm:max-w-[145px]">
                                {item.productName}
                              </div>
                              <div className="text-[10px] text-[var(--text-dim)] font-mono tabular-nums">
                                {item.qty} pcs ·{' '}
                                {item.status === 'pending'
                                  ? 'Pending'
                                  : item.resolution === 'scrapped'
                                  ? 'Scrapped'
                                  : 'Reworked'}
                              </div>
                            </td>
                            <td className="py-2 px-2 text-right text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap" data-label="Proc. Cost" data-card-role="metric">
                              <span>{fmt(item.estimatedProcessingCost)}</span>
                            </td>
                            <td className="py-2 px-2 text-right text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap" data-label="Scrap Ledger" data-card-role="metric">
                              <span>{fmt(item.recoveredScrapValue)}</span>
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap" data-label="Ratio" data-card-role="metric">
                              <div className="inline-flex items-center gap-1.5">
                                <span className="w-8 h-1.5 rounded bg-[var(--panel-raised)] overflow-hidden inline-block">
                                  <span
                                    className={`block h-full rounded ${
                                      item.recoveryPct >= 75
                                        ? 'bg-emerald-500'
                                        : item.recoveryPct >= 35
                                        ? 'bg-[var(--yellow)]'
                                        : 'bg-red-500'
                                    }`}
                                    style={{ width: `${Math.min(100, Math.max(0, item.recoveryPct))}%` }}
                                  />
                                </span>
                                <span className="text-[10px] font-bold text-[var(--text)]">
                                  {item.recoveryPct}%
                                </span>
                              </div>
                            </td>
                            <td
                              className={`py-2 px-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                                item.outcome === 'gain'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : item.outcome === 'loss'
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-[var(--text-dim)]'
                              }`}
                              data-label="Net Loss/Gain"
                              data-card-role="metric"
                            >
                              <span>{formatSignedCurrency(item.netDifference)}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-dim)] font-mono border-t border-[var(--steel-line)] pt-1.5 tabular-nums">
                <span>
                  Scrapped Batches Net:{' '}
                  <strong
                    className={
                      netLossGainSummary.totals.scrappedOnlyNetDifference > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : netLossGainSummary.totals.scrappedOnlyNetDifference < 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-[var(--text)]'
                    }
                  >
                    {formatSignedCurrency(netLossGainSummary.totals.scrappedOnlyNetDifference)}
                  </strong>
                </span>
                <span>Click any item row to inspect in calculator</span>
              </div>
            </div>
          </div>
        )}

        {/* Scrap Disposal Recovery Ratio Visualization (Scrapped Returns) */}
        <div className="rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h5 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text)] font-sans">
                Scrap Disposal Recovery Ratio
              </h5>
              <p className="text-[10.5px] text-[var(--text-dim)] font-mono">
                Share of scrapped items&rsquo; Estimated Processing Cost offset by Scrap Ledger recovery
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
              <span className="text-[var(--text-dim)]">
                Recovered:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {fmt(scrapDisposalRecoveryStats.totalRecovered)}
                </strong>{' '}
                / {fmt(scrapDisposalRecoveryStats.totalProcCost)}
              </span>
              <span
                className={`font-bold ${
                  scrapDisposalRecoveryStats.overallRatioPct >= 75
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : scrapDisposalRecoveryStats.overallRatioPct >= 35
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {scrapDisposalRecoveryStats.overallRatioPct}% Ratio
              </span>
            </div>
          </div>

          {/* Stacked Recovery Ratio Progress Meter */}
          <div className="space-y-1 font-mono">
            <div className="w-full h-3 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] overflow-hidden flex">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{
                  width: `${Math.min(100, Math.max(0, scrapDisposalRecoveryStats.overallRatioPct))}%`
                }}
                title={`Recovered via Scrap Ledger: ${fmt(scrapDisposalRecoveryStats.totalRecovered)} (${scrapDisposalRecoveryStats.overallRatioPct}%)`}
              />
              {scrapDisposalRecoveryStats.unrecoveredGap > 0 && (
                <div
                  className="h-full bg-red-500/45 transition-all"
                  style={{
                    width: `${Math.max(
                      0,
                      100 - Math.min(100, scrapDisposalRecoveryStats.overallRatioPct)
                    )}%`
                  }}
                  title={`Unrecovered Cost Write-off: ${fmt(scrapDisposalRecoveryStats.unrecoveredGap)}`}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-dim)] tabular-nums">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-emerald-500 inline-block" />
                Scrap Recovered: {fmt(scrapDisposalRecoveryStats.totalRecovered)} ({scrapDisposalRecoveryStats.overallRatioPct}%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-red-500/60 inline-block" />
                Unrecovered Gap: {fmt(scrapDisposalRecoveryStats.unrecoveredGap)}
              </span>
            </div>
          </div>

          {scrapDisposalRecoveryStats.chartData.length > 0 && (
            <div className="w-full h-[160px] pt-1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={scrapDisposalRecoveryStats.chartData}
                  margin={{ top: 6, right: 12, left: -10, bottom: 2 }}
                  barGap={4}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--steel-line)"
                    vertical={false}
                    opacity={0.45}
                  />
                  <XAxis
                    dataKey="label"
                    stroke="var(--steel-line)"
                    tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'sans-serif' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    stroke="var(--steel-line)"
                    tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--panel-raised)', opacity: 0.55 }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const row = payload[0]?.payload as
                        | (typeof scrapDisposalRecoveryStats.chartData)[number]
                        | undefined;
                      if (!row) return null;
                      return (
                        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-2.5 shadow-xl text-xs font-mono space-y-1 min-w-[185px]">
                          <div className="font-bold font-sans text-[var(--text)] border-b border-[var(--steel-line)] pb-1">
                            {row.fullName}
                          </div>
                          <div className="flex justify-between gap-3 text-[11px]">
                            <span className="text-[var(--text-dim)]">Est. Proc. Cost:</span>
                            <span className="font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                              {fmt(row.procCost)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-3 text-[11px]">
                            <span className="text-[var(--text-dim)]">Scrap Recovered:</span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {fmt(row.scrapRecovered)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-3 text-[11px] border-t border-[var(--steel-line)]/70 pt-1">
                            <span className="text-[var(--text-dim)]">Recovery Ratio:</span>
                            <span className="font-bold text-[var(--text)] tabular-nums">
                              {row.recoveryPct}%
                            </span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="procCost"
                    name="Est. Proc. Cost"
                    fill="#F59E0B"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                  />
                  <Bar
                    dataKey="scrapRecovered"
                    name="Scrap Recovered"
                    fill="#10B981"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Resolved Return Lifecycle Timelines & Processing Efficiency */}
      <div className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)]/40 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text)] font-sans">
              Resolved Return Lifecycles
            </h4>
            <p className="text-[11px] text-[var(--text-dim)] font-mono">
              Timestamps from Logged → QC Review → Resolution (Reworked / Scrapped)
            </p>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px]">
            {resolvedTimelineStats.avgTurnaroundLabel && (
              <span className="text-amber-700 dark:text-[var(--yellow)] font-bold tabular-nums">
                Avg Turnaround: {resolvedTimelineStats.avgTurnaroundLabel}
              </span>
            )}
            <span className="text-[var(--text-dim)] tabular-nums">
              {resolvedTimelineStats.items.length} resolved
            </span>
          </div>
        </div>

        {resolvedTimelineStats.items.length === 0 ? (
          <div className="text-xs text-[var(--text-dim)] font-mono py-3 text-center border border-dashed border-[var(--steel-line)] rounded-lg bg-[var(--panel)]/50">
            No resolved return lifecycles yet — resolve a pending return to track processing turnaround from Logged to Reworked or Scrapped.
          </div>
        ) : (
          <div className="space-y-2.5">
            {(showAllTimelines
              ? resolvedTimelineStats.items
              : resolvedTimelineStats.items.slice(0, 4)
            ).map(item => {
              const prodName = item.productName || item.product || 'Product';
              const retQty = Math.max(1, Number(item.qty ?? item.quantity ?? 1) || 1);
              const itemNet = netLossGainSummary.byReturnId.get(item.id);
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="font-bold text-[var(--text)] font-sans">{prodName}</span>
                      <span className="text-amber-700 dark:text-[var(--yellow)] font-bold tabular-nums">
                        · {retQty} pcs
                      </span>
                      <span className="text-[11px] text-[var(--text-dim)] font-sans">
                        · {item.factory || 'Walk-in Customer'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 flex-wrap font-mono text-[10px]">
                      {item.estimatedProcessingCost && item.estimatedProcessingCost > 0 && (
                        <span className="text-amber-700 dark:text-amber-400 font-semibold tabular-nums">
                          Est. Cost: {fmt(item.estimatedProcessingCost)}
                        </span>
                      )}
                      {itemNet && itemNet.recoveredScrapValue > 0 && (
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">
                          Scrap: {fmt(itemNet.recoveredScrapValue)}
                        </span>
                      )}
                      {itemNet &&
                        (itemNet.estimatedProcessingCost > 0 || itemNet.recoveredScrapValue > 0) && (
                          <span
                            className={`font-bold tabular-nums ${
                              itemNet.outcome === 'gain'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : itemNet.outcome === 'loss'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-[var(--text-dim)]'
                            }`}
                          >
                            Net: {formatSignedCurrency(itemNet.netDifference)}
                          </span>
                        )}
                      {item.originalOrderId && (
                        <span className="text-sky-700 dark:text-sky-400">
                          Order #{item.originalOrderId}
                        </span>
                      )}
                    </div>
                  </div>
                  <ReturnLifecycleTimeline item={item} />
                </div>
              );
            })}

            {resolvedTimelineStats.items.length > 4 && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setShowAllTimelines(!showAllTimelines)}
                  className="px-3 py-1 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-[11px] font-semibold text-amber-700 dark:text-[var(--yellow)] hover:border-[var(--yellow)] cursor-pointer font-mono whitespace-nowrap"
                >
                  {showAllTimelines
                    ? 'Show Fewer Lifecycles'
                    : `Show All ${resolvedTimelineStats.items.length} Resolved Lifecycles`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {onLogReturn && (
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
      )}
    </section>
  );
};
