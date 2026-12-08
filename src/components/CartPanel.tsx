import React, { useState, useMemo, useEffect } from 'react';
import {
  ShoppingCart,
  Plus,
  Minus,
  SlidersHorizontal,
  Scale,
  Sparkles,
  ArrowUp,
  PackageCheck,
  Layers,
  ChevronDown,
  ChevronUp,
  Tag,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Printer,
  Edit3,
  Search,
  Trash2,
  Wallet,
  FileText,
  Zap,
  Wand2
} from 'lucide-react';
import { CartLine, Factory, Product, AppLanguage, RawStockItem, RawSupplier, Transaction } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, todayISO } from '../utils/helpers';
import { parseTransactionItems } from '../utils/transactionPdf';
import { deriveMaterialUnitRates } from '../utils/batchProfitability';
import { computeCartSuggestions, PosRecommendation } from '../utils/posRecommendations';
import { TouchRangeSlider } from './TouchRangeSlider';
import { CustomerSignaturePad } from './CustomerSignaturePad';
import { hapticTap, hapticAddToCart, hapticTransactionComplete } from '../utils/haptics';

export interface PosCheckoutOptions {
  paymentMode: 'unpaid' | 'paid' | 'partial';
  paidAmount?: number;
  paymentMethod?: string;
  paymentDetail?: string;
  notes?: string;
  confirmed?: boolean;
  stayInPos?: boolean;
  printReceipt?: boolean;
  customerSignature?: string;
}

interface HeldPosOrder {
  holdId: string;
  savedAt: string;
  factory: string;
  orderDate: string;
  batchId: string;
  notes: string;
  cart: CartLine[];
  total: number;
  itemCount: number;
}

interface CartPanelProps {
  cart: CartLine[];
  factories: Factory[];
  products?: Product[];
  accessoryItems?: Product[];
  rawStock?: RawStockItem[];
  rawSuppliers?: RawSupplier[];
  transactions?: Transaction[];
  customerLedgers?: { name: string; entries: { debit?: number; credit?: number }[] }[];
  nextTxnId: string;
  language: AppLanguage;
  onAddToCart?: (product: Product, color?: string, size?: string, initialQty?: number) => void;
  onUpdateQty: (id: number, delta: number, color?: string | null, size?: string | null) => void;
  onSetQty?: (id: number, qty: number, color?: string | null, size?: string | null) => void;
  onUpdateLinePrice?: (id: number, newPrice: number, color?: string | null, size?: string | null) => void;
  onRemoveLine: (id: number, color?: string | null, size?: string | null) => void;
  onReplaceCart?: (lines: CartLine[]) => void;
  onClearCart: () => void;
  onCheckoutUnpaid: (
    factoryName: string,
    orderDate: string,
    batchId?: string,
    options?: PosCheckoutOptions
  ) => void;
  onScrollToProducts?: () => void;
}

const HELD_ORDERS_STORAGE_KEY = 'falcon_pos_held_orders_v1';
const LAST_FACTORY_STORAGE_KEY = 'falcon_pos_last_factory';
const STAY_POS_STORAGE_KEY = 'falcon_pos_stay_mode';

function getLineKey(line: Pick<CartLine, 'id' | 'color' | 'size'>): string {
  return `${line.id}__${line.color ?? ''}__${line.size ?? ''}`;
}

function estimateLineCostPerUnit(
  prod: Product | undefined,
  rates: ReturnType<typeof deriveMaterialUnitRates>
): number {
  if (!prod) return 0;
  let matCost = 0;
  if (prod.recipe && prod.recipe.length > 0) {
    for (const r of prod.recipe) {
      if (r.customerSupplied) continue;
      const lower = (r.material || '').toLowerCase();
      if (r.weightPerUnit && r.weightPerUnit > 0) {
        const rate = lower.includes('heavy')
          ? rates.heavyPipePerKg
          : lower.includes('powder') || lower.includes('paint')
          ? rates.powderPerKg
          : rates.steelPipePerKg;
        matCost += r.weightPerUnit * rate;
      } else if (r.itemsPerUnit && r.itemsPerUnit > 0) {
        const rate =
          lower.includes('bolt') || lower.includes('pin')
            ? rates.boltPerPc
            : lower.includes('bush')
            ? rates.bushingPerPc
            : rates.genericPcRate;
        matCost += r.itemsPerUnit * rate;
      }
    }
  } else {
    const w = prod.weight ? parseFloat(prod.weight.replace(/[^\d.]/g, '')) || 0.85 : 0.85;
    matCost = w * rates.steelPipePerKg + rates.boltPerPc + rates.bushingPerPc;
  }
  const spec = `${prod.name} ${prod.size || ''}`.toLowerCase();
  const labour = spec.includes('6"') ? 10 : spec.includes('12"') ? 12 : spec.includes('24"') ? 17 : 15;
  const isRaw = !prod.color || prod.color.toLowerCase().includes('none') || prod.color.toLowerCase().includes('raw');
  return Math.round(matCost + labour + (isRaw ? 0 : 7) + 2.5);
}

