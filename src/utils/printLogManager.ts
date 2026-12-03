import { PrinterConnectionType, PrinterPaperSize } from '../types';

export type PrintLogChannel = 'preview' | 'system-dialog' | 'ble-gatt' | 'auto-sale';

export interface ThermalPrintLogEntry {
  id: string;
  transactionId: string;
  customerName: string;
  amount: number;
  paperSize: PrinterPaperSize;
  connectionType: PrinterConnectionType;
  printChannel: PrintLogChannel;
  copies: number;
  printedAt: number;
  dateStr: string;
  timeStr: string;
}

export interface TransactionPrintSummary {
  count: number;
  lastPrintedAt: number;
  lastEntry: ThermalPrintLogEntry;
}

const PRINT_LOG_STORAGE_KEY = 'falcon_thermal_print_log_v1';
const PRINT_LOG_EVENT = 'falcon-print-log-updated';
const MAX_PRINT_LOG_ENTRIES = 300;

let memoryPrintLogs: ThermalPrintLogEntry[] | null = null;

function loadPrintLogsFromStorage(): ThermalPrintLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PRINT_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ThermalPrintLogEntry =>
        Boolean(item && typeof item.id === 'string' && typeof item.transactionId === 'string')
    );
  } catch (err) {
    console.warn('Unable to read thermal print log:', err);
    return [];
  }
}

function savePrintLogsToStorage(entries: ThermalPrintLogEntry[]): void {
  memoryPrintLogs = entries;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PRINT_LOG_STORAGE_KEY, JSON.stringify(entries));
  } catch (err) {
    console.warn('Unable to persist thermal print log:', err);
  }
  try {
    window.dispatchEvent(new CustomEvent(PRINT_LOG_EVENT, { detail: entries }));
  } catch (_) {}
}

export function getPrintLogs(): ThermalPrintLogEntry[] {
  if (memoryPrintLogs === null) {
    memoryPrintLogs = loadPrintLogsFromStorage();
  }
  return [...memoryPrintLogs];
}

export function recordPrintLog(input: {
  transactionId: string;
  customerName: string;
  amount: number;
  paperSize: PrinterPaperSize;
  connectionType: PrinterConnectionType;
  printChannel: PrintLogChannel;
  copies?: number;
}): ThermalPrintLogEntry {
  const now = new Date();
  const entry: ThermalPrintLogEntry = {
    id: `plog_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`,
    transactionId: input.transactionId,
    customerName: input.customerName || 'Walk-in Cash Order',
    amount: Number(input.amount) || 0,
    paperSize: input.paperSize,
    connectionType: input.connectionType,
    printChannel: input.printChannel,
    copies: Math.max(1, input.copies || 1),
    printedAt: now.getTime(),
    dateStr: now.toLocaleDateString('en-GB'),
    timeStr: now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
  };

  const current = getPrintLogs();
  const next = [entry, ...current].slice(0, MAX_PRINT_LOG_ENTRIES);
  savePrintLogsToStorage(next);
  return entry;
}

export function getPrintSummaryMap(
  logs: ThermalPrintLogEntry[] = getPrintLogs()
): Record<string, TransactionPrintSummary> {
  const map: Record<string, TransactionPrintSummary> = {};
  for (const entry of logs) {
    const existing = map[entry.transactionId];
    if (!existing) {
      map[entry.transactionId] = {
        count: 1,
        lastPrintedAt: entry.printedAt,
        lastEntry: entry
      };
    } else {
      existing.count += 1;
      if (entry.printedAt > existing.lastPrintedAt) {
        existing.lastPrintedAt = entry.printedAt;
        existing.lastEntry = entry;
      }
    }
  }
  return map;
}

export function clearPrintLogs(): void {
  savePrintLogsToStorage([]);
}

export function formatPrintChannelLabel(channel: PrintLogChannel): string {
  switch (channel) {
    case 'ble-gatt':
      return 'BLE ESC/POS';
    case 'system-dialog':
      return 'Printer Spooler';
    case 'auto-sale':
      return 'Auto-Print Sale';
    case 'preview':
    default:
      return 'Receipt Generated';
  }
}

export function subscribeToPrintLogs(
  cb: (logs: ThermalPrintLogEntry[]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleUpdate = () => {
    memoryPrintLogs = loadPrintLogsFromStorage();
    cb([...memoryPrintLogs]);
  };

  window.addEventListener(PRINT_LOG_EVENT, handleUpdate);
  window.addEventListener('storage', handleUpdate);
  return () => {
    window.removeEventListener(PRINT_LOG_EVENT, handleUpdate);
    window.removeEventListener('storage', handleUpdate);
  };
}
