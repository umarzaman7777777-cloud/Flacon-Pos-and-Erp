import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  X,
  CheckCircle2,
  Clock,
  Loader2,
  Bluetooth,
  AlertCircle,
  RotateCcw,
  Eye,
  FileCode2,
  ListOrdered,
  Copy,
  Check,
  ArrowUp,
  ArrowDown,
  Trash2,
  Download
} from 'lucide-react';
import { CustomerPayment, Transaction } from '../types';
import { fmt } from '../utils/helpers';
import {
  buildBatchThermalReceiptBundle,
  getThermalEscPosForTransaction,
  printBatchThermalReceipts
} from '../utils/transactionPdf';
import {
  getPrinterSettings,
  hasActiveBluetoothGattSession,
  printEscPosOverBluetooth
} from '../utils/printerManager';
import { getEffectivePageSetup } from '../utils/printSetupHelper';
import { recordPrintLog } from '../utils/printLogManager';
import { triggerUniversalDownload } from '../utils/universalDownloader';

export type QueueItemStatus = 'queued' | 'processing' | 'printed' | 'failed';
type BatchSortMode = 'original' | 'newest' | 'oldest' | 'customer';
type BatchStudioTab = 'queue' | 'preview' | 'escpos';

interface BatchPrintQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedTransactions: Transaction[];
  customerPayments: CustomerPayment[];
  companyName: string;
  onClearSelection?: () => void;
  onRemoveFromSelection?: (txnId: string) => void;
}

