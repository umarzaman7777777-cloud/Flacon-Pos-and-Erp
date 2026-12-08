import { RawEntry, RawSupplier } from '../types';

export type SupplierPunctualityStatus =
  | 'consistently_late'
  | 'watch'
  | 'on_time'
  | 'single_delivery'
  | 'no_deliveries';

export type MeasurementBasis = 'order_to_gate' | 'gate_interval' | 'mixed' | 'none';

export interface DeliveryObservation {
  entryId: string;
  desc: string;
  stockName?: string;
  orderOrRefDateLabel: string;
  gatePassDateLabel: string;
  gatePassTimestamp: number;
  expectedDateLabel?: string;
  deliveryDays: number;
  isLate: boolean;
  delayDays: number;
  hasVerifiedGatePass: boolean;
  gateRef?: string;
  basis: 'order_to_gate' | 'gate_interval';
}

export interface SupplierPerformanceRecord {
  supplierName: string;
  totalEntries: number;
  deliveryCount: number;
  verifiedGatePassCount: number;
  gatePassCoveragePct: number;
  measuredSamplesCount: number;
  measurementBasis: MeasurementBasis;
  avgDeliveryDays: number | null;
  minDeliveryDays: number | null;
  maxDeliveryDays: number | null;
  lateDeliveriesCount: number;
  lateRatePct: number;
  avgDelayDays: number;
  lastGatePassDate: string | null;
  lastGateRef: string | null;
  totalSuppliedValue: number;
  totalWeightKg: number;
  status: SupplierPunctualityStatus;
  observations: DeliveryObservation[];
}

export interface SupplierPerformanceSummary {
  records: SupplierPerformanceRecord[];
  trackedSuppliersCount: number;
  consistentlyLateCount: number;
  watchCount: number;
  onTimeCount: number;
  fleetAvgDeliveryDays: number | null;
  totalDeliveries: number;
  totalVerifiedGatePasses: number;
  gatePassCoveragePct: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Parses YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or timestamped strings like "2026-09-12 14:20"
 * into UTC midnight timestamp (ms) to avoid timezone drift across days.
 */
export function parseDeliveryDateMs(raw?: string | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Strip trailing HH:MM or T...
  const datePart = trimmed.split(/[T\s]+/)[0];

  // ISO format: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = datePart.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(year, month - 1, day);
    }
  }

  // Regional DD/MM/YYYY or DD-MM-YYYY format (commonly used in initialData)
  const dmyMatch = datePart.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(year, month - 1, day);
    }
  }

  // Fallback native parse normalized to UTC date
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
  }

  return null;
}

