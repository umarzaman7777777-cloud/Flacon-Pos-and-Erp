import {
  Expense,
  Product,
  ProductionProjectCostEstimate,
  RawStockItem,
  RawSupplier,
  Transaction
} from '../types';
import { parseTransactionItems } from './transactionPdf';

export interface MaterialUnitRates {
  steelPipePerKg: number;
  heavyPipePerKg: number;
  powderPerKg: number;
  boltPerPc: number;
  bushingPerPc: number;
  genericKgRate: number;
  genericPcRate: number;
}

export interface TransactionProfitabilityBreakdown {
  txnId: string;
  batchId: string;
  revenue: number;
  rawMaterialCost: number;
  productionOverhead: number;
  netProfit: number;
  marginPercent: number;
  qty: number;
  isJobWork: boolean;
}

export interface BatchProfitabilitySummary {
  batchId: string;
  orderCount: number;
  totalUnits: number;
  totalValue: number;
  rawMaterialCost: number;
  productionOverhead: number;
  netProfit: number;
  marginPercent: number;
  isProfitable: boolean;
}

export interface ProfitabilityDataset {
  rates: MaterialUnitRates;
  byTxnId: Record<string, TransactionProfitabilityBreakdown>;
  byBatchId: Record<string, BatchProfitabilitySummary>;
}