export const CartPanel: React.FC<CartPanelProps> = ({
  cart,
  factories,
  products = [],
  accessoryItems = [],
  rawStock = [],
  rawSuppliers = [],
  transactions = [],
  customerLedgers = [],
  nextTxnId,
  language,
  onAddToCart,
  onUpdateQty,
  onSetQty,
  onUpdateLinePrice,
  onRemoveLine,
  onReplaceCart,
  onClearCart,
  onCheckoutUnpaid,
  onScrollToProducts
}) => {
  const [selectedFactory, setSelectedFactory] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(LAST_FACTORY_STORAGE_KEY);
      if (saved) return saved;
    } catch {
      // ignore storage failure
    }
    return factories[0]?.name || 'Walk-in Customer';
  });
  const [factorySearch, setFactorySearch] = useState('');
  const [showFactorySearch, setShowFactorySearch] = useState(false);

  const [orderDate, setOrderDate] = useState(todayISO());
  const [expandedSliderKey, setExpandedSliderKey] = useState<string | null>(null);
  const [editingPriceKey, setEditingPriceKey] = useState<string | null>(null);
  const [draftPriceValue, setDraftPriceValue] = useState('');
  const [editingQtyKey, setEditingQtyKey] = useState<string | null>(null);
  const [draftQtyValue, setDraftQtyValue] = useState('');

  // Checkout Payment & Convenience State
  const [paymentMode, setPaymentMode] = useState<'unpaid' | 'paid' | 'partial'>('unpaid');
  const [partialPaidInput, setPartialPaidInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank' | 'Online' | 'Cheque'>('Cash');
  const [dispatchNote, setDispatchNote] = useState('');
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [customerSignature, setCustomerSignature] = useState<string | undefined>(undefined);
  const [stayInPos, setStayInPos] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STAY_POS_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Held / Parked Invoices
  const [heldOrders, setHeldOrders] = useState<HeldPosOrder[]>(() => {
    try {
      const raw = localStorage.getItem(HELD_ORDERS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [showHeldDrawer, setShowHeldDrawer] = useState(false);

  // Sync selectedFactory cleanly if factories load asynchronously or get removed
  useEffect(() => {
    if (selectedFactory === 'Walk-in Customer') return;
    const exists = factories.some(f => f.name === selectedFactory);
    if (!exists) {
      setSelectedFactory(factories[0]?.name || 'Walk-in Customer');
    }
  }, [factories, selectedFactory]);

  useEffect(() => {
    try {
      localStorage.setItem(LAST_FACTORY_STORAGE_KEY, selectedFactory);
    } catch {
      // ignore
    }
  }, [selectedFactory]);

  useEffect(() => {
    try {
      localStorage.setItem(STAY_POS_STORAGE_KEY, String(stayInPos));
    } catch {
      // ignore
    }
  }, [stayInPos]);

  useEffect(() => {
    try {
      localStorage.setItem(HELD_ORDERS_STORAGE_KEY, JSON.stringify(heldOrders));
    } catch {
      // ignore
    }
  }, [heldOrders]);

  // Discover existing batches across transactions
  const availableBatches = useMemo(() => {
    const set = new Set<string>();
    const currentMonthBatch = `BATCH-${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    set.add(currentMonthBatch);
    transactions.forEach(t => {
      if (t.batchId && t.batchId.trim()) set.add(t.batchId.trim());
    });
    return Array.from(set);
  }, [transactions]);

  const [selectedBatch, setSelectedBatch] = useState<string>(availableBatches[0] || 'BATCH-2026-09');
  const [isCustomBatch, setIsCustomBatch] = useState(false);
  const [customBatchText, setCustomBatchText] = useState('');
  const [showBomDrawer, setShowBomDrawer] = useState(true);
  const [showSuggestionsDrawer, setShowSuggestionsDrawer] = useState(true);

  const effectiveBatchId = isCustomBatch ? (customBatchText.trim() || 'CUSTOM-LOT') : selectedBatch;

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const totalAmount = cart.reduce((sum, line) => sum + line.price * line.qty, 0);
  const totalItems = cart.reduce((sum, line) => sum + line.qty, 0);

  // Parse total weight if items have weights (e.g. "0.85 kg")
  const totalWeightKg = cart.reduce((sum, line) => {
    if (!line.weight) return sum;
    const match = line.weight.match(/([\d.]+)/);
    const w = match ? parseFloat(match[1]) : 0;
    return sum + w * line.qty;
  }, 0);

  // Estimate gross profit on active invoice
  const materialRates = useMemo(
    () => deriveMaterialUnitRates(rawSuppliers, rawStock),
    [rawSuppliers, rawStock]
  );

  const estimatedProfitStats = useMemo(() => {
    if (cart.length === 0) return { estCost: 0, estProfit: 0, marginPct: 0 };
    let estCost = 0;
    for (const line of cart) {
      const prod = products.find(p => p.id === line.id || p.name === line.name);
      estCost += estimateLineCostPerUnit(prod, materialRates) * line.qty;
    }
    const estProfit = totalAmount - estCost;
    const marginPct = totalAmount > 0 ? (estProfit / totalAmount) * 100 : 0;
    return { estCost, estProfit, marginPct };
  }, [cart, products, materialRates, totalAmount]);

  // Calculate real-time BOM raw material requirements for all items in the invoice
  const bomImpact = useMemo(() => {
    const map = new Map<
      string,
      { material: string; requiredWeight: number; requiredPieces: number; currentStock?: RawStockItem }
    >();

    cart.forEach(c => {
      const prod = products.find(p => p.id === c.id || p.name === c.name);
      if (prod && prod.recipe && prod.recipe.length > 0) {
        prod.recipe.forEach(r => {
          if (!r.material) return;
          const mat = r.material.trim();
          if (!map.has(mat)) {
            const matchedStock = rawStock.find(rs => {
              const rsn = rs.name.toLowerCase();
              const mn = mat.toLowerCase();
              return (
                rsn.includes(mn) ||
                mn.includes(rsn) ||
                (mn.includes('steel pipe') && rsn.includes('steel pipe'))
              );
            });
            map.set(mat, { material: mat, requiredWeight: 0, requiredPieces: 0, currentStock: matchedStock });
          }
          const entry = map.get(mat)!;
          if (r.weightPerUnit) {
            entry.requiredWeight += r.weightPerUnit * c.qty;
          }
          if (r.itemsPerUnit) {
            entry.requiredPieces += r.itemsPerUnit * c.qty;
          }
        });
      }
    });

    return Array.from(map.values());
  }, [cart, products, rawStock]);

  // Combined catalog (products + workshop accessories/job items) for algorithmic suggestions
  const suggestionCatalog = useMemo(() => {
    const merged: Product[] = [];
    const seen = new Set<number>();
    for (const p of products) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        merged.push(p);
      }
    }
    for (const item of accessoryItems) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [products, accessoryItems]);

  // Algorithmic smart suggestions based on live remaining inventory & historical order pairings
  const smartSuggestions = useMemo<PosRecommendation[]>(() => {
    return computeCartSuggestions({
      cart,
      products: suggestionCatalog,
      rawStock,
      transactions,
      selectedFactory,
      limit: 4
    });
  }, [cart, suggestionCatalog, rawStock, transactions, selectedFactory]);

  // Filtered factory dropdown list
  const filteredFactories = useMemo(() => {
    const q = factorySearch.trim().toLowerCase();
    if (!q) return factories;
    return factories.filter(
      f =>
        f.name.toLowerCase().includes(q) ||
        (f.location || '').toLowerCase().includes(q) ||
        (f.contact || '').toLowerCase().includes(q)
    );
  }, [factories, factorySearch]);

  // Calculate selected factory's current outstanding balance from customer ledger
  const factoryBalance = useMemo(() => {
    if (!selectedFactory) return null;
    const ledger = customerLedgers.find(cl => cl.name === selectedFactory);
    if (!ledger || !ledger.entries || ledger.entries.length === 0) return 0;
    return ledger.entries.reduce((acc, e) => acc + (e.debit || 0) - (e.credit || 0), 0);
  }, [selectedFactory, customerLedgers]);

  // Latest order for selected factory (for 1-tap Repeat Last Order)
  const lastCustomerOrder = useMemo(() => {
    if (!selectedFactory || transactions.length === 0) return null;
    return transactions.find(txn => (txn.factory || 'Walk-in Customer') === selectedFactory) || null;
  }, [selectedFactory, transactions]);

  // Effective cash/payment amount entered for this checkout
  const effectivePaidNow = useMemo(() => {
    if (paymentMode === 'unpaid') return 0;
    if (paymentMode === 'paid') return totalAmount;
    const num = parseFloat(partialPaidInput) || 0;
    return Math.max(0, num);
  }, [paymentMode, partialPaidInput, totalAmount]);

  const appliedPaidToOrder = Math.min(totalAmount, effectivePaidNow);
  const changeReturn = effectivePaidNow > totalAmount ? effectivePaidNow - totalAmount : 0;
  const orderRemainingDue = Math.max(0, totalAmount - appliedPaidToOrder);
  const projectedClosingBalance =
    (factoryBalance || 0) + totalAmount - appliedPaidToOrder;

  const handleCheckout = (printReceipt = false) => {
    if (cart.length === 0 || !selectedFactory) return;
    hapticTransactionComplete();
    onCheckoutUnpaid(selectedFactory, orderDate, effectiveBatchId, {
      paymentMode,
      paidAmount: appliedPaidToOrder,
      paymentMethod: paymentMode === 'unpaid' ? undefined : paymentMethod,
      paymentDetail: dispatchNote.trim() || undefined,
      notes: dispatchNote.trim() || undefined,
      confirmed: paymentMode !== 'unpaid',
      stayInPos,
      printReceipt,
      customerSignature
    });
    // Reset order-specific settlement fields cleanly for next order
    setPaymentMode('unpaid');
    setPartialPaidInput('');
    setDispatchNote('');
    setShowNoteInput(false);
    setCustomerSignature(undefined);
  };

  const handleHoldCurrentBill = () => {
    if (cart.length === 0) return;
    hapticTap();
    const parked: HeldPosOrder = {
      holdId: `HOLD-${Date.now().toString(36).toUpperCase()}`,
      savedAt: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      factory: selectedFactory,
      orderDate,
      batchId: effectiveBatchId,
      notes: dispatchNote,
      cart: cart.map(c => ({ ...c })),
      total: totalAmount,
      itemCount: totalItems
    };
    setHeldOrders(prev => [parked, ...prev].slice(0, 12));
    setShowHeldDrawer(true);
    setDispatchNote('');
    setCustomerSignature(undefined);
    onReplaceCart ? onReplaceCart([]) : onClearCart();
  };

  const handleResumeHeldBill = (held: HeldPosOrder) => {
    hapticAddToCart();
    // Park current non-empty cart automatically before resuming so nothing is lost
    if (cart.length > 0) {
      const currentSnapshot: HeldPosOrder = {
        holdId: `HOLD-${Date.now().toString(36).toUpperCase()}`,
        savedAt: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        factory: selectedFactory,
        orderDate,
        batchId: effectiveBatchId,
        notes: dispatchNote,
        cart: cart.map(c => ({ ...c })),
        total: totalAmount,
        itemCount: totalItems
      };
      setHeldOrders(prev => [currentSnapshot, ...prev.filter(h => h.holdId !== held.holdId)].slice(0, 12));
    } else {
      setHeldOrders(prev => prev.filter(h => h.holdId !== held.holdId));
    }

    setSelectedFactory(held.factory);
    setOrderDate(held.orderDate || todayISO());
    setDispatchNote(held.notes || '');
    if (availableBatches.includes(held.batchId)) {
      setIsCustomBatch(false);
      setSelectedBatch(held.batchId);
    } else if (held.batchId) {
      setIsCustomBatch(true);
      setCustomBatchText(held.batchId);
    }

    if (onReplaceCart) {
      onReplaceCart(held.cart.map(c => ({ ...c })));
    } else if (onAddToCart) {
      held.cart.forEach(c => {
        const prod = products.find(p => p.id === c.id || p.name === c.name);
        if (prod) onAddToCart(prod, c.color || undefined, c.size || undefined, c.qty);
      });
    }
    setShowHeldDrawer(false);
  };

  const handleRepeatLastOrder = () => {
    if (!lastCustomerOrder) return;
    const parsedItems = parseTransactionItems(lastCustomerOrder);
    if (parsedItems.length === 0) return;

    const productIds = (lastCustomerOrder.itemProductIds || '')
      .split(',')
      .map(s => parseInt(s.trim(), 10));

    const rebuiltLines: CartLine[] = parsedItems.map((it, idx) => {
      const pid = !isNaN(productIds[idx]) ? productIds[idx] : undefined;
      const matchedProd =
        (pid !== undefined ? products.find(p => p.id === pid) : undefined) ||
        products.find(p => p.name.toLowerCase() === it.name.toLowerCase());
      return {
        id: matchedProd?.id ?? pid ?? Date.now() + idx,
        name: it.name,
        price: it.rate > 0 ? it.rate : matchedProd?.price ?? 0,
        qty: Math.max(1, it.qty || 1),
        color: it.color && it.color !== '-' ? it.color : matchedProd?.color || null,
        size: it.size && it.size !== '-' ? it.size : matchedProd?.size || null,
        weight: matchedProd?.weight || null
      };
    });

    hapticAddToCart();
    if (onReplaceCart) {
      onReplaceCart(rebuiltLines);
    } else if (onAddToCart) {
      rebuiltLines.forEach(line => {
        const prod = products.find(p => p.id === line.id) || {
          id: line.id,
          name: line.name,
          price: line.price,
          cat: 'Rod (Ceiling)',
          color: line.color || undefined,
          size: line.size || undefined,
          weight: line.weight || undefined
        };
        onAddToCart(prod, line.color || undefined, line.size || undefined, line.qty);
      });
    }
  };

  const handleSetLineQty = (line: CartLine, targetQty: number) => {
    if (onSetQty) {
      onSetQty(line.id, targetQty, line.color, line.size);
    } else {
      onUpdateQty(line.id, targetQty - line.qty, line.color, line.size);
    }
  };

  const handleCommitInlinePrice = (line: CartLine) => {
    const parsed = parseFloat(draftPriceValue);
    if (!isNaN(parsed) && parsed >= 0 && onUpdateLinePrice) {
      onUpdateLinePrice(line.id, parsed, line.color, line.size);
    }
    setEditingPriceKey(null);
  };

  const handleCommitInlineQty = (line: CartLine) => {
    const parsed = parseInt(draftQtyValue, 10);
    if (!isNaN(parsed) && parsed >= 0) {
      handleSetLineQty(line, parsed);
    }
    setEditingQtyKey(null);
  };

  const handleQuickAdd = (prod: Product, defaultQty: number = 10) => {
    hapticAddToCart();
    if (onAddToCart) {
      onAddToCart(prod, prod.color, prod.size, defaultQty);
    }
  };

  return (
    <div
      id="cart-panel-section"
      className="w-full max-w-full overflow-x-hidden break-words lg:w-88 xl:w-96 bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl flex flex-col shrink-0 shadow-xl overflow-hidden font-mono"
    >
      {/* Header */}
      <div className="p-4 border-b border-[var(--steel-line)] flex items-center justify-between gap-2 bg-[var(--panel-raised)]/40 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 flex items-center justify-center text-[var(--yellow)] shrink-0">
            <ShoppingCart size={16} />
          </div>
          <div className="min-w-0">
            <h2 className="font-serif font-black text-sm text-[var(--text)] leading-tight truncate">
              {t('current_invoice')}
            </h2>
            <p className="text-[10px] text-[var(--text-dim)] truncate">
              POS Order Booking & Settlement
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {heldOrders.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHeldDrawer(v => !v)}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                showHeldDrawer
                  ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                  : 'bg-[var(--panel-raised)] text-[var(--text)] border-[var(--steel-line)] hover:border-[var(--yellow)]'
              }`}
              title="View parked/held draft bills"
            >
              <PauseCircle size={12} />
              <span>Held ({heldOrders.length})</span>
            </button>
          )}
          <span className="font-mono text-xs font-bold text-black bg-[var(--yellow)] px-2.5 py-1 rounded-lg shadow-xs border border-black/15 whitespace-nowrap">
            #{nextTxnId}
          </span>
        </div>
      </div>

      {/* Parked / Held Draft Bills Drawer */}
      {showHeldDrawer && heldOrders.length > 0 && (
        <div className="p-3 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/70 space-y-2 text-xs">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-dim)]">
            <span>Parked Draft Bills ({heldOrders.length})</span>
            <button
              type="button"
              onClick={() => setShowHeldDrawer(false)}
              className="hover:text-[var(--text)] cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {heldOrders.map(h => (
              <div
                key={h.holdId}
                className="p-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[var(--text)] truncate text-[11px]">
                    {h.factory}
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                    {h.itemCount} pcs · {fmt(h.total)} · {h.savedAt}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleResumeHeldBill(h)}
                    className="px-2 py-1 rounded-lg bg-[var(--yellow)] text-black font-bold text-[10px] flex items-center gap-1 cursor-pointer hover:opacity-90"
                  >
                    <PlayCircle size={11} />
                    <span>Resume</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeldOrders(prev => prev.filter(x => x.holdId !== h.holdId))}
                    className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--red)] cursor-pointer"
                    title="Discard held bill"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Invoice Meta: Customer Factory & Date at the top */}
      <div className="p-3.5 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/25 space-y-2.5 shrink-0 text-xs">
        {/* Factory / Customer Selection with Live Khata Balance & Quick Search */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-1.5">
              <label className="text-[10px] uppercase font-bold text-[var(--text-dim)] tracking-wider">
                {t('factory_workshop')}
              </label>
              {factories.length > 4 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowFactorySearch(v => !v);
                    if (showFactorySearch) setFactorySearch('');
                  }}
                  className="p-0.5 rounded text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                  title="Search customer factory"
                >
                  <Search size={11} />
                </button>
              )}
            </div>
            {factoryBalance !== null && (
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded tabular-nums border ${
                  factoryBalance > 0
                    ? 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30'
                    : factoryBalance < 0
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-[var(--panel-raised)] text-[var(--text-dim)] border-[var(--steel-line)]'
                }`}
                title="Current Customer Ledger Balance"
              >
                {factoryBalance > 0
                  ? `Khata: Rs ${fmt(factoryBalance)} (Dr)`
                  : factoryBalance < 0
                  ? `Advance: Rs ${fmt(Math.abs(factoryBalance))} (Cr)`
                  : 'Khata: Nil'}
              </span>
            )}
          </div>

          {showFactorySearch && (
            <input
              type="text"
              value={factorySearch}
              onChange={e => setFactorySearch(e.target.value)}
              placeholder="Filter customer factory by name or city..."
              className="w-full mb-1.5 bg-[var(--panel)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-lg px-2.5 py-1 text-[11px] text-[var(--text)] outline-none"
            />
          )}

          <select
            value={selectedFactory}
            onChange={e => setSelectedFactory(e.target.value)}
            className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] font-semibold truncate outline-none transition"
          >
            {filteredFactories.map(f => (
              <option key={f.name} value={f.name}>
                {f.name}
              </option>
            ))}
            {selectedFactory !== 'Walk-in Customer' &&
              !filteredFactories.some(f => f.name === selectedFactory) && (
                <option value={selectedFactory}>{selectedFactory}</option>
              )}
            <option value="Walk-in Customer">Walk-in Customer (Cash / Direct)</option>
          </select>

          {/* 1-Tap Repeat Last Order Shortcut */}
          {lastCustomerOrder && (
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
              <span className="text-[var(--text-dim)] truncate">
                Last: #{lastCustomerOrder.id} ({lastCustomerOrder.itemCount} pcs · {fmt(lastCustomerOrder.total)})
              </span>
              <button
                type="button"
                onClick={handleRepeatLastOrder}
                className="px-2 py-0.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--yellow)] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition"
                title="Load items and rates from this party's last order"
              >
                <RotateCcw size={10} />
                <span>Repeat Last</span>
              </button>
            </div>
          )}
        </div>

        {/* Date & Production Batch Row */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] uppercase font-bold text-[var(--text-dim)] tracking-wider mb-1">
              {t('entry_date')}
            </label>
            <input
              type="date"
              value={orderDate}
              onChange={e => setOrderDate(e.target.value)}
              className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] uppercase font-bold text-[var(--yellow)] tracking-wider flex items-center gap-1">
                <Layers size={10} />
                <span>Batch Lot</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setIsCustomBatch(!isCustomBatch);
                  if (!isCustomBatch && !customBatchText) {
                    setCustomBatchText(`BATCH-${new Date().getFullYear()}-LOT01`);
                  }
                }}
                className="text-[9px] text-[var(--text-dim)] hover:text-[var(--yellow)] underline cursor-pointer"
              >
                {isCustomBatch ? 'Select List' : '+ New Lot'}
              </button>
            </div>

            {isCustomBatch ? (
              <input
                type="text"
                placeholder="e.g. BATCH-2026-LOT01"
                value={customBatchText}
                onChange={e => setCustomBatchText(e.target.value.toUpperCase())}
                className="w-full bg-[var(--panel-raised)] border border-[var(--yellow)]/50 focus:border-[var(--yellow)] rounded-xl px-2 py-1.5 text-[11px] text-[var(--yellow)] font-bold outline-none uppercase"
              />
            ) : (
              <select
                value={selectedBatch}
                onChange={e => {
                  if (e.target.value === '__NEW__') {
                    setIsCustomBatch(true);
                    setCustomBatchText(`BATCH-${new Date().getFullYear()}-LOT01`);
                  } else {
                    setSelectedBatch(e.target.value);
                  }
                }}
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-2 py-1.5 text-[11px] text-[var(--text)] font-semibold truncate outline-none cursor-pointer"
              >
                {availableBatches.map(b => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                <option value="__NEW__">+ Custom Batch...</option>
              </select>
            )}
          </div>
        </div>

        {/* Selected Batch Active Indicator */}
        <div className="flex items-center justify-between px-2.5 py-1 bg-amber-500/10 border border-amber-500/25 rounded-lg text-[10px]">
          <span className="text-[var(--text-dim)] flex items-center gap-1">
            <Tag size={10} className="text-[var(--yellow)]" />
            <span>Assigned Lot:</span>
          </span>
          <span className="font-bold text-amber-800 dark:text-amber-300 font-mono tracking-wider">
            {effectiveBatchId}
          </span>
        </div>
      </div>

      {/* Cart Line Items or Enhanced Empty State */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 min-h-[180px] max-h-[50vh] lg:max-h-[460px]">
        {cart.length === 0 ? (
          <div className="text-center py-5 px-2 text-[var(--text-dim)] font-mono text-xs space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center mx-auto text-[var(--yellow)]">
              <ShoppingCart size={22} />
            </div>

            <div>
              <p className="font-bold text-[var(--text)] text-xs">{t('invoice_empty')}</p>
              <p className="text-[11px] text-[var(--text-dim)] mt-0.5">{t('tap_product_add')}</p>
            </div>

            {/* Quick-Add Popular Rod Shortcuts */}
            {products.length > 0 && (
              <div className="pt-2 border-t border-[var(--steel-line)]/60 text-left space-y-2">
                <div className="flex items-center justify-between text-[10px] font-bold text-[var(--yellow)] uppercase tracking-wider">
                  <span className="flex items-center gap-1">
                    <Sparkles size={11} />
                    <span>Quick Add Popular Rods</span>
                  </span>
                  <span className="text-[var(--text-dim)] lowercase">(+10 pcs pack)</span>
                </div>

                <div className="space-y-1.5">
                  {products.slice(0, 4).map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleQuickAdd(p, 10)}
                      className="w-full p-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-left flex items-center justify-between transition cursor-pointer group active:scale-[0.99]"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-bold text-[var(--text)] text-[11px] truncate group-hover:text-[var(--yellow)]">
                          {p.name}
                        </div>
                        <div className="text-[9px] text-[var(--text-dim)]">
                          {[p.size, p.weight].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="font-bold text-[var(--yellow)] text-xs">
                          {fmt(p.price)}
                        </div>
                        <span className="text-[9px] text-[var(--green)] font-bold">
                          + Add 10
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {onScrollToProducts && (
              <button
                type="button"
                onClick={onScrollToProducts}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--yellow)] hover:underline font-bold cursor-pointer pt-1"
              >
                <ArrowUp size={12} />
                <span>Browse Full Rods Catalog Above</span>
              </button>
            )}
          </div>
        ) : (
          cart.map(line => {
            const lineKey = getLineKey(line);
            const isSliderOpen = expandedSliderKey === lineKey;
            const isEditingPrice = editingPriceKey === lineKey;
            const isEditingQty = editingQtyKey === lineKey;
            const catalogProd = products.find(p => p.id === line.id);
            const priceModified = catalogProd && catalogProd.price !== line.price;
            const unitWeightNum = line.weight ? parseFloat(line.weight.replace(/[^\d.]/g, '')) || 0 : 0;
            const lineWeightTotal = unitWeightNum > 0 ? (unitWeightNum * line.qty).toFixed(1) : null;

            return (
              <div
                key={lineKey}
                className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] font-mono text-xs space-y-2 transition"
              >
                {/* Main Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-[var(--text)] truncate text-xs">{line.name}</div>
                    <div className="text-[10px] text-[var(--text-dim)] flex items-center gap-1.5 flex-wrap mt-0.5 tabular-nums">
                      {isEditingPrice ? (
                        <form
                          onSubmit={e => {
                            e.preventDefault();
                            handleCommitInlinePrice(line);
                          }}
                          className="inline-flex items-center gap-1"
                        >
                          <span className="text-[var(--yellow)] font-bold">Rs</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            autoFocus
                            value={draftPriceValue}
                            onChange={e => setDraftPriceValue(e.target.value)}
                            onBlur={() => handleCommitInlinePrice(line)}
                            className="w-16 px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--yellow)] text-[var(--text)] text-[11px] font-bold outline-none"
                          />
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPriceKey(lineKey);
                            setDraftPriceValue(String(line.price));
                          }}
                          className="inline-flex items-center gap-1 text-[var(--yellow)] font-semibold hover:underline cursor-pointer"
                          title="Tap to override unit rate for this bill"
                        >
                          <span>{fmt(line.price)} / pc</span>
                          <Edit3 size={9} className="opacity-75" />
                        </button>
                      )}
                      {priceModified && catalogProd && onUpdateLinePrice && (
                        <button
                          type="button"
                          onClick={() => onUpdateLinePrice(line.id, catalogProd.price, line.color, line.size)}
                          className="text-[9px] px-1 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 cursor-pointer"
                          title={`Catalog rate: ${fmt(catalogProd.price)} — click to reset`}
                        >
                          Reset
                        </button>
                      )}
                      {line.size && <span>· {line.size}</span>}
                      {line.color && <span>· {line.color}</span>}
                      {lineWeightTotal && (
                        <span className="text-amber-800 dark:text-amber-300 font-medium inline-flex items-center gap-0.5 bg-amber-500/12 px-1 rounded">
                          <Scale size={9} />
                          {lineWeightTotal} kg
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Line total & remove */}
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-bold text-[var(--yellow)]">{fmt(line.price * line.qty)}</div>
                    <button
                      type="button"
                      onClick={() => onRemoveLine(line.id, line.color, line.size)}
                      className="text-[10px] text-[var(--red)] hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                {/* Quantity Stepper + Direct Qty Input + Quick Bundle Row */}
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--steel-line)]/50">
                  <div className="flex items-center gap-1 bg-[var(--panel)] rounded-lg border border-[var(--steel-line)] p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateQty(line.id, -1, line.color, line.size)}
                      className="w-6 h-6 rounded text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)] active:scale-90 flex items-center justify-center transition cursor-pointer touch-manipulation"
                      aria-label="Decrease quantity"
                    >
                      <Minus size={12} />
                    </button>

                    {isEditingQty ? (
                      <form
                        onSubmit={e => {
                          e.preventDefault();
                          handleCommitInlineQty(line);
                        }}
                      >
                        <input
                          type="number"
                          min="1"
                          autoFocus
                          value={draftQtyValue}
                          onChange={e => setDraftQtyValue(e.target.value)}
                          onBlur={() => handleCommitInlineQty(line)}
                          className="w-12 text-center bg-[var(--panel-raised)] border border-[var(--yellow)] rounded text-xs font-bold text-[var(--text)] py-0.5 outline-none tabular-nums"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQtyKey(lineKey);
                          setDraftQtyValue(String(line.qty));
                        }}
                        className="font-bold text-xs px-2 py-0.5 rounded text-[var(--yellow)] hover:bg-[var(--panel-raised)] tabular-nums cursor-pointer"
                        title="Tap to type exact quantity"
                      >
                        {line.qty}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onUpdateQty(line.id, 1, line.color, line.size)}
                      className="w-6 h-6 rounded text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)] active:scale-90 flex items-center justify-center transition cursor-pointer touch-manipulation"
                      aria-label="Increase quantity"
                    >
                      <Plus size={12} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedSliderKey(isSliderOpen ? null : lineKey)}
                      className={`w-6 h-6 rounded flex items-center justify-center transition cursor-pointer ${
                        isSliderOpen
                          ? 'bg-[var(--yellow)] text-black'
                          : 'text-[var(--text-dim)] hover:text-[var(--yellow)]'
                      }`}
                      title="Open touch slider & preset bundles"
                    >
                      <SlidersHorizontal size={11} />
                    </button>
                  </div>

                  {/* Quick Pack Buttons (+10, +20, +50) */}
                  <div className="flex items-center gap-1 shrink-0 text-[10px]">
                    {[10, 20, 50].map(addCount => (
                      <button
                        key={addCount}
                        type="button"
                        onClick={() => onUpdateQty(line.id, addCount, line.color, line.size)}
                        className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--yellow)] font-bold transition cursor-pointer tabular-nums"
                      >
                        +{addCount}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Touch-Friendly Range Slider Drawer */}
                {isSliderOpen && (
                  <div className="pt-2 pb-1 px-2.5 rounded-lg bg-[var(--panel)] border border-[var(--yellow)]/35 space-y-1">
                    <TouchRangeSlider
                      value={line.qty}
                      min={1}
                      max={Math.max(150, line.qty + 50)}
                      step={1}
                      unit="pcs"
                      label="Touch Quantity Slider"
                      onChange={val => handleSetLineQty(line, val)}
                      presets={[1, 5, 10, 15, 20, 25, 50, 100]}
                      secondaryInfo={
                        unitWeightNum > 0
                          ? `Total: ${(line.qty * unitWeightNum).toFixed(1)} kg (${line.weight}) · Rs ${fmt(
                              line.price * line.qty
                            )}`
                          : `Total: Rs ${fmt(line.price * line.qty)}`
                      }
                      colorScheme="amber"
                    />
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Algorithmic Smart Suggestions: Companion Rod Sizes & Accessories */}
        {cart.length > 0 && smartSuggestions.length > 0 && (
          <div className="mt-2 pt-2.5 border-t border-[var(--steel-line)]/60 space-y-2">
            <button
              type="button"
              onClick={() => setShowSuggestionsDrawer(v => !v)}
              className="w-full flex items-center justify-between text-left cursor-pointer"
            >
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--yellow)] flex items-center gap-1.5">
                <Wand2 size={11} />
                <span>Suggested Pairings & Sizes ({smartSuggestions.length})</span>
              </span>
              <span className="text-[10px] text-[var(--text-dim)] flex items-center gap-1">
                <span>{showSuggestionsDrawer ? 'Hide' : 'Show'}</span>
                {showSuggestionsDrawer ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </span>
            </button>

            {showSuggestionsDrawer && (
              <div className="space-y-1.5">
                {smartSuggestions.map(rec => (
                  <div
                    key={rec.key}
                    className="p-2 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)]/60 flex items-center justify-between gap-2 transition"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-[11px] text-[var(--text)] truncate">
                          {rec.product.name}
                        </span>
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap shrink-0 border ${
                            rec.kind === 'pairing'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : rec.kind === 'accessory'
                              ? 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30'
                              : 'bg-[var(--panel-raised)] text-[var(--text-dim)] border-[var(--steel-line)]'
                          }`}
                        >
                          {rec.badgeText}
                        </span>
                      </div>

                      <div className="text-[10px] text-[var(--text-dim)] flex items-center gap-1.5 flex-wrap tabular-nums">
                        <span className="font-semibold text-[var(--yellow)]">
                          {fmt(rec.product.price)}
                        </span>
                        <span>· {rec.reason}</span>
                        {rec.availableUnits !== null && (
                          <span className="text-[var(--green)] font-medium">
                            · {rec.stockNote}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        hapticAddToCart();
                        onAddToCart?.(
                          rec.product,
                          rec.suggestedColor,
                          rec.suggestedSize,
                          rec.suggestedQty
                        );
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-[10px] uppercase tracking-wide hover:opacity-90 active:scale-95 transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                      title={`Add ${rec.suggestedQty} pcs (${rec.stockNote})`}
                    >
                      <Plus size={11} />
                      <span>Add {rec.suggestedQty}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer / Checkout Controls */}
      <div className="p-4 border-t border-[var(--steel-line)] bg-[var(--panel-raised)]/30 space-y-3 font-mono text-xs shrink-0 pb-16 lg:pb-4">
        {/* Real-Time BOM Recipe Raw Material Draw Indicator */}
        {bomImpact.length > 0 && (
          <div className="bg-[var(--panel-raised)] border border-[var(--yellow)]/30 rounded-xl p-2.5 space-y-2">
            <button
              type="button"
              onClick={() => setShowBomDrawer(!showBomDrawer)}
              className="w-full flex items-center justify-between text-left cursor-pointer"
            >
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-[var(--yellow)] uppercase tracking-wider">
                <Layers size={12} />
                <span>BOM Raw Stock Draw ({bomImpact.length} Mat)</span>
              </div>
              <div className="flex items-center gap-1 text-[10px] text-[var(--text-dim)]">
                <span>{showBomDrawer ? 'Hide' : 'View'}</span>
                {showBomDrawer ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </div>
            </button>

            {showBomDrawer && (
              <div className="space-y-1.5 pt-1 border-t border-[var(--steel-line)]/50">
                {bomImpact.map((b, idx) => {
                  const stockWeight = b.currentStock?.weight ?? b.currentStock?.initialWeight ?? 0;
                  const stockPieces =
                    b.currentStock?.quantity ?? b.currentStock?.items ?? b.currentStock?.initialQuantity ?? 0;
                  const isKg = b.requiredWeight > 0;
                  const reqAmt = isKg ? b.requiredWeight : b.requiredPieces;
                  const unitStr = isKg ? 'kg' : 'pcs';
                  const availAmt = isKg ? stockWeight : stockPieces;
                  const isShortage = availAmt < reqAmt;

                  return (
                    <div
                      key={idx}
                      className={`flex items-center justify-between text-[10px] px-2 py-1 rounded-lg border tabular-nums ${
                        isShortage
                          ? 'bg-rose-500/12 border-rose-500/35 text-rose-700 dark:text-rose-300'
                          : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text)]'
                      }`}
                    >
                      <div className="truncate max-w-[130px] font-medium" title={b.material}>
                        {b.material}
                      </div>
                      <div className="flex items-center gap-1.5 font-mono">
                        <span className="font-bold text-[var(--yellow)]">
                          -{reqAmt.toFixed(isKg ? 2 : 0)} {unitStr}
                        </span>
                        <span className="text-[var(--text-dim)] text-[9px]">
                          ({availAmt.toFixed(isKg ? 1 : 0)})
                        </span>
                        {isShortage && (
                          <span className="text-[9px] font-bold text-rose-700 dark:text-rose-300 bg-rose-500/15 px-1 rounded">
                            Short
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Settlement Mode & Optional Dispatch Note (when cart has items) */}
        {cart.length > 0 && (
          <div className="space-y-2 bg-[var(--panel-raised)]/60 border border-[var(--steel-line)] rounded-xl p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase font-bold text-[var(--text-dim)] flex items-center gap-1">
                <Wallet size={11} className="text-[var(--yellow)]" />
                <span>Settlement</span>
              </span>
              <button
                type="button"
                onClick={() => setShowNoteInput(v => !v)}
                className="text-[10px] text-[var(--text-dim)] hover:text-[var(--yellow)] flex items-center gap-1 cursor-pointer"
              >
                <FileText size={10} />
                <span>{dispatchNote ? 'Edit Note' : '+ Bilty / Note'}</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'unpaid', label: 'Khata Due' },
                  { id: 'paid', label: 'Paid Full' },
                  { id: 'partial', label: 'Advance' }
                ] as const
              ).map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMode(m.id)}
                  className={`py-1 px-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer whitespace-nowrap ${
                    paymentMode === m.id
                      ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                      : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {paymentMode !== 'unpaid' && (
              <div className="space-y-1.5 pt-1">
                <div className="grid grid-cols-4 gap-1">
                  {(['Cash', 'Bank', 'Online', 'Cheque'] as const).map(method => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`py-1 rounded text-[10px] font-semibold border cursor-pointer transition ${
                        paymentMethod === method
                          ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-700 dark:text-emerald-300 font-bold'
                          : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>

                {paymentMode === 'partial' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={partialPaidInput}
                      onChange={e => setPartialPaidInput(e.target.value)}
                      placeholder={`Cash received (e.g. ${Math.round(totalAmount / 2)})`}
                      className="flex-1 bg-[var(--panel)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-lg px-2.5 py-1 text-xs font-bold text-[var(--text)] outline-none tabular-nums"
                    />
                    <span className="text-[10px] text-[var(--text-dim)] tabular-nums whitespace-nowrap">
                      {changeReturn > 0
                        ? `Change: ${fmt(changeReturn)}`
                        : `Due: ${fmt(orderRemainingDue)}`}
                    </span>
                  </div>
                )}
              </div>
            )}

            {(showNoteInput || dispatchNote) && (
              <input
                type="text"
                value={dispatchNote}
                onChange={e => setDispatchNote(e.target.value)}
                placeholder="Bilty #, vehicle, or special finish note..."
                className="w-full bg-[var(--panel)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-lg px-2.5 py-1 text-[11px] text-[var(--text)] outline-none"
              />
            )}
          </div>
        )}

        {/* Digital Customer Signature Pad (when cart has items) */}
        {cart.length > 0 && (
          <div className="bg-[var(--panel-raised)]/60 border border-[var(--steel-line)] rounded-xl p-2.5">
            <CustomerSignaturePad
              value={customerSignature}
              onChange={setCustomerSignature}
              signerLabel={selectedFactory}
              height={116}
            />
          </div>
        )}

        {/* Sums, Weight, Est Margin & Projected Closing Khata */}
        <div className="space-y-1.5 tabular-nums">
          <div className="flex justify-between items-center text-[var(--text-dim)]">
            <span>{t('items_label')}</span>
            <div className="flex items-center gap-2">
              {totalWeightKg > 0 && (
                <span className="text-amber-800 dark:text-amber-300 font-semibold flex items-center gap-1 bg-amber-500/12 px-1.5 py-0.5 rounded border border-amber-500/25 text-[11px]">
                  <Scale size={11} />
                  {totalWeightKg.toFixed(1)} kg
                </span>
              )}
              <span className="font-bold text-[var(--text)]">{totalItems} pcs</span>
            </div>
          </div>

          {cart.length > 0 && (
            <div className="flex justify-between items-center text-[10px] text-[var(--text-dim)]">
              <span>Est. Gross Profit:</span>
              <span
                className={`font-bold ${
                  estimatedProfitStats.estProfit >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'
                }`}
              >
                {fmt(Math.round(estimatedProfitStats.estProfit))} ({estimatedProfitStats.marginPct.toFixed(0)}%)
              </span>
            </div>
          )}

          {cart.length > 0 && factoryBalance !== null && (
            <div className="flex justify-between items-center text-[10px] text-[var(--text-dim)]">
              <span>Closing Khata After Order:</span>
              <span className="font-bold text-[var(--text)]">
                Rs {fmt(Math.abs(projectedClosingBalance))}{' '}
                {projectedClosingBalance > 0 ? '(Dr)' : projectedClosingBalance < 0 ? '(Cr)' : '(Nil)'}
              </span>
            </div>
          )}

          <div className="flex justify-between items-baseline font-bold text-sm text-[var(--text)] pt-1.5 border-t border-[var(--steel-line)]/50">
            <span>{t('total_label')}</span>
            <span className="text-lg text-[var(--yellow)] font-black">{fmt(totalAmount)}</span>
          </div>
        </div>

        {/* Rapid POS Mode & Checkout Actions */}
        <div className="space-y-2 pt-0.5">
          <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)]">
            <button
              type="button"
              onClick={() => setStayInPos(v => !v)}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border transition cursor-pointer ${
                stayInPos
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-bold'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
              title="Stay in POS terminal after booking instead of jumping to Orders tab"
            >
              <Zap size={11} />
              <span>Rapid POS: {stayInPos ? 'Stay Here' : 'Open Orders'}</span>
            </button>

            {cart.length > 0 && (
              <button
                type="button"
                onClick={handleHoldCurrentBill}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-semibold transition cursor-pointer"
                title="Park current invoice and start a new bill"
              >
                <PauseCircle size={11} />
                <span>Hold Bill</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={cart.length === 0 || !selectedFactory}
              onClick={() => handleCheckout(false)}
              className="flex-1 py-3 px-3 rounded-xl bg-[var(--yellow)] text-black font-black text-xs uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90 active:scale-[0.98] transition shadow-lg flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
            >
              <PackageCheck size={16} />
              <span className="truncate">
                {cart.length > 0
                  ? `${paymentMode === 'paid' ? 'Book & Paid' : 'Book'} #${nextTxnId}`
                  : t('unpaid_order_btn')}
              </span>
            </button>

            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => handleCheckout(true)}
                className="py-3 px-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--yellow)]/50 hover:bg-[var(--yellow)] hover:text-black text-[var(--yellow)] font-bold text-xs transition flex items-center justify-center gap-1 cursor-pointer shrink-0"
                title="Book order & print thermal receipt immediately"
              >
                <Printer size={16} />
              </button>
            )}
          </div>

          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCustomerSignature(undefined);
                onClearCart();
              }}
              className="w-full py-2 rounded-xl border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--red)] hover:border-[var(--red)] transition cursor-pointer"
            >
              Clear Invoice
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
