import { ProductReturn, ScrapBuyer, ScrapEntry } from '../types';

export type ScrapMatchSource = 'batch_link' | 'item_match' | 'none';

export interface MatchedScrapEntryDetail {
  buyerName: string;
  entryId: string;
  date: string;
  itemName: string;
  desc: string;
  weightKg: number;
  ratePerKg: number;
  fullEntryValue: number;
  allocatedValue: number;
  matchType: 'batch_link' | 'item_match';
}

export interface ReturnNetLossGainResult {
  returnId: string;
  productName: string;
  factory: string;
  date: string;
  qty: number;
  status: 'pending' | 'resolved';
  resolution?: 'reworked' | 'scrapped';
  estimatedProcessingCost: number;
  recoveredScrapValue: number;
  netDifference: number; // recoveredScrapValue - estimatedProcessingCost (negative = Net Loss, positive = Net Gain)
  outcome: 'gain' | 'loss' | 'breakeven';
  recoveryPct: number;
  matchSource: ScrapMatchSource;
  matchedEntries: MatchedScrapEntryDetail[];
}

export interface AllReturnsNetLossGainSummary {
  byReturnId: Map<string, ReturnNetLossGainResult>;
  items: ReturnNetLossGainResult[];
  avgScrapRatePerKg: number;
  totals: {
    totalEstimatedProcessingCost: number;
    totalRecoveredScrapValue: number;
    totalNetDifference: number;
    scrappedOnlyProcessingCost: number;
    scrappedOnlyRecoveredScrapValue: number;
    scrappedOnlyNetDifference: number;
    matchedCount: number;
  };
}

const GENERIC_SCRAP_WORDS = new Set([
  'rod',
  'rods',
  'fan',
  'ceiling',
  'pedestal',
  'scrap',
  'defective',
  'rejected',
  'return',
  'returned',
  'steel',
  'iron',
  'pipe',
  'pipes',
  'ms',
  'pcs',
  'pc',
  'item',
  'items',
  'guard',
  'guards',
  'mixed',
  'metal',
  'shavings',
  'boring',
  'cut',
  'offs',
  'off',
  'wire',
  'weight',
  'slip',
  'sale',
  'batch',
  'and',
  'for',
  'the'
]);

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[-_/\\.,:;()[\]"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getDistinguishingTokens(productName: string): string[] {
  const normalized = normalizeText(productName);
  if (!normalized) return [];
  const rawTokens = normalized.split(' ').filter(Boolean);
  const specific = rawTokens.filter(tok => !GENERIC_SCRAP_WORDS.has(tok) && (tok.length >= 2 || /^\d+$/.test(tok)));
  return Array.from(new Set(specific));
}

export function getScrapEntrySaleValue(entry: ScrapEntry): number {
  const debit = Math.max(0, Number(entry.debit) || 0);
  if (debit > 0) return debit;
  const w = Math.max(0, Number(entry.weight) || 0);
  const r = Math.max(0, Number(entry.rate) || 0);
  if (w > 0 && r > 0) return Math.round(w * r);
  return 0;
}

function isEntryDirectlyLinkedToReturn(entry: ScrapEntry, ret: ProductReturn): boolean {
  if (entry.returnId && entry.returnId === ret.id) return true;
  const idLower = ret.id.toLowerCase();
  const hay = `${entry.desc || ''} ${entry.detail || ''}`.toLowerCase();
  if (idLower.length >= 4 && hay.includes(idLower)) return true;
  return false;
}

