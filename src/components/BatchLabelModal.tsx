import React, { useMemo, useState } from 'react';
import {
  CheckCheck,
  Copy,
  Download,
  Printer,
  QrCode,
  Tag,
  Truck,
  X
} from 'lucide-react';
import { Transaction } from '../types';
import { parseTransactionItems } from '../utils/transactionPdf';
import { getQrVectorData } from '../utils/qrCodeHelper';
import {
  BatchLabelFormat,
  BatchQrPayloadMode,
  downloadBatchLabelPdf,
  printBatchLabelDirect,
  resolveOrderBatchAndTracking
} from '../utils/batchLabelPrinter';

interface BatchLabelModalProps {
  transaction: Transaction | null;
  companyName: string;
  onClose: () => void;
}

export const BatchLabelModal: React.FC<BatchLabelModalProps> = ({
  transaction,
  companyName,
  onClose
}) => {
  const [labelFormat, setLabelFormat] = useState<BatchLabelFormat>('sticker_4x3');
  const [payloadMode, setPayloadMode] = useState<BatchQrPayloadMode>('lookup_url');
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const meta = useMemo(
    () => (transaction ? resolveOrderBatchAndTracking(transaction) : null),
    [transaction]
  );

  const parsedItems = useMemo(
    () => (transaction ? parseTransactionItems(transaction) : []),
    [transaction]
  );

  const qrPayload = useMemo(() => {
    if (!meta) return '';
    return payloadMode === 'compact_code' ? meta.compactCode : meta.lookupUrl;
  }, [meta, payloadMode]);

  const qrVector = useMemo(
    () => (qrPayload ? getQrVectorData(qrPayload, 2) : null),
    [qrPayload]
  );

  if (!transaction || !meta) return null;

  const handleCopyLink = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(qrPayload);
    }
    setCopiedPayload(true);
    setTimeout(() => setCopiedPayload(false), 2000);
  };

  const handlePrint = () => {
    printBatchLabelDirect({
      txn: transaction,
      companyName,
      labelFormat,
      payloadMode
    });
  };

  const handleDownloadPdf = async () => {
    try {
      setDownloadingPdf(true);
      await downloadBatchLabelPdf({
        txn: transaction,
        companyName,
        payloadMode
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div
      id="batch-label-modal-overlay"
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="batch-label-modal-content"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-2xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden my-auto"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[var(--steel-line)] bg-[var(--panel-raised)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <QrCode size={18} className="text-[var(--yellow)] shrink-0" />
            <div className="min-w-0">
              <h3 className="font-serif font-bold text-base text-[var(--text)] truncate">
                Print Batch Label — Order #{transaction.id}
              </h3>
              <p className="text-xs text-[var(--text-dim)] truncate">
                QR code linked to batch ID and tracking number for rapid stock lookup
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
            aria-label="Close Batch Label modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Options Bar */}
        <div className="px-5 py-3 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono text-[11px] text-[var(--text-dim)] mr-1">Label Size:</span>
            {(
              [
                { id: 'sticker_4x3', label: '4" × 3" Sticker' },
                { id: 'thermal_80mm', label: '80mm Thermal' },
                { id: 'thermal_58mm', label: '58mm Roll' }
              ] as { id: BatchLabelFormat; label: string }[]
            ).map(fmtOpt => (
              <button
                key={fmtOpt.id}
                type="button"
                onClick={() => setLabelFormat(fmtOpt.id)}
                className={`px-2.5 py-1 rounded-md border font-mono text-[11px] transition cursor-pointer whitespace-nowrap shrink-0 ${
                  labelFormat === fmtOpt.id
                    ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                    : 'bg-[var(--panel-raised)] text-[var(--text-dim)] border-[var(--steel-line)] hover:text-[var(--text)]'
                }`}
              >
                {fmtOpt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono text-[11px] text-[var(--text-dim)] mr-1">QR Target:</span>
            <button
              type="button"
              onClick={() => setPayloadMode('lookup_url')}
              className={`px-2.5 py-1 rounded-md border font-mono text-[11px] transition cursor-pointer whitespace-nowrap shrink-0 ${
                payloadMode === 'lookup_url'
                  ? 'bg-sky-500 text-black border-sky-400 font-bold'
                  : 'bg-[var(--panel-raised)] text-[var(--text-dim)] border-[var(--steel-line)] hover:text-[var(--text)]'
              }`}
            >
              Stock Lookup URL
            </button>
            <button
              type="button"
              onClick={() => setPayloadMode('compact_code')}
              className={`px-2.5 py-1 rounded-md border font-mono text-[11px] transition cursor-pointer whitespace-nowrap shrink-0 ${
                payloadMode === 'compact_code'
                  ? 'bg-sky-500 text-black border-sky-400 font-bold'
                  : 'bg-[var(--panel-raised)] text-[var(--text-dim)] border-[var(--steel-line)] hover:text-[var(--text)]'
              }`}
            >
              Scanner Code
            </button>
          </div>
        </div>

        {/* Physical Label Sheet Preview */}
        <div className="p-5 bg-zinc-950/60 flex justify-center">
          <div
            className={`bg-white text-slate-900 border-2 border-slate-900 rounded-md p-4 shadow-lg transition-all ${
              labelFormat === 'thermal_58mm'
                ? 'w-64'
                : labelFormat === 'thermal_80mm'
                ? 'w-80'
                : 'w-full max-w-md'
            }`}
          >
            {/* Sticker Header */}
            <div className="flex items-start justify-between gap-2 pb-2 mb-3 border-b-2 border-slate-900">
              <div className="min-w-0">
                <div className="font-serif font-black text-sm uppercase tracking-wide text-slate-900 truncate">
                  {companyName}
                </div>
                <div className="font-mono text-[10px] font-bold uppercase text-slate-600">
                  Stock & Dispatch Batch Label
                </div>
              </div>
              <div className="font-mono text-xs font-extrabold border-2 border-slate-900 px-2 py-0.5 rounded shrink-0 tabular-nums">
                ORD #{transaction.id}
              </div>
            </div>

            {/* QR + Codes Grid */}
            <div
              className={`flex gap-4 items-start ${
                labelFormat === 'thermal_58mm' ? 'flex-col items-center' : 'flex-row'
              }`}
            >
              {/* Crisp QR Vector */}
              <div className="border border-slate-300 rounded p-1.5 bg-white shrink-0 flex flex-col items-center">
                {qrVector ? (
                  <svg
                    viewBox={qrVector.viewBox}
                    className={
                      labelFormat === 'thermal_58mm'
                        ? 'w-28 h-28'
                        : labelFormat === 'thermal_80mm'
                        ? 'w-32 h-32'
                        : 'w-36 h-36'
                    }
                    shapeRendering="crispEdges"
                    role="img"
                    aria-label={`QR code for batch ${meta.batchId} and tracking ${meta.trackingNumber}`}
                  >
                    <rect width={qrVector.totalSize} height={qrVector.totalSize} fill="#ffffff" />
                    <path d={qrVector.pathD} fill="#0f172a" />
                  </svg>
                ) : (
                  <div className="w-32 h-32 flex items-center justify-center text-xs text-slate-500 font-mono">
                    QR Error
                  </div>
                )}
                <span className="font-mono text-[9px] font-bold uppercase text-slate-600 mt-1">
                  Scan Stock Lookup
                </span>
              </div>

              {/* Linked Batch ID & Tracking Metadata */}
              <div className="flex-1 min-w-0 space-y-2 w-full">
                <div>
                  <div className="flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase text-slate-500">
                    <Tag size={10} />
                    <span>Batch ID</span>
                  </div>
                  <div className="font-mono font-black text-sm text-slate-900 break-all tabular-nums">
                    {meta.batchId}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase text-slate-500">
                    <Truck size={10} />
                    <span>Tracking Number</span>
                  </div>
                  <div className="font-mono font-black text-sm text-slate-900 break-all tabular-nums">
                    {meta.trackingNumber}
                  </div>
                </div>

                <div className="pt-1 border-t border-slate-200 text-[11px] text-slate-700 space-y-0.5 tabular-nums">
                  <div className="truncate">
                    <span className="font-semibold">Customer:</span>{' '}
                    {transaction.factory || 'Walk-in Customer'}
                  </div>
                  <div>
                    <span className="font-semibold">Date:</span> {transaction.date}
                    {transaction.gateSequenceNo ? ` · Gate ${transaction.gateSequenceNo}` : ''}
                  </div>
                  <div>
                    <span className="font-semibold">Quantity:</span>{' '}
                    {meta.totalPieces.toLocaleString()} pcs ({meta.itemsCount} line
                    {meta.itemsCount === 1 ? '' : 's'})
                  </div>
                </div>
              </div>
            </div>

            {/* Line Items Summary */}
            <div className="mt-3 pt-2 border-t border-dashed border-slate-400 space-y-1">
              {parsedItems.slice(0, 4).map((item, idx) => (
                <div
                  key={`${item.name}-${idx}`}
                  className="flex items-center justify-between gap-2 text-[11px] text-slate-800"
                >
                  <span className="truncate font-medium">
                    {item.name}
                    {item.size ? ` (${item.size})` : ''}
                  </span>
                  <span className="font-mono font-bold shrink-0 tabular-nums">{item.qty} pcs</span>
                </div>
              ))}
              {parsedItems.length > 4 && (
                <div className="text-[10px] font-mono text-slate-500">
                  +{parsedItems.length - 4} additional item(s) linked in QR lookup
                </div>
              )}
            </div>
          </div>
        </div>

        {/* QR Encoded Lookup Payload + Action Buttons */}
        <div className="px-5 py-4 border-t border-[var(--steel-line)] space-y-3 bg-[var(--panel-raised)]">
          <div className="flex items-center justify-between gap-2 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-2">
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase text-[var(--text-dim)]">
                Encoded QR Payload ({payloadMode === 'lookup_url' ? 'Direct Lookup URL' : 'Scanner Stock String'})
              </div>
              <div className="font-mono text-xs text-[var(--yellow)] truncate" title={qrPayload}>
                {qrPayload}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyLink}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] font-mono text-[var(--text)] transition cursor-pointer shrink-0"
            >
              {copiedPayload ? (
                <>
                  <CheckCheck size={12} className="text-emerald-400" />
                  <span className="text-emerald-400 font-bold">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={12} />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition cursor-pointer disabled:opacity-50"
            >
              <Download size={14} />
              <span>{downloadingPdf ? 'Generating...' : 'Download Label PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase hover:brightness-110 transition cursor-pointer"
            >
              <Printer size={14} />
              <span>Print Batch Label</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
