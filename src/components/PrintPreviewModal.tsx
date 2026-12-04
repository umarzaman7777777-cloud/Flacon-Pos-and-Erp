import React, { useState, useEffect, useRef } from 'react';
import { Printer, X, Copy, Check, FileText, Bluetooth, Wifi, Usb, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import {
  subscribeToPrintPreview,
  PrintPreviewEventDetail,
  triggerFallbackWindowPrint
} from '../utils/printPortal';
import {
  getPrinterSettings,
  subscribeToPrinterSettings,
  printEscPosOverBluetooth,
  hasActiveBluetoothGattSession
} from '../utils/printerManager';
import { getEffectivePageSetup } from '../utils/printSetupHelper';
import {
  getPrintLogs,
  getPrintSummaryMap,
  recordPrintLog,
  subscribeToPrintLogs,
  ThermalPrintLogEntry
} from '../utils/printLogManager';
import { PrinterSettings } from '../types';

export const PrintPreviewModal: React.FC = () => {
  const [detail, setDetail] = useState<PrintPreviewEventDetail | null>(null);
  const [copied, setCopied] = useState(false);
  const [printerSettings, setPrinterSettings] = useState<PrinterSettings>(() => getPrinterSettings());
  const [printLogs, setPrintLogs] = useState<ThermalPrintLogEntry[]>(() => getPrintLogs());
  const [bleStatus, setBleStatus] = useState<{ type: 'sending' | 'success' | 'error'; text: string } | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const unsubPreview = subscribeToPrintPreview(evt => {
      if (evt && evt.html) {
        setDetail(evt);
        setCopied(false);
        setBleStatus(null);
      }
    });
    const unsubPrinter = subscribeToPrinterSettings(settings => {
      setPrinterSettings(settings);
    });
    const unsubLogs = subscribeToPrintLogs(logs => {
      setPrintLogs(logs);
    });
    return () => {
      unsubPreview();
      unsubPrinter();
      unsubLogs();
    };
  }, []);

  useEffect(() => {
    if (!detail) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDetail(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detail]);

  useEffect(() => {
    if (!detail || !iframeRef.current) return;
    const iframe = iframeRef.current;
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) return;

    doc.open();
    doc.write(detail.html);
    doc.close();

    if (detail.autoPrint) {
      let cancelled = false;
      const runAutoPrint = () => {
        if (cancelled) return;
        try {
          if (iframe.contentWindow) {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
          }
        } catch (err) {
          console.debug('Auto-print deferred to manual Print Now button:', err);
        }
      };

      const imgs = Array.from(doc.images || []);
      if (imgs.length === 0) {
        const t = setTimeout(runAutoPrint, 250);
        return () => {
          cancelled = true;
          clearTimeout(t);
        };
      }

      Promise.all(
        imgs.map(
          img =>
            img.complete
              ? Promise.resolve()
              : new Promise<void>(resolve => {
                  img.addEventListener('load', () => resolve(), { once: true });
                  img.addEventListener('error', () => resolve(), { once: true });
                  setTimeout(resolve, 1200);
                })
        )
      ).then(() => {
        if (!cancelled) {
          setTimeout(runAutoPrint, 120);
        }
      });

      return () => {
        cancelled = true;
      };
    }
  }, [detail]);

  if (!detail) return null;

  const pageSetup = getEffectivePageSetup();
  const activePaper = detail.paperSize || pageSetup.paperSize || printerSettings.paperSize || 'a4';
  const is58mm = activePaper === '58mm';
  const is80mm = activePaper === '80mm';
  const isLabel = activePaper === '100mm';
  const isLandscape = !is58mm && !is80mm && pageSetup.orientation === 'landscape';

  const paperFrameClass = is58mm
    ? 'max-w-[270px]'
    : is80mm
    ? 'max-w-[350px]'
    : isLabel
    ? 'max-w-[420px]'
    : isLandscape
    ? 'max-w-4xl'
    : 'max-w-2xl';

  const modalWidthClass = isLandscape ? 'max-w-5xl' : 'max-w-3xl';

  const isBluetooth = printerSettings.connectionType === 'bluetooth';
  const isWifi = printerSettings.connectionType === 'wifi';
  const hasGattSession = hasActiveBluetoothGattSession();

  const txnPrintSummary = detail.transactionId
    ? getPrintSummaryMap(printLogs)[detail.transactionId]
    : undefined;

  const hardwareLabel = isBluetooth
    ? `Bluetooth · ${printerSettings.bluetoothDeviceName || 'PT-210'}`
    : isWifi
    ? `Wi-Fi · ${printerSettings.wifiIpAddress || '192.168.1.100'}:${printerSettings.wifiPort || 9100}`
    : `USB · ${printerSettings.wiredPortName || 'USB001'}`;

  const handlePrintClick = () => {
    const copies = pageSetup.printCopies || printerSettings.printCopies || 1;
    if (detail.batchItems && detail.batchItems.length > 0) {
      detail.batchItems.forEach(item => {
        recordPrintLog({
          transactionId: item.transactionId,
          customerName: item.customerName || 'Walk-in Cash Order',
          amount: item.amount ?? 0,
          paperSize: activePaper,
          connectionType: printerSettings.connectionType,
          printChannel: 'system-dialog',
          copies
        });
      });
    } else if (detail.transactionId) {
      recordPrintLog({
        transactionId: detail.transactionId,
        customerName: detail.customerName || 'Walk-in Cash Order',
        amount: detail.amount ?? 0,
        paperSize: activePaper,
        connectionType: printerSettings.connectionType,
        printChannel: 'system-dialog',
        copies
      });
    }

    try {
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.focus();
        iframeRef.current.contentWindow.print();
        return;
      }
    } catch (_) {}

    triggerFallbackWindowPrint();
  };

  const handleDirectBluetoothEscPos = async () => {
    const rawText =
      detail.escPosText ||
      (() => {
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = detail.html;
        return tempDiv.innerText || tempDiv.textContent || '';
      })();

    setBleStatus({ type: 'sending', text: 'Sending ESC/POS stream...' });
    const res = await printEscPosOverBluetooth(rawText, {
      copies: pageSetup.printCopies || printerSettings.printCopies || 1,
      title: detail.title
    });

    if (res.success) {
      const copies = pageSetup.printCopies || printerSettings.printCopies || 1;
      if (detail.batchItems && detail.batchItems.length > 0) {
        detail.batchItems.forEach(item => {
          recordPrintLog({
            transactionId: item.transactionId,
            customerName: item.customerName || 'Walk-in Cash Order',
            amount: item.amount ?? 0,
            paperSize: activePaper,
            connectionType: 'bluetooth',
            printChannel: 'ble-gatt',
            copies
          });
        });
      } else if (detail.transactionId) {
        recordPrintLog({
          transactionId: detail.transactionId,
          customerName: detail.customerName || 'Walk-in Cash Order',
          amount: detail.amount ?? 0,
          paperSize: activePaper,
          connectionType: 'bluetooth',
          printChannel: 'ble-gatt',
          copies
        });
      }
      setBleStatus({ type: 'success', text: 'Sent to Bluetooth thermal printer!' });
      setTimeout(() => setBleStatus(null), 3500);
    } else {
      setBleStatus({ type: 'error', text: res.error || 'Bluetooth send unavailable — click Print Now.' });
    }
  };

  const handleCopyText = () => {
    try {
      const text =
        detail.escPosText ||
        (() => {
          const tempDiv = document.createElement('div');
          tempDiv.innerHTML = detail.html;
          return tempDiv.innerText || tempDiv.textContent || '';
        })();
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (_) {}
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Print preview document"
      onClick={() => setDetail(null)}
      className="fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-xs font-mono overflow-y-auto animate-in fade-in duration-150"
    >
      <div
        className={`w-full ${modalWidthClass} overflow-x-hidden break-words max-h-[94dvh] my-auto flex flex-col rounded-2xl bg-[var(--panel)] border border-[var(--steel-line)] shadow-2xl overflow-hidden`}
        onClick={e => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--steel-line)] bg-[var(--panel-raised)] shrink-0 gap-2 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Printer size={16} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-sm text-[var(--text)] truncate">
                  {detail.title || 'Print Document Preview'}
                </h3>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/40 border border-[var(--steel-line)] text-amber-400 font-bold uppercase tabular-nums shrink-0">
                  {activePaper.toUpperCase()} · {pageSetup.printCopies || 1}x
                </span>
                {detail.batchItems && detail.batchItems.length > 1 && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-sky-300 font-bold uppercase tabular-nums shrink-0">
                    Queue · {detail.batchItems.length} Receipts
                  </span>
                )}
                {txnPrintSummary && (
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-bold uppercase tabular-nums flex items-center gap-1 shrink-0"
                    title={`Generated ${txnPrintSummary.count}x — Last at ${txnPrintSummary.lastEntry.dateStr} ${txnPrintSummary.lastEntry.timeStr}`}
                  >
                    <CheckCircle2 size={10} />
                    <span>Logged {txnPrintSummary.count}x</span>
                    <Clock size={10} className="opacity-75" />
                    <span>{txnPrintSummary.lastEntry.timeStr}</span>
                  </span>
                )}
              </div>
              <p className="text-[10px] text-[var(--text-dim)] truncate flex items-center gap-1.5 mt-0.5">
                {isBluetooth ? (
                  <Bluetooth size={11} className="text-sky-400 shrink-0" />
                ) : isWifi ? (
                  <Wifi size={11} className="text-amber-400 shrink-0" />
                ) : (
                  <Usb size={11} className="text-emerald-400 shrink-0" />
                )}
                <span className="truncate">{hardwareLabel}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isBluetooth && detail.escPosText && (
              <button
                type="button"
                onClick={handleDirectBluetoothEscPos}
                disabled={bleStatus?.type === 'sending'}
                className={`whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                  hasGattSession
                    ? 'border-sky-400 bg-sky-500/20 text-sky-300 hover:bg-sky-500 hover:text-black'
                    : 'border-[var(--steel-line)] bg-[var(--panel)] text-[var(--text-dim)] hover:border-sky-400 hover:text-sky-300'
                }`}
                title="Transmit raw ESC/POS bytes directly via Web Bluetooth GATT"
              >
                <Bluetooth size={13} />
                <span>{bleStatus?.type === 'sending' ? 'Sending...' : 'BLE Direct'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyText}
              className="whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] hover:border-amber-400 text-xs text-[var(--text-dim)] hover:text-[var(--text)] flex items-center gap-1.5 transition cursor-pointer"
              title="Copy receipt plain text"
            >
              {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              <span>{copied ? 'Copied!' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintClick}
              className="whitespace-nowrap shrink-0 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-md active:scale-95"
              title="Trigger system print dialog or save as PDF"
            >
              <Printer size={14} />
              <span>Print Now</span>
            </button>

            <button
              type="button"
              onClick={() => setDetail(null)}
              className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] transition cursor-pointer"
              title="Close print preview"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Optional BLE ESC/POS Status Feedback Strip */}
        {bleStatus && bleStatus.type !== 'sending' && (
          <div
            className={`px-4 py-2 text-[11px] border-b flex items-center justify-between gap-2 ${
              bleStatus.type === 'success'
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-950/60 border-amber-500/40 text-amber-200'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {bleStatus.type === 'success' ? <Check size={13} /> : <AlertCircle size={13} />}
              <span>{bleStatus.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setBleStatus(null)}
              className="text-[10px] underline hover:no-underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Live Document Preview Viewer */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-4 sm:p-6 bg-slate-900/60 flex justify-center items-start">
          <div className={`w-full ${paperFrameClass} bg-white rounded-lg shadow-xl overflow-hidden border border-slate-300 transition-all duration-200`}>
            <iframe
              ref={iframeRef}
              title="Print Preview Container"
              className="w-full min-h-[60vh] sm:min-h-[70vh] border-0 bg-white block"
            />
          </div>
        </div>

        {/* Footer info note */}
        <div className="px-4 py-2 border-t border-[var(--steel-line)] bg-[var(--panel-raised)] text-[11px] text-[var(--text-dim)] flex items-center justify-between gap-2 flex-wrap shrink-0">
          <span className="flex items-center gap-1.5">
            <FileText size={12} className="text-amber-400 shrink-0" />
            <span>
              Click <strong>Print Now</strong> to print via {isBluetooth ? 'Android/OS thermal spooler' : isWifi ? 'network printer' : 'USB driver'} or Save as PDF.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setDetail(null)}
            className="whitespace-nowrap shrink-0 text-xs hover:text-[var(--text)] text-[var(--text-dim)] cursor-pointer font-bold"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
