import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Filter,
  ShieldCheck,
  Truck
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { RawSupplier } from '../types';
import { fmt } from '../utils/helpers';
import {
  calculateSupplierPerformance,
  MeasurementBasis,
  SupplierPerformanceRecord,
  SupplierPunctualityStatus
} from '../utils/supplierPerformance';

interface SupplierPerformanceSectionProps {
  suppliers: RawSupplier[];
  onOpenSupplierLedger: (supplierName: string) => void;
}

type FilterMode = 'all' | 'consistently_late' | 'delayed_any' | 'on_time';
type SortMode = 'late_rate' | 'slowest_avg' | 'most_deliveries' | 'name';

const SLA_PRESETS = [3, 5, 7, 10, 14];

const STATUS_META: Record<
  SupplierPunctualityStatus,
  {
    label: string;
    textColor: string;
    bgColor: string;
    borderColor: string;
    barColor: string;
  }
> = {
  consistently_late: {
    label: 'Consistently Late',
    textColor: 'text-red-400',
    bgColor: 'bg-red-500/12',
    borderColor: 'border-red-500/35',
    barColor: '#DC2626'
  },
  watch: {
    label: 'Occasional Delay',
    textColor: 'text-amber-400',
    bgColor: 'bg-amber-500/12',
    borderColor: 'border-amber-500/35',
    barColor: '#D97706'
  },
  on_time: {
    label: 'On Time',
    textColor: 'text-emerald-400',
    bgColor: 'bg-emerald-500/12',
    borderColor: 'border-emerald-500/35',
    barColor: '#16A34A'
  },
  single_delivery: {
    label: 'Single Entry (1 Gate Pass)',
    textColor: 'text-zinc-300',
    bgColor: 'bg-zinc-500/10',
    borderColor: 'border-zinc-600/40',
    barColor: '#64748B'
  },
  no_deliveries: {
    label: 'No Deliveries',
    textColor: 'text-zinc-400',
    bgColor: 'bg-zinc-500/10',
    borderColor: 'border-zinc-700/40',
    barColor: '#475569'
  }
};

function formatBasisLabel(basis: MeasurementBasis): string {
  switch (basis) {
    case 'order_to_gate':
      return 'Order → Gate Pass';
    case 'gate_interval':
      return 'Gate Pass Cadence';
    case 'mixed':
      return 'Order & Gate Interval';
    default:
      return 'Awaiting 2nd Gate Entry';
  }
}