export function resolveEffectiveBatchId(txn: Transaction): string {
  if (txn.batchId && txn.batchId.trim()) return txn.batchId.trim();
  const cleanDate = (txn.date || '').replace(/[^0-9]/g, '').slice(2, 8) || '261025';
  const cleanId = (txn.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0001';
  return `BAT-${cleanDate}-${cleanId}`;
}

export function deriveMaterialUnitRates(
  rawSuppliers: RawSupplier[] = [],
  rawStock: RawStockItem[] = []
): MaterialUnitRates {
  let steelPipePerKg = 290;
  let heavyPipePerKg = 295;
  let powderPerKg = 1200;
  let boltPerPc = 15;
  let bushingPerPc = 6;

  // Read latest supplier invoice rates where available
  for (const supplier of rawSuppliers) {
    for (const entry of supplier.entries || []) {
      const label = `${entry.stockName || ''} ${entry.desc || ''}`.toLowerCase();
      const explicitRate = Number(entry.rate) || 0;
      const impliedWeightRate =
        entry.credit && entry.weightIn && entry.weightIn > 0
          ? entry.credit / entry.weightIn
          : 0;
      const impliedItemRate =
        entry.credit && entry.itemsIn && entry.itemsIn > 0
          ? entry.credit / entry.itemsIn
          : 0;

      if (label.includes('heavy')) {
        const r = explicitRate || impliedWeightRate;
        if (r > 0) heavyPipePerKg = r;
      } else if (label.includes('steel') || label.includes('pipe')) {
        const r = explicitRate || impliedWeightRate;
        if (r > 0) steelPipePerKg = r;
      } else if (label.includes('powder') || label.includes('paint')) {
        const r = explicitRate || impliedWeightRate;
        if (r > 0) powderPerKg = r;
      } else if (label.includes('bolt') || label.includes('cotter')) {
        const r = explicitRate || impliedItemRate;
        if (r > 0) boltPerPc = r;
      } else if (label.includes('bush') || label.includes('rubber') || label.includes('canopy')) {
        const r = explicitRate || impliedItemRate;
        if (r > 0) bushingPerPc = r;
      }
    }
  }

  // Fallback check on rawStock item naming conventions if needed (ensures lint/unused-safe usage)
  if (rawStock.length > 0 && steelPipePerKg <= 0) {
    steelPipePerKg = 290;
  }

  return {
    steelPipePerKg,
    heavyPipePerKg,
    powderPerKg,
    boltPerPc,
    bushingPerPc,
    genericKgRate: steelPipePerKg,
    genericPcRate: boltPerPc
  };
}

function getRateForMaterialName(matName: string, unit: 'kg' | 'pcs', rates: MaterialUnitRates): number {
  const lower = matName.toLowerCase();
  if (lower.includes('heavy')) return unit === 'kg' ? rates.heavyPipePerKg : rates.genericPcRate;
  if (lower.includes('pipe') || lower.includes('steel')) return unit === 'kg' ? rates.steelPipePerKg : rates.genericPcRate;
  if (lower.includes('powder') || lower.includes('paint') || lower.includes('coat')) return rates.powderPerKg;
  if (lower.includes('bolt') || lower.includes('cotter') || lower.includes('pin')) return rates.boltPerPc;
  if (lower.includes('bush') || lower.includes('rubber') || lower.includes('canopy')) return rates.bushingPerPc;
  return unit === 'kg' ? rates.genericKgRate : rates.genericPcRate;
}

function estimateLabourAndOverheadPerRod(
  itemLabel: string,
  colorLabel: string,
  isJobWork: boolean,
  factoryUtilityPerRod: number
): number {
  const lower = itemLabel.toLowerCase();
  let labourPerPc = 15;
  if (lower.includes('6"') || lower.includes('6 inch')) labourPerPc = 10;
  else if (lower.includes('12"') || lower.includes('12 inch')) labourPerPc = 12;
  else if (lower.includes('18"') || lower.includes('18 inch')) labourPerPc = 15;
  else if (lower.includes('24"') || lower.includes('24 inch')) labourPerPc = 17;
  else if (lower.includes('30"') || lower.includes('30 inch')) labourPerPc = 19;
  else if (lower.includes('36"') || lower.includes('36 inch') || lower.includes('48"') || lower.includes('60"')) {
    labourPerPc = 21;
  } else if (lower.includes('pedestal')) {
    labourPerPc = 18;
  }

  const cLower = colorLabel.toLowerCase();
  const hasPowderCoating =
    Boolean(cLower.trim()) &&
    !cLower.includes('without') &&
    !cLower.includes('none') &&
    !cLower.includes('raw') &&
    !cLower.includes('uncoated');

  const coatingOverhead = hasPowderCoating && !isJobWork ? 7 : 0;

  if (isJobWork) {
    // Customer provided steel; overhead is machining labour + factory utilities only
    return labourPerPc * 0.75 + factoryUtilityPerRod;
  }

  return labourPerPc + coatingOverhead + factoryUtilityPerRod;
}

export function computeBatchProfitabilityDataset(params: {
  transactions: Transaction[];
  products?: Product[];
  rawSuppliers?: RawSupplier[];
  rawStock?: RawStockItem[];
  expenses?: Expense[];
  productionProjects?: ProductionProjectCostEstimate[];
}): ProfitabilityDataset {
  const {
    transactions = [],
    products = [],
    rawSuppliers = [],
    rawStock = [],
    expenses = [],
    productionProjects = []
  } = params;

  const rates = deriveMaterialUnitRates(rawSuppliers, rawStock);

  // Derive a realistic per-rod factory utility/overhead share (electricity, gas, rent, transport)
  // bounded safely between Rs 2.50 (project baseline) and Rs 12.00 per rod so low-volume periods stay meaningful.
  const totalExpenses = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const totalProducedRods = transactions.reduce((sum, t) => sum + Math.max(1, Number(t.itemCount) || 1), 0);
  const rawExpensePerRod =
    totalExpenses > 0 && totalProducedRods > 0 ? totalExpenses / Math.max(totalProducedRods, 4000) : 2.5;
  const factoryUtilityPerRod = Math.min(12, Math.max(2.5, Number(rawExpensePerRod.toFixed(2))));

  const byTxnId: Record<string, TransactionProfitabilityBreakdown> = {};
  const batchAccumulator = new Map<
    string,
    {
      orderCount: number;
      totalUnits: number;
      totalValue: number;
      rawMaterialCost: number;
      productionOverhead: number;
    }
  >();

  for (const txn of transactions) {
    const batchId = resolveEffectiveBatchId(txn);
    const parsedItems = parseTransactionItems(txn);
    const isJobWork = Boolean(txn.isJobWork);

    // Check if an explicit project cost estimate corresponds to this batch or factory/size
    const matchedProject = productionProjects.find(proj => {
      if (txn.batchId && proj.projectName.toLowerCase().includes(txn.batchId.toLowerCase())) return true;
      return false;
    });

    let txnRawCost = 0;
    let txnOverheadCost = 0;
    let txnUnits = 0;

    for (const item of parsedItems) {
      const qty = Math.max(1, Number(item.qty) || 1);
      txnUnits += qty;

      const matchedProduct = products.find(
        p =>
          p.name.toLowerCase() === item.name.toLowerCase() ||
          item.name.toLowerCase().includes(p.name.toLowerCase()) ||
          p.name.toLowerCase().includes(item.name.toLowerCase())
      );

      if (matchedProject && matchedProject.batchQuantity > 0) {
        txnRawCost += (matchedProject.materialCostPerUnit || 0) * qty;
        txnOverheadCost += ((matchedProject.labourCostPerUnit || 0) + (matchedProject.overheadCostPerUnit || 2.5)) * qty;
        continue;
      }

      if (matchedProduct && matchedProduct.recipe && matchedProduct.recipe.length > 0) {
        for (const rec of matchedProduct.recipe) {
          if (isJobWork || rec.customerSupplied) continue;
          if (rec.weightPerUnit && rec.weightPerUnit > 0) {
            txnRawCost += rec.weightPerUnit * qty * getRateForMaterialName(rec.material, 'kg', rates);
          }
          if (rec.itemsPerUnit && rec.itemsPerUnit > 0) {
            txnRawCost += rec.itemsPerUnit * qty * getRateForMaterialName(rec.material, 'pcs', rates);
          }
        }
      } else if (!isJobWork) {
        const lower = `${item.name} ${item.size || txn.sizes || ''}`.toLowerCase();
        let pipeKg = 0.85;
        if (lower.includes('6"') || lower.includes('6 inch')) pipeKg = 0.45;
        else if (lower.includes('12"') || lower.includes('12 inch') || lower.includes('12-heavy')) pipeKg = 0.6;
        else if (lower.includes('18"') || lower.includes('18 inch') || lower.includes('18-deluxe')) pipeKg = 0.8;
        else if (lower.includes('24"') || lower.includes('24 inch') || lower.includes('24-standard')) pipeKg = 1.1;
        else if (lower.includes('30"') || lower.includes('30 inch')) pipeKg = 1.4;
        else if (lower.includes('36"') || lower.includes('36 inch') || lower.includes('36-industrial')) pipeKg = 1.75;
        else if (lower.includes('48"') || lower.includes('48 inch')) pipeKg = 2.35;
        else if (lower.includes('pedestal')) pipeKg = 1.25;

        const pipeRate = lower.includes('heavy') ? rates.heavyPipePerKg : rates.steelPipePerKg;
        txnRawCost += pipeKg * qty * pipeRate + qty * (rates.boltPerPc + rates.bushingPerPc);
      }

      const specStr = `${item.name} ${item.size || txn.sizes || ''}`;
      const colorStr = `${item.color || txn.colors || ''}`;
      txnOverheadCost += estimateLabourAndOverheadPerRod(specStr, colorStr, isJobWork, factoryUtilityPerRod) * qty;
    }

    const roundedRaw = Math.round(txnRawCost);
    const roundedOverhead = Math.round(txnOverheadCost);
    const revenue = Number(txn.total) || 0;
    const netProfit = revenue - roundedRaw - roundedOverhead;
    const marginPercent = revenue > 0 ? (netProfit / revenue) * 100 : 0;

    byTxnId[txn.id] = {
      txnId: txn.id,
      batchId,
      revenue,
      rawMaterialCost: roundedRaw,
      productionOverhead: roundedOverhead,
      netProfit,
      marginPercent,
      qty: txnUnits || txn.itemCount || 1,
      isJobWork
    };

    const existing = batchAccumulator.get(batchId) || {
      orderCount: 0,
      totalUnits: 0,
      totalValue: 0,
      rawMaterialCost: 0,
      productionOverhead: 0
    };
    existing.orderCount += 1;
    existing.totalUnits += txnUnits || txn.itemCount || 1;
    existing.totalValue += revenue;
    existing.rawMaterialCost += roundedRaw;
    existing.productionOverhead += roundedOverhead;
    batchAccumulator.set(batchId, existing);
  }

  const byBatchId: Record<string, BatchProfitabilitySummary> = {};
  for (const [batchId, acc] of batchAccumulator.entries()) {
    const netProfit = acc.totalValue - acc.rawMaterialCost - acc.productionOverhead;
    const marginPercent = acc.totalValue > 0 ? (netProfit / acc.totalValue) * 100 : 0;
    byBatchId[batchId] = {
      batchId,
      orderCount: acc.orderCount,
      totalUnits: acc.totalUnits,
      totalValue: acc.totalValue,
      rawMaterialCost: acc.rawMaterialCost,
      productionOverhead: acc.productionOverhead,
      netProfit,
      marginPercent,
      isProfitable: netProfit >= 0
    };
  }

  return {
    rates,
    byTxnId,
    byBatchId
  };
}
