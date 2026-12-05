import { CartLine, Product, RawStockItem, Transaction } from '../types';
import { parseTransactionItems } from './transactionPdf';

export interface PosRecommendation {
  key: string;
  product: Product;
  suggestedColor?: string;
  suggestedSize?: string;
  suggestedQty: number;
  score: number;
  kind: 'pairing' | 'size' | 'accessory' | 'customer_habit';
  reason: string;
  badgeText: string;
  coPurchaseCount: number;
  availableUnits: number | null;
  stockNote: string;
}

interface StockBucket {
  nameLower: string;
  weightKg: number;
  qtyPcs: number;
  isKg: boolean;
}

function extractNumericInch(text?: string | null): number | null {
  if (!text) return null;
  const match = text.match(/(\d+(?:\.\d+)?)\s*(?:"|inch|in\b)?/i);
  if (!match) return null;
  const val = parseFloat(match[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function isAccessoryProduct(p: Product): boolean {
  const hay = `${p.cat || ''} ${p.name || ''}`.toLowerCase();
  return (
    hay.includes('bracket') ||
    hay.includes('mount') ||
    hay.includes('clamp') ||
    hay.includes('bushing') ||
    hay.includes('bolt') ||
    hay.includes('pin') ||
    hay.includes('coupler') ||
    hay.includes('fitting') ||
    hay.includes('accessory') ||
    hay.includes('job work') ||
    hay.includes('threading')
  );
}

function isPedestalProduct(p: Product): boolean {
  const hay = `${p.cat || ''} ${p.name || ''}`.toLowerCase();
  return hay.includes('pedestal');
}

function isCeilingProduct(p: Product): boolean {
  const hay = `${p.cat || ''} ${p.name || ''}`.toLowerCase();
  return hay.includes('ceiling') || hay.includes('down rod');
}

function matchesRawMaterialName(rawNameLower: string, targetLower: string): boolean {
  return (
    rawNameLower === targetLower ||
    rawNameLower.includes(targetLower) ||
    targetLower.includes(rawNameLower) ||
    (targetLower.includes('steel pipe') && rawNameLower.includes('steel pipe')) ||
    (targetLower.includes('heavy pipe') && rawNameLower.includes('heavy pipe')) ||
    (targetLower.includes('bolt') && rawNameLower.includes('bolt')) ||
    (targetLower.includes('bushing') && rawNameLower.includes('bushing')) ||
    (targetLower.includes('bush') && rawNameLower.includes('bush'))
  );
}

function cloneRemainingStock(
  rawStock: RawStockItem[],
  cart: CartLine[],
  products: Product[]
): StockBucket[] {
  const buckets: StockBucket[] = (rawStock || []).map(rs => {
    const w = rs.weight !== undefined ? rs.weight : rs.initialWeight || 0;
    const q = rs.quantity !== undefined ? rs.quantity : rs.items || rs.initialQuantity || 0;
    const isKg =
      rs.unit?.toLowerCase() === 'kg' ||
      (rs.unit?.toLowerCase() !== 'pcs' && rs.unit?.toLowerCase() !== 'piece' && w > 0);
    return {
      nameLower: (rs.name || '').toLowerCase().trim(),
      weightKg: Math.max(0, w),
      qtyPcs: Math.max(0, q),
      isKg
    };
  });

  // Deduct materials already allocated to current cart items
  for (const line of cart) {
    const prod = products.find(p => p.id === line.id || p.name === line.name);
    if (!prod?.recipe || prod.recipe.length === 0) continue;
    for (const rec of prod.recipe) {
      if (!rec.material || rec.customerSupplied) continue;
      const target = rec.material.toLowerCase().trim();
      for (const bucket of buckets) {
        if (matchesRawMaterialName(bucket.nameLower, target)) {
          if (rec.weightPerUnit && rec.weightPerUnit > 0) {
            bucket.weightKg = Math.max(0, bucket.weightKg - rec.weightPerUnit * line.qty);
          }
          if (rec.itemsPerUnit && rec.itemsPerUnit > 0) {
            bucket.qtyPcs = Math.max(0, bucket.qtyPcs - rec.itemsPerUnit * line.qty);
          }
        }
      }
    }
  }

  return buckets;
}

function getCandidateAvailability(
  prod: Product,
  remainingBuckets: StockBucket[],
  cartQtyForProductId: number
): { availableUnits: number | null; stockNote: string; isFeasible: boolean } {
  const finishedRemaining =
    prod.stock !== undefined ? Math.max(0, prod.stock - cartQtyForProductId) : null;

  let buildableCap: number | null = null;
  let limitingMat = '';

  if (prod.recipe && prod.recipe.length > 0 && remainingBuckets.length > 0) {
    for (const rec of prod.recipe) {
      if (!rec.material || rec.customerSupplied) continue;
      const target = rec.material.toLowerCase().trim();
      const matched = remainingBuckets.find(b => matchesRawMaterialName(b.nameLower, target));
      if (!matched) continue;

      let cap: number | null = null;
      if (rec.weightPerUnit && rec.weightPerUnit > 0) {
        cap = Math.floor(matched.weightKg / rec.weightPerUnit);
      } else if (rec.itemsPerUnit && rec.itemsPerUnit > 0) {
        cap = Math.floor(matched.qtyPcs / rec.itemsPerUnit);
      }

      if (cap !== null && (buildableCap === null || cap < buildableCap)) {
        buildableCap = cap;
        limitingMat = rec.material;
      }
    }
  }

  // Combine finished stock and raw-material buildable capacity
  if (buildableCap !== null) {
    const totalCap =
      finishedRemaining !== null ? Math.max(buildableCap, finishedRemaining) : buildableCap;
    if (totalCap <= 0) {
      return {
        availableUnits: 0,
        stockNote: limitingMat ? `Out of ${limitingMat}` : 'Out of raw stock',
        isFeasible: false
      };
    }
    if (finishedRemaining !== null && finishedRemaining > 0) {
      return {
        availableUnits: totalCap,
        stockNote: `${finishedRemaining} ready · ~${buildableCap} buildable`,
        isFeasible: true
      };
    }
    return {
      availableUnits: buildableCap,
      stockNote: `Can build ~${buildableCap} pcs`,
      isFeasible: true
    };
  }

  if (finishedRemaining !== null) {
    if (finishedRemaining <= 0) {
      return { availableUnits: 0, stockNote: 'Out of stock', isFeasible: false };
    }
    return {
      availableUnits: finishedRemaining,
      stockNote: `${finishedRemaining} pcs ready`,
      isFeasible: true
    };
  }

  return { availableUnits: null, stockNote: 'In catalog', isFeasible: true };
}

/**
 * Algorithmic recommendation engine for the POS cart.
 * Combines:
 *  1. Remaining live inventory / BOM buildability after subtracting active cart draw
 *  2. Historical order co-occurrence (overall + customer-specific pairing affinity)
 *  3. Complementary fan rod sizes, finishes, gauges, and mounting accessories
 */
export function computeCartSuggestions(params: {
  cart: CartLine[];
  products: Product[];
  rawStock: RawStockItem[];
  transactions: Transaction[];
  selectedFactory?: string;
  limit?: number;
}): PosRecommendation[] {
  const { cart, products, rawStock, transactions, selectedFactory, limit = 4 } = params;
  if (!cart || cart.length === 0 || !products || products.length === 0) {
    return [];
  }

  const remainingStock = cloneRemainingStock(rawStock, cart, products);

  const cartVariantKeys = new Set(
    cart.map(c => `${c.id}__${(c.color || '').trim().toLowerCase()}__${(c.size || '').trim().toLowerCase()}`)
  );
  const cartQtyById = new Map<number, number>();
  const cartProductSet = new Set<number>();
  const cartSizes: number[] = [];
  const cartColors = new Set<string>();
  const cartGauges = new Set<string>();
  let hasCeiling = false;
  let hasPedestal = false;
  let hasAccessory = false;
  let totalCartQty = 0;

  for (const line of cart) {
    cartProductSet.add(line.id);
    cartQtyById.set(line.id, (cartQtyById.get(line.id) || 0) + line.qty);
    totalCartQty += line.qty;

    const inch = extractNumericInch(line.size || line.name);
    if (inch !== null) cartSizes.push(inch);
    if (line.color) cartColors.add(line.color.toLowerCase().trim());

    const prod = products.find(p => p.id === line.id || p.name === line.name);
    if (prod) {
      if (prod.gauge) cartGauges.add(prod.gauge.toLowerCase().trim());
      if (isAccessoryProduct(prod)) hasAccessory = true;
      if (isPedestalProduct(prod)) hasPedestal = true;
      if (isCeilingProduct(prod)) hasCeiling = true;
    }
  }

  const avgCartQty = Math.max(1, Math.round(totalCartQty / Math.max(1, cart.length)));
  const defaultPackQty =
    avgCartQty >= 40 ? 20 : avgCartQty >= 15 ? 10 : avgCartQty >= 5 ? 5 : 1;

  // Build historical co-occurrence & factory-affinity statistics
  const globalCoPurchaseCount = new Map<number, number>();
  const factoryCoPurchaseCount = new Map<number, number>();
  const factoryHistoryCount = new Map<number, number>();
  const productByNameLower = new Map<string, Product>();
  for (const p of products) {
    productByNameLower.set(p.name.toLowerCase().trim(), p);
  }

  const normalizedFactory = (selectedFactory || '').trim().toLowerCase();

  for (const txn of transactions || []) {
    const txnProductIds = new Set<number>();

    if (txn.itemProductIds) {
      for (const rawId of txn.itemProductIds.split(',')) {
        const parsedId = parseInt(rawId.trim(), 10);
        if (!isNaN(parsedId)) txnProductIds.add(parsedId);
      }
    }

    if (txnProductIds.size === 0) {
      const parsedItems = parseTransactionItems(txn);
      for (const it of parsedItems) {
        const key = it.name.toLowerCase().trim();
        const exact = productByNameLower.get(key);
        if (exact) {
          txnProductIds.add(exact.id);
        } else {
          const fuzzy = products.find(
            p =>
              p.name.toLowerCase().includes(key) ||
              key.includes(p.name.toLowerCase())
          );
          if (fuzzy) txnProductIds.add(fuzzy.id);
        }
      }
    }

    if (txnProductIds.size === 0) continue;

    const isSameFactory =
      Boolean(normalizedFactory) &&
      normalizedFactory !== 'walk-in customer' &&
      (txn.factory || '').trim().toLowerCase() === normalizedFactory;

    let overlapsCart = false;
    for (const pid of txnProductIds) {
      if (cartProductSet.has(pid)) {
        overlapsCart = true;
        break;
      }
    }

    for (const pid of txnProductIds) {
      if (cartProductSet.has(pid)) continue;
      if (isSameFactory) {
        factoryHistoryCount.set(pid, (factoryHistoryCount.get(pid) || 0) + 1);
      }
      if (overlapsCart) {
        globalCoPurchaseCount.set(pid, (globalCoPurchaseCount.get(pid) || 0) + 1);
        if (isSameFactory) {
          factoryCoPurchaseCount.set(pid, (factoryCoPurchaseCount.get(pid) || 0) + 1);
        }
      }
    }
  }

  const candidates: PosRecommendation[] = [];

  for (const prod of products) {
    const variantKey = `${prod.id}__${(prod.color || '').trim().toLowerCase()}__${(
      prod.size || ''
    )
      .trim()
      .toLowerCase()}`;

    // Never suggest an item already in the cart with the same variant or product ID
    if (cartVariantKeys.has(variantKey) || cartProductSet.has(prod.id)) {
      continue;
    }

    const stockCheck = getCandidateAvailability(
      prod,
      remainingStock,
      cartQtyById.get(prod.id) || 0
    );

    if (!stockCheck.isFeasible) continue;

    let score = 0;
    const globalPairs = globalCoPurchaseCount.get(prod.id) || 0;
    const factoryPairs = factoryCoPurchaseCount.get(prod.id) || 0;
    const factoryOrders = factoryHistoryCount.get(prod.id) || 0;

    let kind: PosRecommendation['kind'] = 'size';
    let reason = '';
    let badgeText = '';

    // 1. Historical Co-Occurrence & Party Habit Score
    if (factoryPairs > 0) {
      score += factoryPairs * 42;
      kind = 'pairing';
      badgeText = `Party Pairing · ${factoryPairs}x`;
      reason = `${selectedFactory} ordered alongside this rod ${factoryPairs}x`;
    } else if (globalPairs > 0) {
      score += globalPairs * 32;
      kind = 'pairing';
      badgeText = `Bought Together ${globalPairs}x`;
      reason = `Frequently paired in ${globalPairs} past order${globalPairs > 1 ? 's' : ''}`;
    } else if (factoryOrders > 0) {
      score += factoryOrders * 20;
      kind = 'customer_habit';
      badgeText = `Party Regular · ${factoryOrders}x`;
      reason = `${selectedFactory} bought ${factoryOrders}x previously`;
    }

    // 2. Complementary Rod Size Check (adjacent standard commercial sizes)
    const candInch = extractNumericInch(prod.size || prod.name);
    let sizeBonus = 0;
    let matchedCartInch: number | null = null;
    if (candInch !== null && cartSizes.length > 0 && !cartSizes.includes(candInch)) {
      let bestDist = Infinity;
      for (const s of cartSizes) {
        const d = Math.abs(candInch - s);
        if (d > 0 && d < bestDist) {
          bestDist = d;
          matchedCartInch = s;
        }
      }
      if (bestDist <= 6) {
        sizeBonus = 28;
      } else if (bestDist <= 12) {
        sizeBonus = 22;
      } else if (bestDist <= 24) {
        sizeBonus = 12;
      }
    }
    score += sizeBonus;

    // 3. Accessory / Cross-Category Complement Check
    const candIsAccessory = isAccessoryProduct(prod);
    const candIsPedestal = isPedestalProduct(prod);
    const candIsCeiling = isCeilingProduct(prod);

    let categoryBonus = 0;
    if (candIsAccessory && !hasAccessory && (hasCeiling || hasPedestal)) {
      categoryBonus = 34;
    } else if (candIsPedestal && hasCeiling && !hasPedestal) {
      categoryBonus = 20;
    } else if (candIsCeiling && hasPedestal && !hasCeiling) {
      categoryBonus = 20;
    }
    score += categoryBonus;

    // 4. Finish, Gauge & Live Stock Headroom Check
    if (prod.color && cartColors.has(prod.color.toLowerCase().trim())) {
      score += 9;
    }
    if (prod.gauge && cartGauges.has(prod.gauge.toLowerCase().trim())) {
      score += 7;
    }
    if (stockCheck.availableUnits !== null) {
      if (stockCheck.availableUnits >= 25) score += 10;
      else if (stockCheck.availableUnits >= 10) score += 5;
      else if (stockCheck.availableUnits < 5) score -= 12;
    }

    // Assign clearest domain reason if not already set by strong pairing history
    if (!reason) {
      if (categoryBonus >= 30) {
        kind = 'accessory';
        badgeText = 'Accessory Match';
        reason = 'Hardware / mounting add-on missing from order';
      } else if (categoryBonus >= 18) {
        kind = 'accessory';
        badgeText = candIsPedestal ? 'Pedestal Pair' : 'Ceiling Pair';
        reason = candIsPedestal
          ? 'Rounds out order with pedestal fan rod'
          : 'Rounds out order with ceiling fan rod';
      } else if (sizeBonus > 0 && matchedCartInch !== null && candInch !== null) {
        kind = 'size';
        badgeText = `${candInch}" Size Pair`;
        reason = `Popular companion size to ${matchedCartInch}" rod`;
      } else {
        badgeText = prod.size || prod.cat || 'In Stock';
        reason = stockCheck.stockNote;
      }
    }

    // Only suggest meaningful algorithmic matches
    if (score < 12) continue;

    const boundedSuggestedQty =
      stockCheck.availableUnits !== null
        ? Math.max(1, Math.min(defaultPackQty, stockCheck.availableUnits))
        : defaultPackQty;

    candidates.push({
      key: variantKey,
      product: prod,
      suggestedColor: prod.color,
      suggestedSize: prod.size,
      suggestedQty: boundedSuggestedQty,
      score,
      kind,
      reason,
      badgeText,
      coPurchaseCount: factoryPairs || globalPairs,
      availableUnits: stockCheck.availableUnits,
      stockNote: stockCheck.stockNote
    });
  }

  candidates.sort((a, b) => b.score - a.score || (b.availableUnits ?? 0) - (a.availableUnits ?? 0));
  return candidates.slice(0, limit);
}
