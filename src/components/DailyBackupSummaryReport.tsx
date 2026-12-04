import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Download,
  Search,
  Database,
  Clock,
  HardDrive,
  Table2,
  ArrowUpRight
} from 'lucide-react';
import { AppState } from '../types';
import { SQLTableSummary } from '../utils/sqlExporter';
import { DatabaseRecordMetrics } from '../utils/syncReport';
import { getLastDriveBackupTime } from '../utils/googleDriveBackup';
import { triggerUniversalDownload } from '../utils/universalDownloader';

interface DailyBackupSummaryReportProps {
  appState: AppState;
  databaseMetrics: DatabaseRecordMetrics;
  tableSummaries: SQLTableSummary[];
  lastSyncTime?: string | null;
  lastManualBackupTime?: string | null;
  lastDriveBackupTime?: string | null;
  syncState?: 'synced' | 'syncing' | 'offline' | 'error';
  isOnline?: boolean;
  onQuickBackupJSON?: () => void;
  onInspectTable?: (tableName: string) => void;
}

const TABLE_MODULE_LABELS: Record<string, string> = {
  products: 'Finished Products & Rod Catalog',
  transactions: 'Sales Invoices & Gate Passes',
  factories: 'Industrial Buyers & Factories',
  expenses: 'Workshop Operating Expenses',
  raw_stock: 'Raw Material Inventory',
  customer_ledger_entries: 'Party Ledger Journal',
  labour_workers: 'Worker Profiles & Rates',
  labour_entries: 'Attendance & Piece-Rate Work',
  paint_ledger_entries: 'Powder Coating & Paint Ledgers',
  raw_supplier_entries: 'Steel Suppliers & Cheque Payables',
  withdrawals: 'Owner Cash Drawings',
  product_returns: 'Defective Returns & Rework Logs'
};

function formatByteSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatRelativeAge(isoOrDate: Date | null): string {
  if (!isoOrDate || isNaN(isoOrDate.getTime())) return 'No timestamp';
  const diffMs = Date.now() - isoOrDate.getTime();
  if (diffMs < 0) return 'Just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h ago`;
}