export const SupplierPerformanceSection: React.FC<SupplierPerformanceSectionProps> = ({
  suppliers,
  onOpenSupplierLedger
}) => {
  const [targetSlaDays, setTargetSlaDays] = useState<number>(5);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('late_rate');
  const [expandedSupplier, setExpandedSupplier] = useState<string | null>(null);

  const summary = useMemo(
    () => calculateSupplierPerformance(suppliers, targetSlaDays),
    [suppliers, targetSlaDays]
  );

  const visibleRecords = useMemo(() => {
    const filtered = summary.records.filter(rec => {
      if (filterMode === 'consistently_late') return rec.status === 'consistently_late';
      if (filterMode === 'delayed_any') {
        return rec.status === 'consistently_late' || rec.status === 'watch';
      }
      if (filterMode === 'on_time') return rec.status === 'on_time';
      return true;
    });

    const priorityWeight: Record<SupplierPunctualityStatus, number> = {
      consistently_late: 4,
      watch: 3,
      on_time: 2,
      single_delivery: 1,
      no_deliveries: 0
    };

    return [...filtered].sort((a, b) => {
      if (sortMode === 'late_rate') {
        if (b.lateRatePct !== a.lateRatePct) return b.lateRatePct - a.lateRatePct;
        if (priorityWeight[b.status] !== priorityWeight[a.status]) {
          return priorityWeight[b.status] - priorityWeight[a.status];
        }
        return (b.avgDeliveryDays ?? -1) - (a.avgDeliveryDays ?? -1);
      }
      if (sortMode === 'slowest_avg') {
        return (b.avgDeliveryDays ?? -1) - (a.avgDeliveryDays ?? -1);
      }
      if (sortMode === 'most_deliveries') {
        return b.deliveryCount - a.deliveryCount;
      }
      return a.supplierName.localeCompare(b.supplierName);
    });
  }, [summary.records, filterMode, sortMode]);

  const chartData = useMemo(() => {
    return summary.records
      .filter(r => r.deliveryCount > 0)
      .slice(0, 12)
      .map(r => ({
        name: r.supplierName.length > 20 ? `${r.supplierName.slice(0, 18)}…` : r.supplierName,
        fullName: r.supplierName,
        avgDays: r.avgDeliveryDays ?? 0,
        maxDays: r.maxDeliveryDays ?? 0,
        lateRatePct: r.lateRatePct,
        lateDeliveriesCount: r.lateDeliveriesCount,
        measuredSamplesCount: r.measuredSamplesCount,
        deliveryCount: r.deliveryCount,
        status: r.status
      }));
  }, [summary.records]);

  const consistentlyLateSuppliers = useMemo(
    () => summary.records.filter(r => r.status === 'consistently_late'),
    [summary.records]
  );

  const renderStatusIndicator = (record: SupplierPerformanceRecord) => {
    const meta = STATUS_META[record.status];
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${meta.bgColor} ${meta.borderColor} ${meta.textColor}`}
      >
        {record.status === 'consistently_late' || record.status === 'watch' ? (
          <AlertTriangle size={11} className="shrink-0" />
        ) : record.status === 'on_time' ? (
          <CheckCircle2 size={11} className="shrink-0" />
        ) : (
          <Clock size={11} className="shrink-0" />
        )}
        <span>{meta.label}</span>
      </span>
    );
  };

  return (
    <section
      id="raw-supplier-performance-section"
      aria-labelledby="supplier-performance-heading"
      className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden"
    >
      {/* Header & SLA Controls */}
      <div className="p-4 sm:p-5 border-b border-[var(--steel-line)] flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[var(--panel-raised)]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Truck size={18} className="text-[var(--yellow)] shrink-0" />
            <h3
              id="supplier-performance-heading"
              className="font-serif font-bold text-base sm:text-lg text-[var(--text)]"
            >
              Supplier Performance & Gate Pass Delivery SLA
            </h3>
            {summary.consistentlyLateCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/15 border border-red-500/35 text-red-400 text-[11px] font-mono font-bold tabular-nums">
                <AlertTriangle size={11} />
                {summary.consistentlyLateCount} Consistently Late
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-dim)] max-w-3xl">
            Measures average delivery turnaround in days from inward gate pass entry dates and logged order/promised dates to flag suppliers repeatedly exceeding the target SLA.
          </p>
        </div>

        {/* Target SLA Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)] flex items-center gap-1">
            <Clock size={12} className="text-[var(--yellow)]" />
            On-Time SLA:
          </span>
          <div className="inline-flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] p-0.5">
            {SLA_PRESETS.map(days => (
              <button
                key={days}
                type="button"
                onClick={() => setTargetSlaDays(days)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold transition cursor-pointer tabular-nums ${
                  targetSlaDays === days
                    ? 'bg-[var(--yellow)] text-black shadow-xs'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1">
            <input
              type="number"
              min={1}
              max={90}
              value={targetSlaDays}
              onChange={e => {
                const parsed = parseInt(e.target.value, 10);
                if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 90) {
                  setTargetSlaDays(parsed);
                }
              }}
              aria-label="Custom on-time SLA threshold in days"
              className="w-10 bg-transparent text-xs font-mono font-bold text-[var(--text)] text-center focus:outline-none tabular-nums"
            />
            <span className="text-[10px] font-mono text-[var(--text-dim)]">days</span>
          </div>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--steel-line)] border-b border-[var(--steel-line)] bg-[var(--panel)]">
        <div className="p-4 flex flex-col justify-between gap-1">
          <span className="text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)]">
            Consistently Late
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                summary.consistentlyLateCount > 0 ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {summary.consistentlyLateCount}
            </span>
            <span className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
              of {summary.trackedSuppliersCount} suppliers
            </span>
          </div>
        </div>

        <div className="p-4 flex flex-col justify-between gap-1">
          <span className="text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)]">
            Fleet Avg Delivery
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono text-[var(--text)] tabular-nums">
              {summary.fleetAvgDeliveryDays !== null ? `${summary.fleetAvgDeliveryDays.toFixed(1)}d` : '—'}
            </span>
            <span className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
              Target ≤ {targetSlaDays}d
            </span>
          </div>
        </div>

        <div className="p-4 flex flex-col justify-between gap-1">
          <span className="text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)]">
            Inward Deliveries
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono text-[var(--text)] tabular-nums">
              {summary.totalDeliveries}
            </span>
            <span className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
              {summary.onTimeCount} on time · {summary.watchCount} watch
            </span>
          </div>
        </div>

        <div className="p-4 flex flex-col justify-between gap-1">
          <span className="text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)]">
            Gate Pass Verified
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono text-amber-400 tabular-nums">
              {summary.gatePassCoveragePct}%
            </span>
            <span className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
              {summary.totalVerifiedGatePasses} / {summary.totalDeliveries} slips
            </span>
          </div>
        </div>
      </div>

      {/* Consistently Late Alert Callout (when triggered) */}
      {consistentlyLateSuppliers.length > 0 && (
        <div className="px-4 py-3 border-b border-[var(--steel-line)] bg-red-950/20 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-red-300">
            <AlertTriangle size={15} className="text-red-400 shrink-0" />
            <span>
              <strong className="font-semibold">Late Supply Alert:</strong>{' '}
              {consistentlyLateSuppliers.map((s, idx) => (
                <React.Fragment key={s.supplierName}>
                  {idx > 0 && ', '}
                  <button
                    type="button"
                    onClick={() => setExpandedSupplier(s.supplierName)}
                    className="underline decoration-red-400/50 hover:text-white font-semibold cursor-pointer"
                  >
                    {s.supplierName}
                  </button>{' '}
                  <span className="font-mono text-red-400 tabular-nums">
                    ({s.avgDeliveryDays?.toFixed(1)}d avg · {s.lateRatePct}% late)
                  </span>
                </React.Fragment>
              ))}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'consistently_late' ? 'all' : 'consistently_late')}
            className="px-2.5 py-1 rounded border border-red-500/40 bg-red-500/15 hover:bg-red-500/25 text-red-300 font-mono text-[11px] font-semibold cursor-pointer transition"
          >
            {filterMode === 'consistently_late' ? 'Show All Suppliers' : 'Focus Late Suppliers'}
          </button>
        </div>
      )}

      {/* Visual Lead Time Chart vs Target SLA */}
      {chartData.length > 0 && (
        <div className="p-4 sm:p-5 border-b border-[var(--steel-line)]">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text)]">
                Average Delivery Time by Supplier vs {targetSlaDays}-Day SLA
              </h4>
              <p className="text-[11px] text-[var(--text-dim)]">
                Bars exceeding the dashed {targetSlaDays}-day threshold indicate overdue supplier turnaround
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--text-dim)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#16A34A] inline-block" /> On Time
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706] inline-block" /> Occasional Delay
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#DC2626] inline-block" /> Consistently Late
              </span>
            </div>
          </div>

          <div className="w-full h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 12, right: 20, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#9CA3AF', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.12)' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#9CA3AF', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  unit="d"
                  allowDecimals={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const row = payload[0].payload;
                    const meta = STATUS_META[row.status as SupplierPunctualityStatus];
                    return (
                      <div className="bg-zinc-950 border border-zinc-700 rounded-lg p-3 shadow-xl text-xs font-mono space-y-1">
                        <div className="font-bold text-white">{row.fullName}</div>
                        <div className={meta.textColor}>{meta.label}</div>
                        <div className="text-zinc-300 tabular-nums">
                          Avg Delivery: <strong className="text-white">{row.avgDays > 0 ? `${row.avgDays} days` : 'Single gate entry'}</strong>
                        </div>
                        {row.measuredSamplesCount > 0 && (
                          <div className="text-zinc-400 tabular-nums">
                            Late Count: {row.lateDeliveriesCount} / {row.measuredSamplesCount} ({row.lateRatePct}%)
                          </div>
                        )}
                        <div className="text-zinc-400 tabular-nums">
                          Total Deliveries: {row.deliveryCount}
                        </div>
                      </div>
                    );
                  }}
                />
                <ReferenceLine
                  y={targetSlaDays}
                  stroke="#F59E0B"
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                  label={{
                    value: `SLA ${targetSlaDays}d`,
                    position: 'insideTopRight',
                    fill: '#F59E0B',
                    fontSize: 10
                  }}
                />
                <Bar dataKey="avgDays" radius={[4, 4, 0, 0]} maxBarSize={56}>
                  {chartData.map(entry => (
                    <Cell
                      key={entry.fullName}
                      fill={STATUS_META[entry.status as SupplierPunctualityStatus].barColor}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Filter & Sort Toolbar */}
      <div className="px-4 py-3 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3 bg-[var(--panel-raised)]/60">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-mono uppercase text-[var(--text-dim)] flex items-center gap-1">
            <Filter size={12} />
            Filter:
          </span>
          {(
            [
              { id: 'all', label: `All (${summary.records.length})` },
              { id: 'consistently_late', label: `Consistently Late (${summary.consistentlyLateCount})` },
              {
                id: 'delayed_any',
                label: `Any Delay (${summary.consistentlyLateCount + summary.watchCount})`
              },
              { id: 'on_time', label: `On Time (${summary.onTimeCount})` }
            ] as { id: FilterMode; label: string }[]
          ).map(btn => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setFilterMode(btn.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition cursor-pointer border tabular-nums ${
                filterMode === btn.id
                  ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                  : 'bg-[var(--panel)] text-[var(--text-dim)] border-[var(--steel-line)] hover:text-[var(--text)]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          <label htmlFor="supplier-perf-sort" className="text-[11px] text-[var(--text-dim)] uppercase">
            Sort:
          </label>
          <select
            id="supplier-perf-sort"
            value={sortMode}
            onChange={e => setSortMode(e.target.value as SortMode)}
            className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1 text-xs text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--yellow)]"
          >
            <option value="late_rate">Worst Late Rate</option>
            <option value="slowest_avg">Slowest Avg Delivery</option>
            <option value="most_deliveries">Most Deliveries</option>
            <option value="name">Supplier Name (A–Z)</option>
          </select>
        </div>
      </div>

      {/* Supplier Performance Breakdown Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/40 text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
              <th className="py-2.5 px-4">Supplier</th>
              <th className="py-2.5 px-3">Punctuality Status</th>
              <th className="py-2.5 px-3 text-right">Avg Delivery Time</th>
              <th className="py-2.5 px-3 text-right">Late Deliveries</th>
              <th className="py-2.5 px-3 text-right">Gate Pass Coverage</th>
              <th className="py-2.5 px-3">Last Gate Entry</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--steel-line)]">
            {visibleRecords.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-[var(--text-dim)] font-mono">
                  No suppliers match the selected filter.
                </td>
              </tr>
            ) : (
              visibleRecords.map(rec => {
                const isExpanded = expandedSupplier === rec.supplierName;
                return (
                  <React.Fragment key={rec.supplierName}>
                    <tr className="hover:bg-[var(--panel-raised)]/50 transition">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[var(--text)]">{rec.supplierName}</div>
                        <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
                          {rec.deliveryCount} deliveries · {formatBasisLabel(rec.measurementBasis)}
                          {rec.totalSuppliedValue > 0 ? ` · ${fmt(rec.totalSuppliedValue)}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3">{renderStatusIndicator(rec)}</td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {rec.avgDeliveryDays !== null ? (
                          <div>
                            <span
                              className={`text-sm font-bold ${
                                rec.avgDeliveryDays > targetSlaDays
                                  ? 'text-red-400'
                                  : 'text-emerald-400'
                              }`}
                            >
                              {rec.avgDeliveryDays.toFixed(1)} days
                            </span>
                            {rec.minDeliveryDays !== null && rec.maxDeliveryDays !== null && (
                              <div className="text-[10px] text-[var(--text-dim)]">
                                {rec.minDeliveryDays}d – {rec.maxDeliveryDays}d range
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[var(--text-dim)]">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {rec.measuredSamplesCount > 0 ? (
                          <div>
                            <span
                              className={`font-bold ${
                                rec.lateDeliveriesCount > 0 ? 'text-red-400' : 'text-[var(--text)]'
                              }`}
                            >
                              {rec.lateDeliveriesCount} / {rec.measuredSamplesCount} ({rec.lateRatePct}%)
                            </span>
                            {rec.avgDelayDays > 0 && (
                              <div className="text-[10px] text-red-400/90">
                                +{rec.avgDelayDays.toFixed(1)}d avg delay
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[var(--text-dim)]">0 measured</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <div className="inline-flex items-center gap-1 justify-end">
                          <ShieldCheck
                            size={12}
                            className={
                              rec.gatePassCoveragePct >= 80
                                ? 'text-emerald-400'
                                : rec.gatePassCoveragePct > 0
                                ? 'text-amber-400'
                                : 'text-zinc-500'
                            }
                          />
                          <span className="font-semibold text-[var(--text)]">
                            {rec.verifiedGatePassCount} / {rec.deliveryCount}
                          </span>
                          <span className="text-[10px] text-[var(--text-dim)]">
                            ({rec.gatePassCoveragePct}%)
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums">
                        {rec.lastGatePassDate ? (
                          <div>
                            <div className="text-[var(--text)]">{rec.lastGatePassDate}</div>
                            {rec.lastGateRef && (
                              <div className="text-[10px] text-amber-400">{rec.lastGateRef}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[var(--text-dim)]">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSupplier(isExpanded ? null : rec.supplierName)
                            }
                            disabled={rec.observations.length === 0}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-mono transition ${
                              rec.observations.length === 0
                                ? 'border-[var(--steel-line)] text-[var(--text-dim)] opacity-40 cursor-not-allowed'
                                : 'border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-[var(--text)] cursor-pointer'
                            }`}
                            title="View individual gate pass delivery intervals"
                          >
                            <span>Gate History</span>
                            {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenSupplierLedger(rec.supplierName)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--panel-raised)] hover:bg-[var(--yellow)] hover:text-black border border-[var(--steel-line)] text-[11px] font-semibold transition cursor-pointer"
                          >
                            <span>Ledger</span>
                            <ExternalLink size={11} />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Expandable Gate Pass Delivery Log */}
                    {isExpanded && rec.observations.length > 0 && (
                      <tr className="bg-[var(--panel-raised)]/40">
                        <td colSpan={7} className="px-4 py-3 border-t border-[var(--steel-line)]">
                          <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-2">
                            Gate Pass Delivery Timings — {rec.supplierName}
                          </div>
                          <div className="overflow-x-auto rounded-lg border border-[var(--steel-line)] bg-[var(--panel)]">
                            <table className="w-full text-left border-collapse text-[11px] font-mono">
                              <thead>
                                <tr className="border-b border-[var(--steel-line)] text-[10px] uppercase text-[var(--text-dim)]">
                                  <th className="py-2 px-3">Delivery / Material</th>
                                  <th className="py-2 px-3">Ref / Order Date</th>
                                  <th className="py-2 px-3">Expected By</th>
                                  <th className="py-2 px-3">Gate Pass Entry Date</th>
                                  <th className="py-2 px-3 text-right">Turnaround</th>
                                  <th className="py-2 px-3 text-right">SLA Evaluation</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--steel-line)]">
                                {rec.observations.map(obs => (
                                  <tr key={obs.entryId}>
                                    <td className="py-2 px-3 font-sans">
                                      <div className="text-[var(--text)] font-medium">{obs.desc}</div>
                                      <div className="text-[10px] font-mono text-[var(--text-dim)]">
                                        {obs.stockName || 'Raw Material'}
                                        {obs.gateRef ? ` · ${obs.gateRef}` : ''}
                                      </div>
                                    </td>
                                    <td className="py-2 px-3 text-[var(--text-dim)] tabular-nums">
                                      <div>{obs.orderOrRefDateLabel}</div>
                                      <div className="text-[9px] uppercase">
                                        {obs.basis === 'order_to_gate' ? 'Order/Entry' : 'Prev Gate Pass'}
                                      </div>
                                    </td>
                                    <td className="py-2 px-3 text-[var(--text-dim)] tabular-nums">
                                      {obs.expectedDateLabel || `≤ ${targetSlaDays}d SLA`}
                                    </td>
                                    <td className="py-2 px-3 text-[var(--text)] tabular-nums">
                                      <div>{obs.gatePassDateLabel}</div>
                                      <div className="text-[9px] text-[var(--text-dim)]">
                                        {obs.hasVerifiedGatePass ? 'Verified Gate Pass' : 'Ledger Gate Date'}
                                      </div>
                                    </td>
                                    <td className="py-2 px-3 text-right font-bold tabular-nums">
                                      <span className={obs.isLate ? 'text-red-400' : 'text-emerald-400'}>
                                        {obs.deliveryDays} days
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums">
                                      {obs.isLate ? (
                                        <span className="text-red-400 font-semibold">
                                          Late (+{obs.delayDays}d over)
                                        </span>
                                      ) : (
                                        <span className="text-emerald-400 font-semibold">On Time</span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