function doesScrapEntryMatchProductName(entry: ScrapEntry, productName: string): boolean {
  const normProd = normalizeText(productName);
  if (!normProd) return false;

  const entryHay = normalizeText(
    `${entry.itemName || ''} ${entry.desc || ''} ${entry.detail || ''} ${entry.type || ''}`
  );
  if (!entryHay) return false;

  // 1. Full normalized product phrase match
  if (entryHay.includes(normProd)) return true;

  // 2. Distinguishing token match (e.g. "18" + "deluxe" for "Ceiling-Fan-Rod-18-Deluxe")
  const tokens = getDistinguishingTokens(productName);
  if (tokens.length === 0) return false;

  const entryTokens = new Set(entryHay.split(' ').filter(Boolean));
  const allMatch = tokens.every(tok => entryTokens.has(tok) || entryHay.includes(tok));
  if (tokens.length >= 2 && allMatch) return true;

  // Single distinguishing token (e.g. a bespoke SKU like "Deluxe" or "Sargodha12")
  if (tokens.length === 1 && normalizeText(entry.itemName || '').includes(tokens[0])) {
    return true;
  }

  return false;
}

export function computeAllReturnsNetLossGain(
  returns: ProductReturn[],
  scrapBuyers: ScrapBuyer[] = []
): AllReturnsNetLossGainSummary {
  const saleEntries: Array<{ buyerName: string; entry: ScrapEntry; saleValue: number }> = [];
  let totalWeightForAvg = 0;
  let totalValueForAvg = 0;

  for (const buyer of scrapBuyers) {
    for (const entry of buyer.entries || []) {
      const saleValue = getScrapEntrySaleValue(entry);
      if (saleValue <= 0) continue;
      saleEntries.push({ buyerName: buyer.name, entry, saleValue });

      const w = Math.max(0, Number(entry.weight) || 0);
      if (w > 0) {
        totalWeightForAvg += w;
        totalValueForAvg += saleValue;
      }
    }
  }

  const avgScrapRatePerKg =
    totalWeightForAvg > 0 ? Math.round((totalValueForAvg / totalWeightForAvg) * 100) / 100 : 0;

  const claimedEntryKeys = new Set<string>();
  const matchesByReturnId = new Map<string, MatchedScrapEntryDetail[]>();

  for (const ret of returns) {
    matchesByReturnId.set(ret.id, []);
  }

  // Pass 1: Exact returnId / batch reference links (100% allocated to that return)
  for (const { buyerName, entry, saleValue } of saleEntries) {
    const entryKey = `${buyerName}::${entry.id}`;
    const directReturn = returns.find(r => isEntryDirectlyLinkedToReturn(entry, r));
    if (directReturn) {
      claimedEntryKeys.add(entryKey);
      const list = matchesByReturnId.get(directReturn.id)!;
      list.push({
        buyerName,
        entryId: entry.id,
        date: entry.date,
        itemName: (entry.itemName || 'Scrap Sale').trim(),
        desc: entry.desc || '',
        weightKg: Math.max(0, Number(entry.weight) || 0),
        ratePerKg: Math.max(0, Number(entry.rate) || 0),
        fullEntryValue: saleValue,
        allocatedValue: saleValue,
        matchType: 'batch_link'
      });
    }
  }

  // Pass 2: Item/product-level matches for unclaimed Scrap Ledger sale entries
  for (const { buyerName, entry, saleValue } of saleEntries) {
    const entryKey = `${buyerName}::${entry.id}`;
    if (claimedEntryKeys.has(entryKey)) continue;

    const matchingReturns = returns.filter(r => {
      const prodName = (r.productName || r.product || '').trim();
      return prodName ? doesScrapEntryMatchProductName(entry, prodName) : false;
    });

    if (matchingReturns.length === 0) continue;

    // Prefer allocating product-matched scrap recovery to 'scrapped' returns of that product
    const scrappedMatches = matchingReturns.filter(
      r => r.status === 'resolved' && r.resolution === 'scrapped'
    );
    const targetPool = scrappedMatches.length > 0 ? scrappedMatches : matchingReturns;

    const totalPoolQty = targetPool.reduce(
      (sum, r) => sum + Math.max(1, Number(r.qty ?? r.quantity ?? 1) || 1),
      0
    );

    let allocatedRunning = 0;
    targetPool.forEach((ret, idx) => {
      const q = Math.max(1, Number(ret.qty ?? ret.quantity ?? 1) || 1);
      const share =
        idx === targetPool.length - 1
          ? Math.max(0, saleValue - allocatedRunning)
          : Math.round((saleValue * q) / Math.max(1, totalPoolQty));
      allocatedRunning += share;

      if (share > 0 || targetPool.length === 1) {
        const list = matchesByReturnId.get(ret.id)!;
        list.push({
          buyerName,
          entryId: entry.id,
          date: entry.date,
          itemName: (entry.itemName || 'Scrap Sale').trim(),
          desc: entry.desc || '',
          weightKg: Math.max(0, Number(entry.weight) || 0),
          ratePerKg: Math.max(0, Number(entry.rate) || 0),
          fullEntryValue: saleValue,
          allocatedValue: share,
          matchType: 'item_match'
        });
      }
    });
  }

  const byReturnId = new Map<string, ReturnNetLossGainResult>();
  const items: ReturnNetLossGainResult[] = [];

  let totalEstimatedProcessingCost = 0;
  let totalRecoveredScrapValue = 0;
  let scrappedOnlyProcessingCost = 0;
  let scrappedOnlyRecoveredScrapValue = 0;
  let matchedCount = 0;

  for (const ret of returns) {
    const prodName = (ret.productName || ret.product || 'Unspecified Product').trim();
    const qty = Math.max(1, Number(ret.qty ?? ret.quantity ?? 1) || 1);
    const estimatedProcessingCost = Math.max(0, Number(ret.estimatedProcessingCost) || 0);
    const matchedEntries = matchesByReturnId.get(ret.id) || [];
    const recoveredScrapValue = matchedEntries.reduce((s, m) => s + m.allocatedValue, 0);
    const netDifference = recoveredScrapValue - estimatedProcessingCost;
    const outcome: 'gain' | 'loss' | 'breakeven' =
      netDifference > 0 ? 'gain' : netDifference < 0 ? 'loss' : 'breakeven';
    const recoveryPct =
      estimatedProcessingCost > 0
        ? Math.round((recoveredScrapValue / estimatedProcessingCost) * 100)
        : recoveredScrapValue > 0
        ? 100
        : 0;

    const matchSource: ScrapMatchSource = matchedEntries.some(m => m.matchType === 'batch_link')
      ? 'batch_link'
      : matchedEntries.length > 0
      ? 'item_match'
      : 'none';

    if (matchedEntries.length > 0) matchedCount++;

    totalEstimatedProcessingCost += estimatedProcessingCost;
    totalRecoveredScrapValue += recoveredScrapValue;

    if (ret.status === 'resolved' && ret.resolution === 'scrapped') {
      scrappedOnlyProcessingCost += estimatedProcessingCost;
      scrappedOnlyRecoveredScrapValue += recoveredScrapValue;
    }

    const res: ReturnNetLossGainResult = {
      returnId: ret.id,
      productName: prodName,
      factory: (ret.factory || 'Walk-in Customer').trim(),
      date: ret.date,
      qty,
      status: ret.status,
      resolution: ret.resolution,
      estimatedProcessingCost,
      recoveredScrapValue,
      netDifference,
      outcome,
      recoveryPct,
      matchSource,
      matchedEntries
    };

    byReturnId.set(ret.id, res);
    items.push(res);
  }

  return {
    byReturnId,
    items,
    avgScrapRatePerKg,
    totals: {
      totalEstimatedProcessingCost,
      totalRecoveredScrapValue,
      totalNetDifference: totalRecoveredScrapValue - totalEstimatedProcessingCost,
      scrappedOnlyProcessingCost,
      scrappedOnlyRecoveredScrapValue,
      scrappedOnlyNetDifference: scrappedOnlyRecoveredScrapValue - scrappedOnlyProcessingCost,
      matchedCount
    }
  };
}