export function formatNormalizedDate(ms: number): string {
  const d = new Date(ms);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function isMaterialDeliveryEntry(entry: RawEntry): boolean {
  if (entry.isReversal || entry.isReturn) return false;
  const hasMaterialQty = (entry.weightIn || 0) > 0 || (entry.itemsIn || 0) > 0;
  const hasSupplierBill = (entry.credit || 0) > 0;
  const hasGatePassMetadata = Boolean(
    entry.gatePass ||
      entry.receiptUrl ||
      entry.gatePassNo ||
      entry.gateSequence ||
      entry.gateSequenceNo ||
      entry.gateReceivedAt
  );
  return hasMaterialQty || hasSupplierBill || hasGatePassMetadata;
}

export function hasEntryGatePass(entry: RawEntry): boolean {
  return Boolean(
    entry.gatePass ||
      entry.receiptUrl ||
      entry.gatePassNo ||
      entry.gateSequence ||
      entry.gateSequenceNo ||
      entry.gateReceivedAt
  );
}

/**
 * Resolves the actual gate pass entry date timestamp (ms) for a raw material delivery entry.
 * Prefers explicit gateReceivedAt -> gatePass.uploadedAt -> entry.date.
 */
export function resolveGatePassDate(entry: RawEntry): { ms: number; label: string; source: 'gate_received' | 'gate_upload' | 'entry_date' } | null {
  const gateReceivedMs = parseDeliveryDateMs(entry.gateReceivedAt);
  if (gateReceivedMs !== null) {
    return { ms: gateReceivedMs, label: formatNormalizedDate(gateReceivedMs), source: 'gate_received' };
  }

  const uploadedMs = parseDeliveryDateMs(entry.gatePass?.uploadedAt);
  if (uploadedMs !== null) {
    return { ms: uploadedMs, label: formatNormalizedDate(uploadedMs), source: 'gate_upload' };
  }

  const entryMs = parseDeliveryDateMs(entry.date);
  if (entryMs !== null) {
    return { ms: entryMs, label: formatNormalizedDate(entryMs), source: 'entry_date' };
  }

  return null;
}

export function resolveGatePassReference(entry: RawEntry): string | null {
  if (entry.gateSequenceNo) return entry.gateSequenceNo;
  if (entry.gatePass?.gateSequenceNo) return entry.gatePass.gateSequenceNo;
  if (entry.gatePass?.gatePassNo) return entry.gatePass.gatePassNo;
  if (entry.gatePassNo) return entry.gatePassNo;
  if (entry.gateSequence) return `#GATE-${String(entry.gateSequence).padStart(3, '0')}`;
  return null;
}

/**
 * Calculates per-supplier delivery performance from gate pass entry dates and optional order/expected SLA dates.
 */
export function calculateSupplierPerformance(
  suppliers: RawSupplier[],
  targetSlaDays = 5
): SupplierPerformanceSummary {
  const safeSla = Math.max(1, targetSlaDays);

  const records: SupplierPerformanceRecord[] = suppliers.map(supplier => {
    const deliveries = supplier.entries.filter(isMaterialDeliveryEntry);

    interface ParsedDelivery {
      entry: RawEntry;
      gateMs: number;
      gateLabel: string;
      gateSource: 'gate_received' | 'gate_upload' | 'entry_date';
      entryDateMs: number | null;
      orderDateMs: number | null;
      expectedDateMs: number | null;
      verifiedGatePass: boolean;
      gateRef: string | null;
    }

    const parsedDeliveries: ParsedDelivery[] = deliveries
      .map(entry => {
        const resolvedGate = resolveGatePassDate(entry);
        if (!resolvedGate) return null;
        return {
          entry,
          gateMs: resolvedGate.ms,
          gateLabel: resolvedGate.label,
          gateSource: resolvedGate.source,
          entryDateMs: parseDeliveryDateMs(entry.date),
          orderDateMs: parseDeliveryDateMs(entry.orderDate),
          expectedDateMs: parseDeliveryDateMs(entry.expectedDeliveryDate),
          verifiedGatePass: hasEntryGatePass(entry),
          gateRef: resolveGatePassReference(entry)
        };
      })
      .filter((item): item is ParsedDelivery => item !== null)
      .sort((a, b) => a.gateMs - b.gateMs);

    const observations: DeliveryObservation[] = [];
    let orderToGateCount = 0;
    let gateIntervalCount = 0;

    parsedDeliveries.forEach((item, idx) => {
      let deliveryDays: number | null = null;
      let orderOrRefLabel = '';
      let basis: 'order_to_gate' | 'gate_interval' = 'order_to_gate';

      // Case 1: Explicit orderDate logged -> measure actual order to gate pass turnaround
      if (item.orderDateMs !== null) {
        deliveryDays = Math.max(0, Math.round((item.gateMs - item.orderDateMs) / MS_PER_DAY));
        orderOrRefLabel = formatNormalizedDate(item.orderDateMs);
        basis = 'order_to_gate';
        orderToGateCount++;
      } else if (item.gateSource !== 'entry_date' && item.entryDateMs !== null && item.gateMs !== item.entryDateMs) {
        // Case 2: Gate pass / receipt date logged separately from the booking entry date
        deliveryDays = Math.max(0, Math.round((item.gateMs - item.entryDateMs) / MS_PER_DAY));
        orderOrRefLabel = formatNormalizedDate(item.entryDateMs);
        basis = 'order_to_gate';
        orderToGateCount++;
      } else if (idx > 0) {
        // Case 3: Consecutive gate pass entry dates for this supplier -> cadence / turnaround interval
        const prev = parsedDeliveries[idx - 1];
        deliveryDays = Math.max(0, Math.round((item.gateMs - prev.gateMs) / MS_PER_DAY));
        orderOrRefLabel = prev.gateLabel;
        basis = 'gate_interval';
        gateIntervalCount++;
      }

      if (deliveryDays !== null) {
        let isLate = deliveryDays > safeSla;
        let delayDays = isLate ? deliveryDays - safeSla : 0;

        // If supplier delivery has an explicit promised/expected delivery date, evaluate lateness strictly against it
        if (item.expectedDateMs !== null) {
          const promisedDelta = Math.round((item.gateMs - item.expectedDateMs) / MS_PER_DAY);
          isLate = promisedDelta > 0;
          delayDays = promisedDelta > 0 ? promisedDelta : 0;
        }

        observations.push({
          entryId: item.entry.id,
          desc: item.entry.desc,
          stockName: item.entry.stockName,
          orderOrRefDateLabel: orderOrRefLabel,
          gatePassDateLabel: item.gateLabel,
          gatePassTimestamp: item.gateMs,
          expectedDateLabel: item.expectedDateMs !== null ? formatNormalizedDate(item.expectedDateMs) : undefined,
          deliveryDays,
          isLate,
          delayDays,
          hasVerifiedGatePass: item.verifiedGatePass,
          gateRef: item.gateRef || undefined,
          basis
        });
      }
    });

    const verifiedGatePassCount = parsedDeliveries.filter(d => d.verifiedGatePass).length;
    const deliveryCount = deliveries.length;
    const gatePassCoveragePct = deliveryCount > 0 ? Math.round((verifiedGatePassCount / deliveryCount) * 100) : 0;

    const measuredSamplesCount = observations.length;
    const avgDeliveryDays =
      measuredSamplesCount > 0
        ? Math.round((observations.reduce((sum, o) => sum + o.deliveryDays, 0) / measuredSamplesCount) * 10) / 10
        : null;
    const minDeliveryDays =
      measuredSamplesCount > 0 ? Math.min(...observations.map(o => o.deliveryDays)) : null;
    const maxDeliveryDays =
      measuredSamplesCount > 0 ? Math.max(...observations.map(o => o.deliveryDays)) : null;

    const lateObservations = observations.filter(o => o.isLate);
    const lateDeliveriesCount = lateObservations.length;
    const lateRatePct =
      measuredSamplesCount > 0 ? Math.round((lateDeliveriesCount / measuredSamplesCount) * 100) : 0;
    const avgDelayDays =
      lateDeliveriesCount > 0
        ? Math.round((lateObservations.reduce((sum, o) => sum + o.delayDays, 0) / lateDeliveriesCount) * 10) / 10
        : 0;

    let measurementBasis: MeasurementBasis = 'none';
    if (orderToGateCount > 0 && gateIntervalCount > 0) measurementBasis = 'mixed';
    else if (orderToGateCount > 0) measurementBasis = 'order_to_gate';
    else if (gateIntervalCount > 0) measurementBasis = 'gate_interval';

    let status: SupplierPunctualityStatus = 'no_deliveries';
    if (deliveryCount === 0) {
      status = 'no_deliveries';
    } else if (measuredSamplesCount === 0) {
      status = 'single_delivery';
    } else if (
      lateRatePct >= 50 ||
      (lateDeliveriesCount >= 2 && (avgDeliveryDays ?? 0) > safeSla)
    ) {
      status = 'consistently_late';
    } else if (lateDeliveriesCount > 0 || (avgDeliveryDays ?? 0) > safeSla) {
      status = 'watch';
    } else {
      status = 'on_time';
    }

    const latestDelivery = parsedDeliveries[parsedDeliveries.length - 1];
    const totalSuppliedValue = deliveries.reduce((sum, e) => sum + (e.credit || 0), 0);
    const totalWeightKg = deliveries.reduce((sum, e) => sum + Math.max(0, e.weightIn || 0), 0);

    return {
      supplierName: supplier.name,
      totalEntries: supplier.entries.length,
      deliveryCount,
      verifiedGatePassCount,
      gatePassCoveragePct,
      measuredSamplesCount,
      measurementBasis,
      avgDeliveryDays,
      minDeliveryDays,
      maxDeliveryDays,
      lateDeliveriesCount,
      lateRatePct,
      avgDelayDays,
      lastGatePassDate: latestDelivery ? latestDelivery.gateLabel : null,
      lastGateRef: latestDelivery ? latestDelivery.gateRef : null,
      totalSuppliedValue,
      totalWeightKg,
      status,
      observations: observations.slice().reverse()
    };
  });

  const measuredRecords = records.filter(r => r.avgDeliveryDays !== null);
  const fleetAvgDeliveryDays =
    measuredRecords.length > 0
      ? Math.round(
          (measuredRecords.reduce((sum, r) => sum + (r.avgDeliveryDays || 0), 0) / measuredRecords.length) * 10
        ) / 10
      : null;

  const totalDeliveries = records.reduce((sum, r) => sum + r.deliveryCount, 0);
  const totalVerifiedGatePasses = records.reduce((sum, r) => sum + r.verifiedGatePassCount, 0);

  return {
    records,
    trackedSuppliersCount: records.length,
    consistentlyLateCount: records.filter(r => r.status === 'consistently_late').length,
    watchCount: records.filter(r => r.status === 'watch').length,
    onTimeCount: records.filter(r => r.status === 'on_time').length,
    fleetAvgDeliveryDays,
    totalDeliveries,
    totalVerifiedGatePasses,
    gatePassCoveragePct: totalDeliveries > 0 ? Math.round((totalVerifiedGatePasses / totalDeliveries) * 100) : 0
  };
}