export const BatchPrintQueueModal: React.FC<BatchPrintQueueModalProps> = ({
  isOpen,
  onClose,
  selectedTransactions,
  customerPayments,
  companyName,
  onClearSelection,
  onRemoveFromSelection
}) => {
  const printerSettings = getPrinterSettings();
  const initialPageSetup = getEffectivePageSetup();
  const initialPaperSize = (initialPageSetup.paperSize === '58mm' ? '58mm' : '80mm') as '58mm' | '80mm';
  const initialCopies = Math.max(1, Math.min(3, initialPageSetup.printCopies || printerSettings.printCopies || 1));

  const [orderedIds, setOrderedIds] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<BatchSortMode>('original');
  const [paperSize, setPaperSize] = useState<'80mm' | '58mm'>(initialPaperSize);
  const [copies, setCopies] = useState<number>(initialCopies);
  const [continuousFeed, setContinuousFeed] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<BatchStudioTab>('queue');

  const [statuses, setStatuses] = useState<Record<string, QueueItemStatus>>({});
  const [phase, setPhase] = useState<'ready' | 'running' | 'completed' | 'error'>('ready');
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [modeUsed, setModeUsed] = useState<'spooler' | 'ble'>('spooler');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [escPosCopied, setEscPosCopied] = useState(false);

  const cancelRef = useRef(false);
  const bleConnected = hasActiveBluetoothGattSession();

  // Sync queued items when modal opens or external selection changes
  useEffect(() => {
    if (!isOpen) return;
    cancelRef.current = false;
    setPhase('ready');
    setErrorMessage(null);
    setActiveIndex(0);
    setEscPosCopied(false);

    const incomingIds = selectedTransactions.map(t => t.id);
    setOrderedIds(incomingIds);

    const initial: Record<string, QueueItemStatus> = {};
    for (const id of incomingIds) {
      initial[id] = 'queued';
    }
    setStatuses(initial);
  }, [isOpen, selectedTransactions]);

  // Resolve active ordered list based on manual order + sort mode
  const queueTransactions = useMemo(() => {
    const byId = new Map<string, Transaction>(selectedTransactions.map(t => [t.id, t]));
    const baseList = orderedIds
      .map(id => byId.get(id))
      .filter((t): t is Transaction => Boolean(t));

    // Include any new items not yet in orderedIds
    for (const t of selectedTransactions) {
      if (!orderedIds.includes(t.id)) baseList.push(t);
    }

    if (sortMode === 'original') return baseList;
    const copy = [...baseList];
    copy.sort((a, b) => {
      if (sortMode === 'newest') {
        return `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`);
      }
      if (sortMode === 'oldest') {
        return `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`);
      }
      return (a.factory || 'Walk-in').localeCompare(b.factory || 'Walk-in');
    });
    return copy;
  }, [selectedTransactions, orderedIds, sortMode]);

  const thermalBundle = useMemo(() => {
    if (queueTransactions.length === 0) return null;
    return buildBatchThermalReceiptBundle({
      transactions: queueTransactions,
      customerPayments,
      companyName,
      pageSetup: { paperSize, printCopies: copies },
      continuousFeed
    });
  }, [queueTransactions, customerPayments, companyName, paperSize, copies, continuousFeed]);

  const moveItem = (txnId: string, dir: -1 | 1) => {
    if (phase === 'running') return;
    setSortMode('original');
    setOrderedIds(prev => {
      const idx = prev.indexOf(txnId);
      if (idx === -1) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const tmp = next[idx];
      next[idx] = next[target];
      next[target] = tmp;
      return next;
    });
  };

  const handleRemoveItem = (txnId: string) => {
    if (phase === 'running') return;
    setOrderedIds(prev => prev.filter(id => id !== txnId));
    onRemoveFromSelection?.(txnId);
  };

  const runQueue = async (preferredMode: 'spooler' | 'ble', autoPrintFlag: boolean = true) => {
    if (queueTransactions.length === 0) return;
    cancelRef.current = false;
    setPhase('running');
    setModeUsed(preferredMode);
    setErrorMessage(null);
    setActiveIndex(0);

    const initial: Record<string, QueueItemStatus> = {};
    for (const t of queueTransactions) {
      initial[t.id] = 'queued';
    }
    setStatuses(initial);

    if (preferredMode === 'ble' && hasActiveBluetoothGattSession()) {
      for (let i = 0; i < queueTransactions.length; i++) {
        if (cancelRef.current) return;
        const txn = queueTransactions[i];
        setActiveIndex(i);
        setStatuses(prev => ({ ...prev, [txn.id]: 'processing' }));

        const escPos = getThermalEscPosForTransaction({
          transaction: txn,
          customerPayments,
          companyName,
          pageSetup: { paperSize, printCopies: copies }
        });

        const res = await printEscPosOverBluetooth(escPos, {
          copies,
          title: `Receipt #${txn.id}`
        });

        if (cancelRef.current) return;

        if (res.success) {
          recordPrintLog({
            transactionId: txn.id,
            customerName: txn.factory || 'Walk-in Cash Order',
            amount: txn.total,
            paperSize,
            connectionType: 'bluetooth',
            printChannel: 'ble-gatt',
            copies
          });
          setStatuses(prev => ({ ...prev, [txn.id]: 'printed' }));
        } else {
          setStatuses(prev => ({ ...prev, [txn.id]: 'failed' }));
          setErrorMessage(res.error || `Failed to stream receipt #${txn.id} over Bluetooth.`);
          setPhase('error');
          return;
        }
      }
      setPhase('completed');
      return;
    }

    // Sequential thermal roll spooler queue
    for (let i = 0; i < queueTransactions.length; i++) {
      if (cancelRef.current) return;
      const txn = queueTransactions[i];
      setActiveIndex(i);
      setStatuses(prev => ({ ...prev, [txn.id]: 'processing' }));
      await new Promise(resolve => setTimeout(resolve, 90));
      if (cancelRef.current) return;

      recordPrintLog({
        transactionId: txn.id,
        customerName: txn.factory || 'Walk-in Cash Order',
        amount: txn.total,
        paperSize,
        connectionType: printerSettings.connectionType,
        printChannel: autoPrintFlag ? 'auto-sale' : 'preview',
        copies
      });
      setStatuses(prev => ({ ...prev, [txn.id]: 'printed' }));
    }

    if (cancelRef.current) return;
    setPhase('completed');

    printBatchThermalReceipts({
      transactions: queueTransactions,
      customerPayments,
      companyName,
      pageSetup: { paperSize, printCopies: copies },
      autoPrint: autoPrintFlag,
      skipLogRecording: true,
      continuousFeed
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelRef.current = true;
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || queueTransactions.length === 0) return null;

  const printedCount = queueTransactions.filter(t => statuses[t.id] === 'printed').length;
  const progressPct = Math.round((printedCount / Math.max(1, queueTransactions.length)) * 100);
  const totalValue = queueTransactions.reduce((sum, t) => sum + (t.total || 0), 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Batch Thermal Receipt Print Queue"
      onClick={() => {
        cancelRef.current = true;
        onClose();
      }}
      className="fixed inset-0 z-[105] flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-xs font-mono overflow-y-auto"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92dvh] my-auto flex flex-col rounded-2xl bg-[var(--panel)] border border-[var(--steel-line)] shadow-2xl overflow-hidden text-[var(--text)]"
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 text-[var(--yellow)] flex items-center justify-center shrink-0">
              {phase === 'running' ? <Loader2 size={18} className="animate-spin" /> : <Printer size={18} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  Batch Thermal Receipt Studio
                </h3>
                <span className="text-[11px] font-mono text-[var(--yellow)] font-bold tabular-nums">
                  {queueTransactions.length} {queueTransactions.length === 1 ? 'Receipt' : 'Receipts'} · {paperSize.toUpperCase()} · {copies}x · {fmt(totalValue)}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-dim)] truncate">
                {phase === 'ready'
                  ? 'Review roll settings, inspect thermal layout preview, or dispatch the entire batch to your thermal printer.'
                  : phase === 'running'
                  ? `Processing receipt ${Math.min(activeIndex + 1, queueTransactions.length)} of ${queueTransactions.length} via ${modeUsed === 'ble' ? 'Bluetooth GATT' : 'Thermal Spooler'}...`
                  : phase === 'completed'
                  ? `Batch print complete — all ${printedCount} thermal receipts generated & logged (${fmt(totalValue)}).`
                  : errorMessage || 'Batch print queue interrupted'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              cancelRef.current = true;
              onClose();
            }}
            className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] transition cursor-pointer shrink-0"
            aria-label="Close batch print queue"
          >
            <X size={18} />
          </button>
        </div>

        {/* Configuration & View Mode Controls Bar */}
        <div className="px-4 py-2.5 bg-[var(--panel)] border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          {/* Paper Width, Copies, Cut Mode, Sort */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Paper Width */}
            <div className="flex items-center bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg p-0.5">
              {(['80mm', '58mm'] as const).map(sz => (
                <button
                  key={sz}
                  type="button"
                  disabled={phase === 'running'}
                  onClick={() => setPaperSize(sz)}
                  className={`px-2 py-1 rounded text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    paperSize === sz
                      ? 'bg-[var(--yellow)] text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>

            {/* Copies */}
            <div className="flex items-center bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg p-0.5">
              {[1, 2, 3].map(c => (
                <button
                  key={c}
                  type="button"
                  disabled={phase === 'running'}
                  onClick={() => setCopies(c)}
                  className={`px-2 py-1 rounded text-[11px] font-bold transition cursor-pointer tabular-nums whitespace-nowrap shrink-0 ${
                    copies === c
                      ? 'bg-[var(--yellow)] text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {c}x
                </button>
              ))}
            </div>

            {/* Cut Mode */}
            <div className="flex items-center bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg p-0.5">
              <button
                type="button"
                disabled={phase === 'running'}
                onClick={() => setContinuousFeed(false)}
                className={`px-2 py-1 rounded text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  !continuousFeed ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
                title="Separate page break / tear cut between each receipt"
              >
                Per-Receipt Cut
              </button>
              <button
                type="button"
                disabled={phase === 'running'}
                onClick={() => setContinuousFeed(true)}
                className={`px-2 py-1 rounded text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  continuousFeed ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
                title="Continuous roll feed with dashed cut dividers"
              >
                Continuous Roll
              </button>
            </div>

            {/* Queue Order */}
            <select
              value={sortMode}
              disabled={phase === 'running'}
              onChange={e => setSortMode(e.target.value as BatchSortMode)}
              className="px-2 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
              aria-label="Queue print sequence"
            >
              <option value="original">Order: Manual / Selection</option>
              <option value="newest">Order: Newest First</option>
              <option value="oldest">Order: Oldest First</option>
              <option value="customer">Order: Customer (A–Z)</option>
            </select>
          </div>

          {/* View Tabs: Queue List / Roll Preview / Raw ESC/POS */}
          <div className="flex items-center bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'queue' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <ListOrdered size={12} />
              <span>Queue ({queueTransactions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'preview' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <Eye size={12} />
              <span>Roll Preview</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('escpos')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'escpos' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <FileCode2 size={12} />
              <span>ESC/POS</span>
            </button>
          </div>
        </div>

        {/* Progress Bar Strip (visible when running or completed/error) */}
        {phase !== 'ready' && (
          <div className="px-4 py-2.5 bg-[var(--bg)] border-b border-[var(--steel-line)] space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-[11px] tabular-nums">
              <span className="font-bold text-[var(--text)]">
                Spooler Progress: {printedCount} / {queueTransactions.length} Receipts ({printedCount * copies} copies)
              </span>
              <span className="font-bold text-[var(--yellow)]">{progressPct}%</span>
            </div>
            <progress
              value={printedCount}
              max={Math.max(1, queueTransactions.length)}
              className={`w-full h-2 rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-[var(--panel-raised)] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:transition-all [&::-webkit-progress-value]:duration-200 ${
                phase === 'error'
                  ? '[&::-webkit-progress-value]:bg-red-500 [&::-moz-progress-bar]:bg-red-500'
                  : phase === 'completed'
                  ? '[&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500'
                  : '[&::-webkit-progress-value]:bg-sky-500 [&::-moz-progress-bar]:bg-sky-500'
              }`}
            />
          </div>
        )}

        {/* Error strip if BLE failed mid-queue */}
        {phase === 'error' && errorMessage && (
          <div className="px-4 py-2.5 bg-[var(--red)]/10 border-b border-[var(--red)]/40 text-[var(--red)] text-xs flex items-center justify-between gap-2 shrink-0">
            <span className="flex items-center gap-1.5 font-semibold">
              <AlertCircle size={14} className="shrink-0" />
              <span>{errorMessage}</span>
            </span>
            <button
              type="button"
              onClick={() => runQueue('spooler', true)}
              className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-lg bg-[var(--yellow)] text-black font-bold text-[11px] cursor-pointer"
            >
              Fallback to Spooler Queue
            </button>
          </div>
        )}

        {/* Main Workspace Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain bg-[var(--bg)]">
          {activeTab === 'queue' && (
            <div className="p-4 space-y-2">
              {queueTransactions.map((txn, idx) => {
                const st = statuses[txn.id] || 'queued';
                return (
                  <div
                    key={txn.id}
                    className={`p-3 rounded-xl border transition flex items-center justify-between gap-3 ${
                      st === 'processing'
                        ? 'bg-sky-500/10 border-sky-500/60'
                        : st === 'printed'
                        ? 'bg-[var(--panel)] border-[var(--green)]/45'
                        : st === 'failed'
                        ? 'bg-[var(--red)]/10 border-[var(--red)]/50'
                        : 'bg-[var(--panel)] border-[var(--steel-line)]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="w-6 h-6 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] font-bold text-[var(--text-dim)] flex items-center justify-center tabular-nums shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs text-[var(--yellow)] tabular-nums">
                            #{txn.id}
                          </span>
                          <span className="font-sans font-bold text-xs text-[var(--text)] truncate">
                            {txn.factory || 'Walk-in Cash Order'}
                          </span>
                          <span className="text-[11px] text-[var(--text-dim)] tabular-nums">
                            {txn.date} · {txn.itemCount || 1} pcs
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums truncate">
                          {fmt(txn.total)} · {txn.itemsSummary}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {phase !== 'running' && (
                        <div className="flex items-center gap-1 mr-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveItem(txn.id, -1)}
                            className="p-1 rounded border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-30 cursor-pointer"
                            title="Move earlier in queue"
                          >
                            <ArrowUp size={11} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === queueTransactions.length - 1}
                            onClick={() => moveItem(txn.id, 1)}
                            className="p-1 rounded border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-30 cursor-pointer"
                            title="Move later in queue"
                          >
                            <ArrowDown size={11} />
                          </button>
                          {queueTransactions.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(txn.id)}
                              className="p-1 rounded border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--red)] hover:border-[var(--red)] cursor-pointer"
                              title="Remove receipt from batch"
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      )}

                      {st === 'printed' && (
                        <span className="inline-flex items-center gap-1 text-[var(--green)] text-[11px] font-bold uppercase whitespace-nowrap">
                          <CheckCircle2 size={12} />
                          <span>Printed</span>
                        </span>
                      )}
                      {st === 'processing' && (
                        <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-300 text-[11px] font-bold uppercase whitespace-nowrap">
                          <Loader2 size={12} className="animate-spin" />
                          <span>Building</span>
                        </span>
                      )}
                      {st === 'queued' && (
                        <span className="inline-flex items-center gap-1 text-[var(--text-dim)] text-[11px] font-bold uppercase whitespace-nowrap">
                          <Clock size={12} />
                          <span>Ready</span>
                        </span>
                      )}
                      {st === 'failed' && (
                        <span className="inline-flex items-center gap-1 text-[var(--red)] text-[11px] font-bold uppercase whitespace-nowrap">
                          <AlertCircle size={12} />
                          <span>Failed</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'preview' && thermalBundle && (
            <div className="p-4 flex flex-col items-center gap-3">
              <div className="text-[11px] text-[var(--text-dim)] text-center tabular-nums">
                Live {paperSize.toUpperCase()} Thermal Roll Preview · {queueTransactions.length} Receipts × {copies} {copies === 1 ? 'Copy' : 'Copies'} ({continuousFeed ? 'Continuous Roll' : 'Cut Per Receipt'})
              </div>
              <div
                className="bg-white border border-[var(--steel-line)] rounded-xl shadow-lg overflow-hidden"
                style={{ width: paperSize === '58mm' ? '260px' : '340px', maxWidth: '100%' }}
              >
                <iframe
                  title="Thermal Roll Batch Preview"
                  srcDoc={thermalBundle.htmlContent}
                  className="w-full h-[54vh] border-0 bg-white"
                />
              </div>
            </div>
          )}

          {activeTab === 'escpos' && thermalBundle && (
            <div className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-dim)]">
                  Combined ESC/POS Roll Stream ({queueTransactions.length} receipts · {paperSize.toUpperCase()})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(thermalBundle.combinedEscPos);
                        setEscPosCopied(true);
                        setTimeout(() => setEscPosCopied(false), 2000);
                      } catch {}
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-bold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {escPosCopied ? <Check size={12} className="text-[var(--green)]" /> : <Copy size={12} />}
                    <span>{escPosCopied ? 'Copied ESC/POS' : 'Copy Stream'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerUniversalDownload({
                        fileName: `Batch_Thermal_Roll_${queueTransactions.length}_Receipts.txt`,
                        content: thermalBundle.combinedEscPos,
                        mimeType: 'text/plain',
                        format: 'txt',
                        rawContent: thermalBundle.combinedEscPos
                      })
                    }
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-bold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download size={12} />
                    <span>Save .TXT</span>
                  </button>
                </div>
              </div>
              <pre className="p-4 rounded-xl bg-[#070b12] text-slate-200 border border-[var(--steel-line)] text-xs font-mono overflow-auto max-h-[50vh] whitespace-pre leading-relaxed">
                {thermalBundle.combinedEscPos}
              </pre>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-[var(--steel-line)] bg-[var(--panel-raised)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={phase === 'running'}
              onClick={() => runQueue('spooler', true)}
              className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs hover:brightness-110 transition cursor-pointer disabled:opacity-50"
            >
              {phase === 'completed' ? <RotateCcw size={13} /> : <Printer size={13} />}
              <span>
                {phase === 'completed'
                  ? `Re-Print All (${queueTransactions.length})`
                  : `Print All Thermal Receipts (${queueTransactions.length})`}
              </span>
            </button>

            <button
              type="button"
              disabled={phase === 'running'}
              onClick={() => runQueue('spooler', false)}
              className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] font-bold text-xs transition cursor-pointer disabled:opacity-50"
              title="Open print preview dialog without immediately triggering auto-print"
            >
              <Eye size={13} />
              <span>Print Sheet Preview</span>
            </button>

            {bleConnected && (
              <button
                type="button"
                disabled={phase === 'running'}
                onClick={() => runQueue('ble', true)}
                className="whitespace-nowrap shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white font-bold text-xs transition cursor-pointer disabled:opacity-50"
              >
                <Bluetooth size={13} />
                <span>Stream BLE GATT</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onClearSelection && (phase === 'completed' || queueTransactions.length > 0) && (
              <button
                type="button"
                disabled={phase === 'running'}
                onClick={() => {
                  onClearSelection();
                  onClose();
                }}
                className="whitespace-nowrap shrink-0 px-3 py-2 rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] text-[var(--text-dim)] hover:text-[var(--text)] text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                Clear & Close
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                cancelRef.current = true;
                onClose();
              }}
              className="whitespace-nowrap shrink-0 px-3 py-2 rounded-xl border border-[var(--steel-line)] text-xs font-bold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
