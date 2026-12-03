import React, { useState, useMemo, useEffect } from 'react';
import {
  Printer,
  X,
  Search,
  CheckCircle2,
  Clock,
  Trash2,
  Bluetooth,
  Wifi,
  Usb,
  RotateCcw,
  FileText
} from 'lucide-react';
import {
  ThermalPrintLogEntry,
  getPrintLogs,
  subscribeToPrintLogs,
  clearPrintLogs,
  formatPrintChannelLabel
} from '../utils/printLogManager';
import { Transaction, CustomerPayment } from '../types';
import { fmt } from '../utils/helpers';
import { printThermalReceiptDocument } from '../utils/transactionPdf';

interface ThermalPrintLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  transactions: Transaction[];
  customerPayments: CustomerPayment[];
  companyName: string;
}

export const ThermalPrintLogModal: React.FC<ThermalPrintLogModalProps> = ({
  isOpen,
  onClose,
  transactions,
  customerPayments,
  companyName
}) => {
  const [logs, setLogs] = useState<ThermalPrintLogEntry[]>(() => getPrintLogs());
  const [searchQuery, setSearchQuery] = useState('');
  const [viewScope, setViewScope] = useState<'events' | 'orders'>('events');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setLogs(getPrintLogs());
    const unsub = subscribeToPrintLogs(updated => {
      setLogs(updated);
    });
    return () => unsub();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const txnMap = useMemo(() => {
    const map = new Map<string, Transaction>();
    for (const txn of transactions) {
      map.set(txn.id, txn);
    }
    return map;
  }, [transactions]);

  const logStatsByTxn = useMemo(() => {
    const map = new Map<string, { count: number; lastEntry: ThermalPrintLogEntry }>();
    for (const entry of logs) {
      const existing = map.get(entry.transactionId);
      if (!existing) {
        map.set(entry.transactionId, { count: 1, lastEntry: entry });
      } else {
        existing.count += 1;
        if (entry.printedAt > existing.lastEntry.printedAt) {
          existing.lastEntry = entry;
        }
      }
    }
    return map;
  }, [logs]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      l =>
        l.transactionId.toLowerCase().includes(q) ||
        l.customerName.toLowerCase().includes(q) ||
        l.paperSize.toLowerCase().includes(q) ||
        formatPrintChannelLabel(l.printChannel).toLowerCase().includes(q)
    );
  }, [logs, searchQuery]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions
      .filter(
        t =>
          !q ||
          t.id.toLowerCase().includes(q) ||
          (t.factory || '').toLowerCase().includes(q)
      )
      .slice(0, 100);
  }, [transactions, searchQuery]);

  if (!isOpen) return null;

  const uniquePrintedCount = logStatsByTxn.size;
  const unprintedRecentCount = Math.max(0, transactions.length - uniquePrintedCount);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Thermal Receipt Print Log"
      onClick={onClose}
      className="fixed inset-0 z-[110] flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-xs font-mono animate-in fade-in duration-150"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-[var(--panel)] border border-[var(--steel-line)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between gap-3 flex-wrap shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/40 text-sky-400 flex items-center justify-center shrink-0">
              <Printer size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  Thermal Receipt Print Log
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-400 font-bold uppercase tabular-nums">
                  {logs.length} Events · {uniquePrintedCount} Orders
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-dim)] truncate">
                Verify generated thermal receipts, timestamps, paper roll width, and reprint any order in one tap
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {logs.length > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearPrintLogs();
                      setConfirmClear(false);
                    }}
                    className="whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg bg-red-500 text-white font-bold text-xs cursor-pointer"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="whitespace-nowrap shrink-0 px-2 py-1.5 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] hover:border-red-400 text-xs text-[var(--text-dim)] hover:text-red-400 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>Clear Log</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] transition cursor-pointer"
              aria-label="Close print log"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Summary & Controls Strip */}
        <div className="px-4 py-3 bg-[var(--bg)] border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5 p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <button
              type="button"
              onClick={() => setViewScope('events')}
              className={`whitespace-nowrap shrink-0 px-3 py-1 rounded text-xs font-bold transition cursor-pointer ${
                viewScope === 'events'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Print History ({logs.length})
            </button>
            <button
              type="button"
              onClick={() => setViewScope('orders')}
              className={`whitespace-nowrap shrink-0 px-3 py-1 rounded text-xs font-bold transition cursor-pointer ${
                viewScope === 'orders'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              By Order Status ({uniquePrintedCount}/{transactions.length})
            </button>
          </div>

          <div className="relative flex-1 min-w-0 w-full sm:min-w-[200px] sm:max-w-xs">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search Invoice # or customer..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
            />
          </div>
        </div>

        {/* Body List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[var(--bg)]">
          {viewScope === 'events' ? (
            filteredEvents.length === 0 ? (
              <div className="p-10 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-center space-y-2">
                <Printer size={30} className="mx-auto text-[var(--text-dim)] opacity-45" />
                <div className="text-sm font-bold text-[var(--text)]">
                  {logs.length === 0 ? 'No Thermal Receipts Generated Yet' : 'No Matching Print Records'}
                </div>
                <p className="text-xs text-[var(--text-dim)]">
                  {logs.length === 0
                    ? 'Tap Thermal on any transaction row to generate and log its thermal receipt.'
                    : 'Try clearing or adjusting your invoice or customer search query.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredEvents.map(entry => {
                  const matchedTxn = txnMap.get(entry.transactionId);
                  return (
                    <div
                      key={entry.id}
                      className="p-3 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-sky-400/50 transition flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                          <CheckCircle2 size={15} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-xs text-[var(--yellow)] tabular-nums">
                              #{entry.transactionId}
                            </span>
                            <span className="font-sans font-bold text-xs text-[var(--text)] truncate">
                              {entry.customerName}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] uppercase tabular-nums">
                              {entry.paperSize} · {entry.copies}x
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-sky-400/30 bg-sky-500/10 text-sky-300 font-bold uppercase flex items-center gap-1">
                              {entry.connectionType === 'bluetooth' ? (
                                <Bluetooth size={10} />
                              ) : entry.connectionType === 'wifi' ? (
                                <Wifi size={10} />
                              ) : (
                                <Usb size={10} />
                              )}
                              <span>{formatPrintChannelLabel(entry.printChannel)}</span>
                            </span>
                          </div>

                          <div className="flex items-center gap-3 text-[11px] text-[var(--text-dim)] mt-1 tabular-nums flex-wrap">
                            <span className="flex items-center gap-1">
                              <Clock size={11} />
                              <span>{entry.dateStr} · {entry.timeStr}</span>
                            </span>
                            <span className="text-[var(--text)] font-bold">
                              {fmt(entry.amount)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {matchedTxn && (
                        <button
                          type="button"
                          onClick={() =>
                            printThermalReceiptDocument({
                              transaction: matchedTxn,
                              customerPayments,
                              companyName
                            })
                          }
                          className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/50 text-sky-300 hover:bg-sky-400 hover:text-black font-bold text-xs transition cursor-pointer"
                        >
                          <RotateCcw size={12} />
                          <span>Reprint</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-2">
              {filteredOrders.map(txn => {
                const stat = logStatsByTxn.get(txn.id);
                return (
                  <div
                    key={txn.id}
                    className={`p-3 rounded-xl border transition flex flex-wrap items-center justify-between gap-3 ${
                      stat
                        ? 'bg-[var(--panel)] border-emerald-500/30'
                        : 'bg-[var(--panel)] border-[var(--steel-line)] opacity-85'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                          stat
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                            : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        {stat ? <CheckCircle2 size={15} /> : <FileText size={14} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs text-[var(--yellow)] tabular-nums">
                            #{txn.id}
                          </span>
                          <span className="font-sans font-bold text-xs text-[var(--text)] truncate">
                            {txn.factory || 'Walk-in Cash Order'}
                          </span>
                          {stat ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-400 font-bold uppercase tabular-nums">
                              Printed {stat.count}x · {stat.lastEntry.timeStr}
                            </span>
                          ) : (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-300 font-bold uppercase">
                              Not Printed Yet
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                          {txn.date} · {fmt(txn.total)}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        printThermalReceiptDocument({
                          transaction: txn,
                          customerPayments,
                          companyName
                        })
                      }
                      className={`whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-bold text-xs transition cursor-pointer ${
                        stat
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-400 hover:text-black'
                          : 'bg-sky-500/15 border-sky-400/50 text-sky-300 hover:bg-sky-400 hover:text-black'
                      }`}
                    >
                      <Printer size={12} />
                      <span>{stat ? 'Reprint Receipt' : 'Print Receipt'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-[var(--steel-line)] bg-[var(--panel-raised)] text-[11px] text-[var(--text-dim)] flex items-center justify-between gap-2 flex-wrap">
          <span className="tabular-nums">
            Printed Orders: <strong className="text-emerald-400">{uniquePrintedCount}</strong> · Pending Print:{' '}
            <strong className="text-amber-300">{unprintedRecentCount}</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap shrink-0 px-3 py-1 rounded-lg border border-[var(--steel-line)] text-xs font-bold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
