import React from 'react';
import { Clock, ClipboardCheck, PackageCheck, Flame } from 'lucide-react';
import { ProductReturn } from '../types';
import { parseDMY } from '../utils/helpers';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseLifecycleIso(iso?: string): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

export function getLoggedDateObj(r: ProductReturn): Date | null {
  const fromIso = parseLifecycleIso(r.loggedAt);
  if (fromIso) return fromIso;
  if (!r.date) return null;
  const isoMatch = r.date.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 9, 0, 0);
    return isNaN(d.getTime()) ? null : d;
  }
  const dmy = parseDMY(r.date);
  return dmy && !isNaN(dmy.getTime()) ? dmy : null;
}

export function formatLifecycleStamp(iso?: string, fallbackDate?: string): string {
  const d = parseLifecycleIso(iso);
  if (d) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  if (fallbackDate) return fallbackDate;
  return 'Recorded';
}

export function computeTurnaroundMs(r: ProductReturn): number | null {
  if (r.status !== 'resolved') return null;
  const end = parseLifecycleIso(r.resolvedAt);
  const start = getLoggedDateObj(r);
  if (!end || !start) return null;
  return Math.max(0, end.getTime() - start.getTime());
}

export function formatDurationMs(ms: number | null): string | null {
  if (ms === null || isNaN(ms)) return null;
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return '< 1m';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) {
    return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  }
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
}

interface ReturnLifecycleTimelineProps {
  item: ProductReturn;
  compact?: boolean;
}

export const ReturnLifecycleTimeline: React.FC<ReturnLifecycleTimelineProps> = ({
  item,
  compact = false
}) => {
  const isReworked = item.resolution === 'reworked';
  const loggedText = formatLifecycleStamp(item.loggedAt, item.date);
  const resolvedText = formatLifecycleStamp(item.resolvedAt);
  const durationLabel = formatDurationMs(computeTurnaroundMs(item));

  const accentBorder = isReworked ? 'border-emerald-500/40' : 'border-red-500/40';
  const accentText = isReworked
    ? 'text-emerald-700 dark:text-emerald-400'
    : 'text-red-700 dark:text-red-400';
  const accentLine = isReworked ? 'bg-emerald-500/50' : 'bg-red-500/50';
  const accentIconBg = isReworked
    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
    : 'bg-red-500/15 border-red-500/40 text-red-700 dark:text-red-400';

  return (
    <div
      className={`rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)]/60 ${
        compact ? 'px-3 py-2.5 mt-2' : 'px-3.5 py-3'
      } font-mono`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text-dim)]">
          Return Lifecycle
        </span>
        <span className={`text-[10px] font-bold tabular-nums ${accentText}`}>
          {durationLabel ? `${durationLabel} turnaround` : 'Resolved'}
        </span>
      </div>

      {/* 3-Step Visual Timeline */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-1.5">
        {/* Step 1: Logged */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-6 h-6 rounded-md border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Clock size={12} />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase text-[var(--text)] leading-tight">
              Logged
            </div>
            <div className="text-[10px] text-[var(--text-dim)] tabular-nums leading-tight">
              {loggedText}
            </div>
          </div>
        </div>

        {/* Connector 1 */}
        <div className="hidden sm:block flex-1 h-0.5 bg-[var(--steel-line)] min-w-[16px]" />

        {/* Step 2: QC Review / Reason */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md border border-[var(--steel-line)] bg-[var(--panel)] text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
            <ClipboardCheck size={12} />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase text-[var(--text)] leading-tight">
              QC Review
            </div>
            <div
              className="text-[10px] text-[var(--text-dim)] font-sans truncate max-w-[160px] leading-tight"
              title={item.reason}
            >
              {item.reason || 'Inspected'}
            </div>
          </div>
        </div>

        {/* Connector 2 */}
        <div className={`hidden sm:block flex-1 h-0.5 ${accentLine} min-w-[16px]`} />

        {/* Step 3: Resolution (Reworked or Scrapped) */}
        <div className={`flex items-center gap-2 shrink-0 sm:pl-1 border-l-2 sm:border-l-0 pl-2 ${accentBorder}`}>
          <div className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${accentIconBg}`}>
            {isReworked ? <PackageCheck size={12} /> : <Flame size={12} />}
          </div>
          <div className="min-w-0">
            <div className={`text-[10px] font-bold uppercase leading-tight ${accentText}`}>
              {isReworked ? 'Reworked' : 'Scrapped'}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] tabular-nums leading-tight">
              {item.resolvedAt ? resolvedText : 'Completed'}
            </div>
          </div>
        </div>
      </div>

      {item.resolutionNotes && (
        <div className="text-[10px] text-[var(--text-dim)] font-sans mt-2 pt-1.5 border-t border-[var(--steel-line)]/70 truncate">
          Note: <span className="text-[var(--text)]">{item.resolutionNotes}</span>
        </div>
      )}
    </div>
  );
};
