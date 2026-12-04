import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Copy,
  Check,
  Search,
  Hash,
  Database
} from 'lucide-react';
import { AppState } from '../types';

interface DatabaseHealthDashboardProps {
  appState: AppState;
  onJumpToTab?: (tab: 'cloud_status' | 'sql_export' | 'json_backup') => void;
}

type AnomalySeverity = 'critical' | 'warning';

type DatasetCategory =
  | 'Transactions'
  | 'Customer Ledgers'
  | 'Labour Ledgers'
  | 'Paint Ledgers'
  | 'Supplier Ledgers'
  | 'Scrap & Custom Ledgers';

interface HealthAnomaly {
  key: string;
  severity: AnomalySeverity;
  dataset: DatasetCategory;
  recordId: string;
  isMissingId: boolean;
  partyOrSummary: string;
  recordDate: string;
  issue: string;
  detail: string;
  rowChecksum: string;
}

interface DatasetChecksumSummary {
  dataset: DatasetCategory;
  recordCount: number;
  checksum: string;
  criticalCount: number;
  warningCount: number;
}

/**
 * Deterministic 32-bit FNV-1a checksum formatted as uppercase 8-char hex digest.
 */
function computeFNV1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `0x${(hash >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

export const DatabaseHealthDashboard: React.FC<DatabaseHealthDashboardProps> = ({
  appState,
  onJumpToTab
}) => {
  const [scanNonce, setScanNonce] = useState(0);
  const [lastScannedAt, setLastScannedAt] = useState<Date>(() => new Date());
  const [datasetFilter, setDatasetFilter] = useState<'all' | DatasetCategory>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | AnomalySeverity>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedReport, setCopiedReport] = useState(false);

  const healthReport = useMemo(() => {
    // scanNonce triggers explicit re-verification on user demand
    void scanNonce;

    const anomalies: HealthAnomaly[] = [];

    // 1. Transactions validation & checksum
    const txns = Array.isArray(appState.transactions) ? appState.transactions : [];
    const seenTxnIds = new Set<string>();
    let txnCrit = 0;
    let txnWarn = 0;

    const txnDigestChunks = txns.map((txn, idx) => {
      const rawId = typeof txn?.id === 'string' ? txn.id.trim() : String(txn?.id ?? '').trim();
      const total = Number(txn?.total);
      const itemCount = Number(txn?.itemCount);
      const writtenOff = txn?.writtenOff !== undefined ? Number(txn.writtenOff) : 0;
      const dateStr = typeof txn?.date === 'string' ? txn.date.trim() : '';
      const party = txn?.factory || txn?.itemsSummary || `Order Row #${idx + 1}`;
      const rowHash = computeFNV1aHex(
        `${rawId}|${dateStr}|${txn?.total}|${txn?.itemCount}|${txn?.paid}|${txn?.factory || ''}`
      );

      if (!rawId) {
        txnCrit++;
        anomalies.push({
          key: `txn-missing-id-${idx}`,
          severity: 'critical',
          dataset: 'Transactions',
          recordId: 'Missing ID',
          isMissingId: true,
          partyOrSummary: String(party),
          recordDate: dateStr || 'No date',
          issue: 'Missing Transaction ID',
          detail: `Row #${idx + 1} has an empty or undefined transaction identifier`,
          rowChecksum: rowHash
        });
      } else if (seenTxnIds.has(rawId)) {
        txnCrit++;
        anomalies.push({
          key: `txn-dup-id-${rawId}-${idx}`,
          severity: 'critical',
          dataset: 'Transactions',
          recordId: rawId,
          isMissingId: false,
          partyOrSummary: String(party),
          recordDate: dateStr || 'No date',
          issue: 'Duplicate Transaction ID',
          detail: `ID "${rawId}" appears more than once in transactions`,
          rowChecksum: rowHash
        });
      } else {
        seenTxnIds.add(rawId);
      }

      if (isNaN(total) || total < 0) {
        txnCrit++;
        anomalies.push({
          key: `txn-neg-total-${idx}`,
          severity: 'critical',
          dataset: 'Transactions',
          recordId: rawId || `Row #${idx + 1}`,
          isMissingId: !rawId,
          partyOrSummary: String(party),
          recordDate: dateStr || 'No date',
          issue: 'Negative or Invalid Total',
          detail: isNaN(total) ? 'Total is NaN/undefined' : `Total is negative (${total.toLocaleString()})`,
          rowChecksum: rowHash
        });
      }

      if (isNaN(writtenOff) || writtenOff < 0) {
        txnWarn++;
        anomalies.push({
          key: `txn-neg-writeoff-${idx}`,
          severity: 'warning',
          dataset: 'Transactions',
          recordId: rawId || `Row #${idx + 1}`,
          isMissingId: !rawId,
          partyOrSummary: String(party),
          recordDate: dateStr || 'No date',
          issue: 'Negative Written-Off Amount',
          detail: `Written-off value is ${txn.writtenOff}`,
          rowChecksum: rowHash
        });
      }

      if (!isNaN(itemCount) && itemCount < 0) {
        txnCrit++;
        anomalies.push({
          key: `txn-neg-qty-${idx}`,
          severity: 'critical',
          dataset: 'Transactions',
          recordId: rawId || `Row #${idx + 1}`,
          isMissingId: !rawId,
          partyOrSummary: String(party),
          recordDate: dateStr || 'No date',
          issue: 'Negative Item Quantity',
          detail: `itemCount recorded as ${itemCount}`,
          rowChecksum: rowHash
        });
      } else if (total > 0 && (!itemCount || itemCount === 0)) {
        txnWarn++;
        anomalies.push({
          key: `txn-zero-qty-${idx}`,
          severity: 'warning',
          dataset: 'Transactions',
          recordId: rawId || `Row #${idx + 1}`,
          isMissingId: !rawId,
          partyOrSummary: String(party),
          recordDate: dateStr || 'No date',
          issue: 'Zero Quantity with Non-Zero Total',
          detail: `Total is ${total.toLocaleString()} while itemCount is 0`,
          rowChecksum: rowHash
        });
      }

      if (!dateStr) {
        txnWarn++;
        anomalies.push({
          key: `txn-missing-date-${idx}`,
          severity: 'warning',
          dataset: 'Transactions',
          recordId: rawId || `Row #${idx + 1}`,
          isMissingId: !rawId,
          partyOrSummary: String(party),
          recordDate: 'Missing',
          issue: 'Missing Transaction Date',
          detail: 'Transaction date field is blank',
          rowChecksum: rowHash
        });
      }

      return rowHash;
    });
    const txnChecksum = computeFNV1aHex(`TXN:${txns.length}:${txnDigestChunks.join(',')}`);

    // Helper to validate ledger entry collections cleanly
    const validateLedgerGroup = (
      dataset: DatasetCategory,
      accounts: { name: string; entries?: any[] }[],
      options?: { allowZeroAttendance?: boolean }
    ): DatasetChecksumSummary => {
      const seenEntryIds = new Set<string>();
      const rowHashes: string[] = [];
      let totalEntries = 0;
      let crit = 0;
      let warn = 0;

      accounts.forEach((acc, accIdx) => {
        const partyName = acc?.name?.trim() || `Unnamed Party #${accIdx + 1}`;
        const entries = Array.isArray(acc?.entries) ? acc.entries : [];

        entries.forEach((entry, entryIdx) => {
          totalEntries++;
          const rawId = typeof entry?.id === 'string' ? entry.id.trim() : String(entry?.id ?? '').trim();
          const debit = entry?.debit !== undefined ? Number(entry.debit) : 0;
          const credit = entry?.credit !== undefined ? Number(entry.credit) : 0;
          const dateStr = typeof entry?.date === 'string' ? entry.date.trim() : '';
          const descStr = String(entry?.desc || entry?.note || entry?.stockName || entry?.workType || '').trim();
          const rowHash = computeFNV1aHex(
            `${dataset}|${partyName}|${rawId}|${dateStr}|${entry?.debit}|${entry?.credit}|${descStr}`
          );
          rowHashes.push(rowHash);

          if (!rawId) {
            crit++;
            anomalies.push({
              key: `${dataset}-missing-id-${accIdx}-${entryIdx}`,
              severity: 'critical',
              dataset,
              recordId: 'Missing ID',
              isMissingId: true,
              partyOrSummary: descStr ? `${partyName} — ${descStr}` : partyName,
              recordDate: dateStr || 'No date',
              issue: 'Missing Ledger Entry ID',
              detail: `Entry #${entryIdx + 1} under "${partyName}" has no ID`,
              rowChecksum: rowHash
            });
          } else if (seenEntryIds.has(rawId)) {
            warn++;
            anomalies.push({
              key: `${dataset}-dup-id-${rawId}-${accIdx}-${entryIdx}`,
              severity: 'warning',
              dataset,
              recordId: rawId,
              isMissingId: false,
              partyOrSummary: descStr ? `${partyName} — ${descStr}` : partyName,
              recordDate: dateStr || 'No date',
              issue: 'Duplicate Entry ID',
              detail: `ID "${rawId}" is repeated in ${dataset}`,
              rowChecksum: rowHash
            });
          } else {
            seenEntryIds.add(rawId);
          }

          if (isNaN(debit) || debit < 0) {
            crit++;
            anomalies.push({
              key: `${dataset}-neg-debit-${accIdx}-${entryIdx}`,
              severity: 'critical',
              dataset,
              recordId: rawId || `${partyName} #${entryIdx + 1}`,
              isMissingId: !rawId,
              partyOrSummary: descStr ? `${partyName} — ${descStr}` : partyName,
              recordDate: dateStr || 'No date',
              issue: 'Negative or Invalid Debit',
              detail: isNaN(debit) ? 'Debit is NaN' : `Debit recorded as ${debit.toLocaleString()}`,
              rowChecksum: rowHash
            });
          }

          if (isNaN(credit) || credit < 0) {
            crit++;
            anomalies.push({
              key: `${dataset}-neg-credit-${accIdx}-${entryIdx}`,
              severity: 'critical',
              dataset,
              recordId: rawId || `${partyName} #${entryIdx + 1}`,
              isMissingId: !rawId,
              partyOrSummary: descStr ? `${partyName} — ${descStr}` : partyName,
              recordDate: dateStr || 'No date',
              issue: 'Negative or Invalid Credit',
              detail: isNaN(credit) ? 'Credit is NaN' : `Credit recorded as ${credit.toLocaleString()}`,
              rowChecksum: rowHash
            });
          }

          if (!dateStr) {
            warn++;
            anomalies.push({
              key: `${dataset}-missing-date-${accIdx}-${entryIdx}`,
              severity: 'warning',
              dataset,
              recordId: rawId || `${partyName} #${entryIdx + 1}`,
              isMissingId: !rawId,
              partyOrSummary: descStr ? `${partyName} — ${descStr}` : partyName,
              recordDate: 'Missing',
              issue: 'Missing Entry Date',
              detail: `Entry under "${partyName}" has a blank date`,
              rowChecksum: rowHash
            });
          }

          const isAttendanceZero =
            options?.allowZeroAttendance &&
            (entry?.kind === 'attendance' || entry?.status === 'absent' || entry?.status === 'leave');

          if (!isAttendanceZero && !isNaN(debit) && !isNaN(credit) && debit === 0 && credit === 0) {
            warn++;
            anomalies.push({
              key: `${dataset}-zero-amt-${accIdx}-${entryIdx}`,
              severity: 'warning',
              dataset,
              recordId: rawId || `${partyName} #${entryIdx + 1}`,
              isMissingId: !rawId,
              partyOrSummary: descStr ? `${partyName} — ${descStr}` : partyName,
              recordDate: dateStr || 'No date',
              issue: 'Zero Debit & Credit Entry',
              detail: `Both debit and credit are 0 for "${partyName}"`,
              rowChecksum: rowHash
            });
          }
        });
      });

      return {
        dataset,
        recordCount: totalEntries,
        checksum: computeFNV1aHex(`${dataset}:${totalEntries}:${rowHashes.join(',')}`),
        criticalCount: crit,
        warningCount: warn
      };
    };

    // Normalize customerLedgers (array or record map fallback)
    const customerAccounts = Array.isArray(appState.customerLedgers)
      ? appState.customerLedgers
      : Object.entries((appState.customerLedgers || {}) as Record<string, any>).map(([k, v]) => ({
          name: v?.name || k,
          entries: Array.isArray(v?.entries) ? v.entries : []
        }));

    const resolvedWorkers =
      Array.isArray(appState.workers) && appState.workers.length > 0
        ? appState.workers
        : Array.isArray(appState.labourWorkers)
        ? appState.labourWorkers
        : [];

    const customerSummary = validateLedgerGroup('Customer Ledgers', customerAccounts);
    const labourSummary = validateLedgerGroup('Labour Ledgers', resolvedWorkers, { allowZeroAttendance: true });
    const paintSummary = validateLedgerGroup('Paint Ledgers', Array.isArray(appState.painters) ? appState.painters : []);
    const supplierSummary = validateLedgerGroup(
      'Supplier Ledgers',
      Array.isArray(appState.rawSuppliers) ? appState.rawSuppliers : []
    );

    const combinedOtherLedgers = [
      ...(Array.isArray(appState.scrapBuyers) ? appState.scrapBuyers : []),
      ...(Array.isArray(appState.customLedgersList) ? appState.customLedgersList : [])
    ];
    const otherLedgerSummary = validateLedgerGroup('Scrap & Custom Ledgers', combinedOtherLedgers);

    const datasets: DatasetChecksumSummary[] = [
      {
        dataset: 'Transactions',
        recordCount: txns.length,
        checksum: txnChecksum,
        criticalCount: txnCrit,
        warningCount: txnWarn
      },
      customerSummary,
      labourSummary,
      paintSummary,
      supplierSummary,
      otherLedgerSummary
    ];

    const totalRecordsScanned = datasets.reduce((acc, d) => acc + d.recordCount, 0);
    const totalCritical = anomalies.filter(a => a.severity === 'critical').length;
    const totalWarnings = anomalies.filter(a => a.severity === 'warning').length;
    const masterChecksum = computeFNV1aHex(
      datasets.map(d => `${d.dataset}:${d.recordCount}:${d.checksum}`).join('|')
    );

    // Health score penalizes critical anomalies more heavily than minor warnings
    const rawHealth =
      totalRecordsScanned === 0
        ? 100
        : Math.max(
            0,
            Math.round(((totalRecordsScanned - totalCritical - totalWarnings * 0.35) / totalRecordsScanned) * 1000) / 10
          );

    return {
      datasets,
      anomalies,
      totalRecordsScanned,
      totalCritical,
      totalWarnings,
      masterChecksum,
      healthScore: Math.min(100, rawHealth)
    };
  }, [appState, scanNonce]);

  const filteredAnomalies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return healthReport.anomalies.filter(item => {
      if (datasetFilter !== 'all' && item.dataset !== datasetFilter) return false;
      if (severityFilter !== 'all' && item.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        item.recordId.toLowerCase().includes(q) ||
        item.partyOrSummary.toLowerCase().includes(q) ||
        item.issue.toLowerCase().includes(q) ||
        item.detail.toLowerCase().includes(q) ||
        item.dataset.toLowerCase().includes(q)
      );
    });
  }, [healthReport.anomalies, datasetFilter, severityFilter, searchQuery]);

  const handleRerunValidation = () => {
    setScanNonce(n => n + 1);
    setLastScannedAt(new Date());
  };

  const handleCopyAuditReport = () => {
    const lines = [
      `FALCON ROD MAKER ERP — DATABASE HEALTH & CHECKSUM AUDIT`,
      `Scanned At: ${lastScannedAt.toLocaleString()}`,
      `Master Checksum (FNV-1a): ${healthReport.masterChecksum}`,
      `Records Validated: ${healthReport.totalRecordsScanned.toLocaleString()}`,
      `Health Score: ${healthReport.healthScore}% (${healthReport.totalCritical} critical, ${healthReport.totalWarnings} warnings)`,
      ``,
      `DATASET CHECKSUMS:`,
      ...healthReport.datasets.map(
        d =>
          `- ${d.dataset}: ${d.recordCount.toLocaleString()} rows · ${d.checksum} · ${d.criticalCount} critical / ${d.warningCount} warnings`
      ),
      ``,
      `DETECTED ANOMALIES (${healthReport.anomalies.length}):`,
      ...(healthReport.anomalies.length === 0
        ? ['None — all records verified clean.']
        : healthReport.anomalies.map(
            a =>
              `- [${a.severity.toUpperCase()}] ${a.dataset} | ID: ${a.recordId} | ${a.issue}: ${a.detail} (${a.rowChecksum})`
          ))
    ];
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2500);
    });
  };

  return (
    <div className="space-y-5">
      {/* Header Panel */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            {healthReport.totalCritical > 0 ? (
              <ShieldAlert size={20} className="text-rose-400 shrink-0" />
            ) : healthReport.totalWarnings > 0 ? (
              <AlertTriangle size={20} className="text-amber-400 shrink-0" />
            ) : (
              <ShieldCheck size={20} className="text-emerald-400 shrink-0" />
            )}
            <h3 className="font-serif font-bold text-base text-[var(--text)]">
              Database Health Dashboard
            </h3>
            <span className="text-xs font-mono text-[var(--text-dim)] tabular-nums">
              · Verified {lastScannedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          </div>
          <p className="text-xs text-[var(--text-dim)] font-sans">
            Deterministic FNV-1a checksum validation across all transactions and workshop ledger entries, flagging missing IDs, duplicates, and negative totals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyAuditReport}
            className="whitespace-nowrap shrink-0 px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-amber-400 text-xs font-medium text-[var(--text)] transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedReport ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} className="text-[var(--text-dim)]" />}
            <span>{copiedReport ? 'Audit Copied' : 'Copy Audit'}</span>
          </button>

          <button
            type="button"
            onClick={handleRerunValidation}
            className="whitespace-nowrap shrink-0 px-3.5 py-2 rounded-lg bg-[var(--yellow)] hover:bg-amber-300 text-black text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={13} />
            <span>Re-run Checksum Scan</span>
          </button>
        </div>
      </div>

      {/* 4-Column Telemetry Metric Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[var(--steel-line)] font-mono">
        <div className="p-4 space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] block">
            Integrity Score
          </span>
          <div
            className={`text-lg font-bold tabular-nums ${
              healthReport.totalCritical > 0
                ? 'text-rose-400'
                : healthReport.totalWarnings > 0
                ? 'text-amber-400'
                : 'text-emerald-400'
            }`}
          >
            {healthReport.healthScore}%
          </div>
          <span className="text-[11px] text-[var(--text-dim)] block">
            {healthReport.totalCritical > 0
              ? 'Critical anomalies found'
              : healthReport.totalWarnings > 0
              ? 'Minor warnings detected'
              : 'All checks passed'}
          </span>
        </div>

        <div className="p-4 space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] block">
            Records Validated
          </span>
          <div className="text-lg font-bold text-[var(--text)] tabular-nums">
            {healthReport.totalRecordsScanned.toLocaleString()}
          </div>
          <span className="text-[11px] text-[var(--text-dim)] block">
            {healthReport.datasets.length} audited datasets
          </span>
        </div>

        <div className="p-4 space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] block">
            Master Checksum (FNV-1a)
          </span>
          <div className="text-lg font-bold text-sky-400 tabular-nums flex items-center gap-1.5">
            <Hash size={15} className="shrink-0" />
            <span>{healthReport.masterChecksum}</span>
          </div>
          <span className="text-[11px] text-[var(--text-dim)] block">
            Deterministic 32-bit digest
          </span>
        </div>

        <div className="p-4 space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] block">
            Flagged Anomalies
          </span>
          <div className="text-lg font-bold text-[var(--text)] tabular-nums">
            {healthReport.anomalies.length}
          </div>
          <div className="text-[11px] flex items-center gap-1.5 tabular-nums">
            <span className={healthReport.totalCritical > 0 ? 'text-rose-400 font-bold' : 'text-[var(--text-dim)]'}>
              {healthReport.totalCritical} critical
            </span>
            <span className="text-[var(--text-dim)]">·</span>
            <span className={healthReport.totalWarnings > 0 ? 'text-amber-400 font-bold' : 'text-[var(--text-dim)]'}>
              {healthReport.totalWarnings} warnings
            </span>
          </div>
        </div>
      </div>

      {/* Per-Dataset Checksum Verification Strip */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-[var(--steel-line)] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Database size={15} className="text-sky-400 shrink-0" />
            <h4 className="font-bold text-xs uppercase tracking-wider text-[var(--text)]">
              Dataset Checksums & Scan Coverage
            </h4>
          </div>
          <span className="text-[11px] font-mono text-[var(--text-dim)]">
            Click a dataset row to filter anomalies below
          </span>
        </div>

        <div className="overflow-x-auto max-w-full ledger-scroll-container ledger-card-shell p-2 sm:p-0">
          <table className="w-full text-left text-xs border-collapse sm:min-w-[560px] ledger-responsive-table">
            <thead>
              <tr className="bg-[var(--panel-raised)]/60 border-b border-[var(--steel-line)] text-[var(--text-dim)] font-mono">
                <th className="py-2.5 px-4 font-semibold">Dataset</th>
                <th className="py-2.5 px-4 font-semibold text-right">Records</th>
                <th className="py-2.5 px-4 font-semibold">Checksum Digest</th>
                <th className="py-2.5 px-4 font-semibold text-right">Anomalies</th>
                <th className="py-2.5 px-4 font-semibold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--steel-line)]">
              {healthReport.datasets.map(ds => {
                const isSelected = datasetFilter === ds.dataset;
                const issueTotal = ds.criticalCount + ds.warningCount;
                return (
                  <tr
                    key={ds.dataset}
                    onClick={() => setDatasetFilter(isSelected ? 'all' : ds.dataset)}
                    className={`cursor-pointer transition ${
                      isSelected ? 'bg-amber-400/10' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-medium text-[var(--text)]" data-label="Dataset" data-card-role="primary">
                      {ds.dataset}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[var(--text)]" data-label="Records" data-card-role="metric">
                      <span>{ds.recordCount.toLocaleString()}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-sky-400" data-label="Checksum Digest" data-card-role="metric">
                      <span>{ds.checksum}</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums" data-label="Anomalies" data-card-role="metric">
                      {issueTotal === 0 ? (
                        <span className="text-[var(--text-dim)]">0</span>
                      ) : (
                        <span className={ds.criticalCount > 0 ? 'text-rose-400 font-bold' : 'text-amber-400 font-bold'}>
                          {issueTotal}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono" data-label="Status" data-card-role="metric">
                      {ds.criticalCount > 0 ? (
                        <span className="text-rose-400 font-semibold">Flagged</span>
                      ) : ds.warningCount > 0 ? (
                        <span className="text-amber-400 font-semibold">Review</span>
                      ) : (
                        <span className="inline-flex items-center justify-end gap-1 text-emerald-400 font-semibold">
                          <CheckCircle2 size={12} />
                          <span>Verified</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Anomaly Findings Table */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden">
        <div className="p-4 sm:px-5 border-b border-[var(--steel-line)] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-bold text-xs uppercase tracking-wider text-[var(--text)] mr-1">
              Detected Anomalies ({filteredAnomalies.length})
            </h4>

            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
              {[
                { id: 'all' as const, label: 'All' },
                { id: 'critical' as const, label: `Critical (${healthReport.totalCritical})` },
                { id: 'warning' as const, label: `Warnings (${healthReport.totalWarnings})` }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSeverityFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    severityFilter === opt.id
                      ? 'bg-[var(--yellow)] text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {datasetFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setDatasetFilter('all')}
                className="px-2.5 py-1 rounded-md bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[11px] font-mono font-semibold hover:bg-amber-400/25 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                {datasetFilter} ×
              </button>
            )}
          </div>

          <div className="relative w-full md:w-64">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search ID, party, or issue..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] focus:outline-none text-xs text-[var(--text)] placeholder:text-[var(--text-dim)] font-mono"
            />
          </div>
        </div>

        {healthReport.anomalies.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <CheckCircle2 size={28} className="text-emerald-400 mx-auto" />
            <div className="text-sm font-bold text-[var(--text)]">
              Zero Anomalies Detected
            </div>
            <p className="text-xs text-[var(--text-dim)] max-w-md mx-auto">
              All {healthReport.totalRecordsScanned.toLocaleString()} transactions and ledger records passed ID, amount, and checksum validation cleanly.
            </p>
            {onJumpToTab && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onJumpToTab('cloud_status')}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] transition cursor-pointer"
                >
                  Back to Backup Summary
                </button>
              </div>
            )}
          </div>
        ) : filteredAnomalies.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-xs text-[var(--text-dim)] font-mono">
              No anomalies match your current filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setDatasetFilter('all');
                setSeverityFilter('all');
                setSearchQuery('');
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto max-w-full ledger-scroll-container ledger-card-shell p-2 sm:p-0">
            <table className="w-full text-left text-xs border-collapse sm:min-w-[680px] ledger-responsive-table">
              <thead>
                <tr className="bg-[var(--panel-raised)]/60 border-b border-[var(--steel-line)] text-[var(--text-dim)] font-mono">
                  <th className="py-2.5 px-4 font-semibold">Severity</th>
                  <th className="py-2.5 px-4 font-semibold">Dataset</th>
                  <th className="py-2.5 px-4 font-semibold">Record ID</th>
                  <th className="py-2.5 px-4 font-semibold">Party / Date</th>
                  <th className="py-2.5 px-4 font-semibold">Anomaly Detail</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Row Checksum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]">
                {filteredAnomalies.map(anomaly => (
                  <tr key={anomaly.key} className="hover:bg-white/[0.02] transition">
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap" data-label="Severity" data-card-role="header-row">
                      {anomaly.severity === 'critical' ? (
                        <span className="text-rose-400 font-bold uppercase">Critical</span>
                      ) : (
                        <span className="text-amber-400 font-bold uppercase">Warning</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-dim)] whitespace-nowrap" data-label="Dataset" data-card-role="metric">
                      <span>{anomaly.dataset}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap" data-label="Record ID" data-card-role="metric">
                      <span className={anomaly.isMissingId ? 'text-rose-400 font-bold' : 'text-[var(--text)]'}>
                        {anomaly.recordId}
                      </span>
                    </td>
                    <td className="py-2.5 px-4" data-label="Party / Date" data-card-role="detail">
                      <div className="text-[var(--text)] font-medium truncate max-w-full sm:max-w-[200px]" title={anomaly.partyOrSummary}>
                        {anomaly.partyOrSummary}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--text-dim)]">
                        {anomaly.recordDate}
                      </div>
                    </td>
                    <td className="py-2.5 px-4" data-label="Anomaly Detail" data-card-role="detail">
                      <div className="font-semibold text-[var(--text)]">{anomaly.issue}</div>
                      <div className="text-[11px] text-[var(--text-dim)]">{anomaly.detail}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sky-400 whitespace-nowrap" data-label="Row Checksum" data-card-role="metric">
                      <span>{anomaly.rowChecksum}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