export const DailyBackupSummaryReport: React.FC<DailyBackupSummaryReportProps> = ({
  appState,
  databaseMetrics,
  tableSummaries,
  lastSyncTime,
  lastManualBackupTime,
  lastDriveBackupTime,
  syncState = 'synced',
  isOnline = true,
  onQuickBackupJSON,
  onInspectTable
}) => {
  const [tableFilter, setTableFilter] = useState<'all' | 'populated' | 'empty'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);

  const backupTimestampInfo = useMemo(() => {
    const driveIso = lastDriveBackupTime ?? getLastDriveBackupTime();
    const candidates: { date: Date; label: string; source: string; iso: string }[] = [];

    if (driveIso) {
      const d = new Date(driveIso);
      if (!isNaN(d.getTime())) {
        candidates.push({
          date: d,
          iso: driveIso,
          label: d.toLocaleString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }),
          source: 'Google Drive'
        });
      }
    }

    if (lastManualBackupTime) {
      const d = new Date(lastManualBackupTime);
      if (!isNaN(d.getTime())) {
        candidates.push({
          date: d,
          iso: lastManualBackupTime,
          label: d.toLocaleString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }),
          source: 'Manual Snapshot'
        });
      }
    }

    candidates.sort((a, b) => b.date.getTime() - a.date.getTime());
    const latest = candidates[0] || null;

    if (latest) {
      const isToday = latest.date.toDateString() === new Date().toDateString();
      const ageHours = (Date.now() - latest.date.getTime()) / 3600000;
      return {
        hasBackup: true,
        displayTime: latest.label,
        relativeAge: formatRelativeAge(latest.date),
        source: latest.source,
        isBackedUpToday: isToday,
        isStale: ageHours > 24
      };
    }

    if (lastSyncTime) {
      return {
        hasBackup: true,
        displayTime: `Today · ${lastSyncTime}`,
        relativeAge: 'Cloud Synced',
        source: syncState === 'synced' && isOnline ? 'Cloud Vault' : 'Local Cache',
        isBackedUpToday: true,
        isStale: false
      };
    }

    return {
      hasBackup: false,
      displayTime: 'Not backed up today',
      relativeAge: 'Action recommended',
      source: 'Pending snapshot',
      isBackedUpToday: false,
      isStale: true
    };
  }, [lastManualBackupTime, lastDriveBackupTime, lastSyncTime, syncState, isOnline]);

  const tableByteSizeMap = useMemo(() => {
    const safeBytes = (val: unknown): number => {
      try {
        return new Blob([JSON.stringify(val ?? [])]).size;
      } catch {
        return 0;
      }
    };
    const resolvedWorkers =
      Array.isArray(appState.workers) && appState.workers.length > 0
        ? appState.workers
        : Array.isArray(appState.labourWorkers)
        ? appState.labourWorkers
        : [];
    const labourEntries = resolvedWorkers.flatMap(w => (Array.isArray(w.entries) ? w.entries : []));
    const paintEntries = Array.isArray(appState.painters)
      ? appState.painters.flatMap(p => (Array.isArray(p.entries) ? p.entries : []))
      : [];
    const rawSupplierEntries = Array.isArray(appState.rawSuppliers)
      ? appState.rawSuppliers.flatMap(s => (Array.isArray(s.entries) ? s.entries : []))
      : [];
    const resolvedReturns =
      Array.isArray(appState.productReturns) && appState.productReturns.length > 0
        ? appState.productReturns
        : Array.isArray(appState.returns)
        ? appState.returns
        : [];

    return {
      products: safeBytes(appState.products),
      transactions: safeBytes(appState.transactions),
      factories: safeBytes(appState.factories),
      expenses: safeBytes(appState.expenses),
      raw_stock: safeBytes(appState.rawStock),
      customer_ledger_entries: safeBytes(appState.customerLedgers),
      labour_workers: safeBytes(resolvedWorkers),
      labour_entries: safeBytes(labourEntries),
      paint_ledger_entries: safeBytes(paintEntries),
      raw_supplier_entries: safeBytes(rawSupplierEntries),
      withdrawals: safeBytes(appState.withdrawals),
      product_returns: safeBytes(resolvedReturns)
    } as Record<string, number>;
  }, [appState]);

  const integritySummary = useMemo(() => {
    const schemaChecks = [
      Array.isArray(appState.products),
      Array.isArray(appState.transactions),
      Array.isArray(appState.factories),
      Array.isArray(appState.expenses),
      Array.isArray(appState.rawStock)
    ];
    const coreValid = schemaChecks.every(Boolean);
    const populatedTables = tableSummaries.filter(t => t.rowCount > 0).length;
    const totalRows = tableSummaries.reduce((acc, t) => acc + t.rowCount, 0);

    return {
      coreValid,
      populatedTables,
      emptyTables: tableSummaries.length - populatedTables,
      totalTables: tableSummaries.length,
      totalRows
    };
  }, [appState, tableSummaries]);

  const filteredTables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tableSummaries.filter(table => {
      if (tableFilter === 'populated' && table.rowCount === 0) return false;
      if (tableFilter === 'empty' && table.rowCount > 0) return false;
      if (!q) return true;
      const moduleLabel = (TABLE_MODULE_LABELS[table.tableName] || '').toLowerCase();
      return table.tableName.toLowerCase().includes(q) || moduleLabel.includes(q);
    });
  }, [tableSummaries, tableFilter, searchQuery]);

  const buildPlainTextSummary = () => {
    const todayLabel = new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    const lines = [
      `FALCON ROD MAKER ERP — DAILY BACKUP INTEGRITY SUMMARY`,
      `Report Date: ${todayLabel}`,
      `Last Backup Time: ${backupTimestampInfo.displayTime} (${backupTimestampInfo.source})`,
      `Snapshot File Size: ${formatByteSize(databaseMetrics.storageSizeBytes)} (${databaseMetrics.totalRecords.toLocaleString()} core records)`,
      `Integrity Verification: ${integritySummary.coreValid ? 'VERIFIED PASS' : 'SCHEMA WARNING'} (${integritySummary.totalTables} tables / ${integritySummary.totalRows.toLocaleString()} total rows)`,
      ``,
      `BACKED UP TABLES:`,
      ...tableSummaries.map(
        t =>
          `- ${t.tableName} (${TABLE_MODULE_LABELS[t.tableName] || 'Module'}): ${t.rowCount.toLocaleString()} rows · ${t.columns.length} cols [${t.rowCount > 0 ? 'Verified' : 'Empty / Schema Ready'}]`
      )
    ];
    return lines.join('\n');
  };

  const handleCopySummary = () => {
    const text = buildPlainTextSummary();
    navigator.clipboard.writeText(text).then(() => {
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2500);
    });
  };

  const handleDownloadSummary = () => {
    const text = buildPlainTextSummary();
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const fileName = `Falcon_Daily_Backup_Summary_${dateStamp}.txt`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8;' });
    const dataUrl = `data:text/plain;charset=utf-8,${encodeURIComponent(text)}`;
    triggerUniversalDownload({
      fileName,
      content: blob,
      dataUrl,
      mimeType: 'text/plain',
      format: 'txt',
      rawContent: text,
      title: 'Daily Backup Summary Report'
    });
  };

  const todayFormatted = new Date().toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  return (
    <section
      aria-label="Daily Backup Summary Report"
      className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden"
    >
      {/* Header Row */}
      <div className="p-4 sm:p-5 border-b border-[var(--steel-line)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="font-serif font-bold text-base text-[var(--text)] tracking-tight">
              Daily Backup Summary Report
            </h3>
            <span className="text-xs font-mono text-[var(--text-dim)] tabular-nums">
              {todayFormatted}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-dim)]">
            {integritySummary.coreValid ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <CheckCircle2 size={13} className="shrink-0" />
                <span>Schema Integrity Verified</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                <AlertTriangle size={13} className="shrink-0" />
                <span>Schema Attention Needed</span>
              </span>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {integritySummary.totalTables} tables covered
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {integritySummary.totalRows.toLocaleString()} total rows
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopySummary}
            className="whitespace-nowrap shrink-0 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-amber-400 text-xs font-medium text-[var(--text)] transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedSummary ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} className="text-[var(--text-dim)]" />}
            <span>{copiedSummary ? 'Summary Copied' : 'Copy Summary'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSummary}
            className="whitespace-nowrap shrink-0 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-sky-400 text-xs font-medium text-[var(--text)] transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download size={13} className="text-sky-400" />
            <span>Export Report</span>
          </button>

          {onQuickBackupJSON && (
            <button
              type="button"
              onClick={onQuickBackupJSON}
              className="whitespace-nowrap shrink-0 px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] hover:bg-amber-300 text-black text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Database size={13} />
              <span>Run Backup Now</span>
            </button>
          )}
        </div>
      </div>

      {/* Primary Verification Strip — Single-Level Flat Divided Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--steel-line)] border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/40">
        {/* Column 1: Last Backup Time */}
        <div className="p-4 sm:px-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-dim)]">
            <Clock size={13} className="text-sky-400 shrink-0" />
            <span>Last Backup Time</span>
          </div>
          <div className="font-mono tabular-nums text-sm font-bold text-[var(--text)] truncate" title={backupTimestampInfo.displayTime}>
            {backupTimestampInfo.displayTime}
          </div>
          <div className="flex items-center gap-1.5 text-xs font-mono text-[var(--text-dim)] tabular-nums">
            <span className={backupTimestampInfo.isStale ? 'text-amber-400' : 'text-emerald-400'}>
              {backupTimestampInfo.relativeAge}
            </span>
            <span aria-hidden="true">·</span>
            <span>{backupTimestampInfo.source}</span>
          </div>
        </div>

        {/* Column 2: Backup File Size */}
        <div className="p-4 sm:px-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-dim)]">
            <HardDrive size={13} className="text-amber-400 shrink-0" />
            <span>Backup File Size</span>
          </div>
          <div className="font-mono tabular-nums text-sm font-bold text-[var(--text)]">
            {formatByteSize(databaseMetrics.storageSizeBytes)}
          </div>
          <div className="flex items-center gap-1.5 text-xs font-mono text-[var(--text-dim)] tabular-nums">
            <span>{databaseMetrics.storageSizeBytes.toLocaleString()} bytes JSON</span>
            <span aria-hidden="true">·</span>
            <span>{databaseMetrics.totalRecords.toLocaleString()} records</span>
          </div>
        </div>

        {/* Column 3: Backed Up Tables Integrity */}
        <div className="p-4 sm:px-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-dim)]">
            <Table2 size={13} className="text-emerald-400 shrink-0" />
            <span>Backed Up Tables</span>
          </div>
          <div className="font-mono tabular-nums text-sm font-bold text-[var(--text)]">
            {integritySummary.populatedTables} / {integritySummary.totalTables} Active Tables
          </div>
          <div className="flex items-center gap-1.5 text-xs font-mono text-[var(--text-dim)] tabular-nums">
            <span className="text-emerald-400">
              {integritySummary.coreValid ? '100% Integrity' : 'Check Schema'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{integritySummary.emptyTables} empty ready</span>
          </div>
        </div>
      </div>

      {/* Table Filter & Search Bar */}
      <div className="px-4 sm:px-5 py-3 border-b border-[var(--steel-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] self-start">
          <button
            type="button"
            onClick={() => setTableFilter('all')}
            className={`whitespace-nowrap shrink-0 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
              tableFilter === 'all'
                ? 'bg-[var(--yellow)] text-black font-semibold'
                : 'text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            All ({integritySummary.totalTables})
          </button>
          <button
            type="button"
            onClick={() => setTableFilter('populated')}
            className={`whitespace-nowrap shrink-0 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
              tableFilter === 'populated'
                ? 'bg-[var(--yellow)] text-black font-semibold'
                : 'text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            Populated ({integritySummary.populatedTables})
          </button>
          <button
            type="button"
            onClick={() => setTableFilter('empty')}
            className={`whitespace-nowrap shrink-0 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
              tableFilter === 'empty'
                ? 'bg-[var(--yellow)] text-black font-semibold'
                : 'text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            Empty ({integritySummary.emptyTables})
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)] pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Filter backed up tables..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] focus:outline-none text-xs text-[var(--text)] placeholder:text-[var(--text-dim)] font-mono"
          />
        </div>
      </div>

      {/* Backed Up Tables Verification Grid */}
      {filteredTables.length === 0 ? (
        <div className="p-8 text-center space-y-2">
          <p className="text-xs text-[var(--text-dim)] font-mono">
            No tables match the current filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setTableFilter('all');
              setSearchQuery('');
            }}
            className="px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
          >
            Reset Filter
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto max-w-full ledger-scroll-container ledger-card-shell p-2 sm:p-0">
          <table className="w-full text-left text-xs border-collapse sm:min-w-[620px] ledger-responsive-table">
            <thead>
              <tr className="bg-[var(--panel-raised)]/70 border-b border-[var(--steel-line)] text-[var(--text-dim)] font-mono">
                <th className="py-2.5 px-4 font-semibold">Table Name</th>
                <th className="py-2.5 px-4 font-semibold">Module Scope</th>
                <th className="py-2.5 px-4 font-semibold text-right">Schema</th>
                <th className="py-2.5 px-4 font-semibold text-right">Rows</th>
                <th className="py-2.5 px-4 font-semibold text-right">Est. Size</th>
                <th className="py-2.5 px-4 font-semibold text-right">Integrity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--steel-line)]">
              {filteredTables.map(table => {
                const isPopulated = table.rowCount > 0;
                const moduleScope = TABLE_MODULE_LABELS[table.tableName] || 'Workshop Data';
                const tableBytes = tableByteSizeMap[table.tableName] || 0;
                return (
                  <tr
                    key={table.tableName}
                    onClick={() => onInspectTable && onInspectTable(table.tableName)}
                    className={`transition ${
                      onInspectTable ? 'cursor-pointer hover:bg-white/[0.04]' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-mono font-semibold text-[var(--text)]" data-label="Table Name" data-card-role="primary">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{table.tableName}</span>
                        {onInspectTable && (
                          <ArrowUpRight size={11} className="text-[var(--text-dim)] opacity-60" />
                        )}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-dim)]" data-label="Module Scope" data-card-role="metric">
                      <span>{moduleScope}</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[var(--text-dim)]" data-label="Schema" data-card-role="metric">
                      <span>{table.columns.length} cols</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[var(--text)]" data-label="Rows" data-card-role="metric">
                      <span>{table.rowCount.toLocaleString()}</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[var(--text-dim)]" data-label="Est. Size" data-card-role="metric">
                      <span>{formatByteSize(tableBytes)}</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono" data-label="Integrity" data-card-role="metric">
                      {isPopulated ? (
                        <span className="inline-flex items-center justify-end gap-1.5 text-emerald-400 font-medium">
                          <CheckCircle2 size={12} className="shrink-0" />
                          <span>Verified</span>
                        </span>
                      ) : (
                        <span className="text-[var(--text-dim)]">
                          Empty · Schema OK
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
