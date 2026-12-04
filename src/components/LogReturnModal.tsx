import React, { useState, useMemo, useEffect } from 'react';
import { X } from 'lucide-react';
import { ProductReturn, Factory, Product, Transaction, AppLanguage } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, todayISO } from '../utils/helpers';

export const RETURN_REASON_CHIPS = [
  'Defective',
  'Wrong Size',
  'Customer Return',
  'Paint Flaking / Chipped',
  'Broken Weld Spot',
  'Thread Pitch / Alignment',
  'Bent / Warped Pipe',
  'Clamp / Bolt Missing'
];

const QUICK_QTY_PRESETS = [1, 2, 5, 10, 20, 50];
const PROCESSING_COST_PRESETS = [0, 250, 500, 1000, 2500];

interface LogReturnModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  factories: Factory[];
  returns?: ProductReturn[];
  transactions?: Transaction[];
  language: AppLanguage;
  onLogReturn: (entry: Omit<ProductReturn, 'id' | 'status'>) => boolean | void;
}

export const LogReturnModal: React.FC<LogReturnModalProps> = ({
  isOpen,
  onClose,
  products,
  factories,
  returns = [],
  transactions = [],
  language,
  onLogReturn
}) => {
  const [selectedProduct, setSelectedProduct] = useState(products[0]?.name || '');
  const [customProductMode, setCustomProductMode] = useState(products.length === 0);
  const [customProductName, setCustomProductName] = useState('');
  const [selectedFactory, setSelectedFactory] = useState(factories[0]?.name || 'Walk-in Customer');
  const [customFactoryMode, setCustomFactoryMode] = useState(false);
  const [customFactoryName, setCustomFactoryName] = useState('');
  const [linkedOrderId, setLinkedOrderId] = useState('');
  const [qty, setQty] = useState('5');
  const [estimatedProcessingCost, setEstimatedProcessingCost] = useState('');
  const [costError, setCostError] = useState('');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [returnDate, setReturnDate] = useState(todayISO());

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  // Reset form cleanly whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSelectedProduct(products[0]?.name || '');
    setCustomProductMode(products.length === 0);
    setCustomProductName('');
    setSelectedFactory(factories[0]?.name || 'Walk-in Customer');
    setCustomFactoryMode(false);
    setCustomFactoryName('');
    setLinkedOrderId('');
    setQty('5');
    setEstimatedProcessingCost('');
    setCostError('');
    setReason('');
    setReasonError('');
    setReturnDate(todayISO());
  }, [isOpen, products, factories]);

  const customerOptions = useMemo(() => {
    const set = new Set<string>();
    factories.forEach(f => {
      if (f.name) set.add(f.name);
    });
    returns.forEach(r => {
      if (r.factory) set.add(r.factory);
    });
    set.add('Walk-in Customer');
    return Array.from(set);
  }, [factories, returns]);

  const recentOrders = useMemo(
    () =>
      [...transactions]
        .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
        .slice(0, 30),
    [transactions]
  );

  const productPriceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.name.trim().toLowerCase(), Number(p.price) || 0);
    }
    return map;
  }, [products]);

  const modalEstimatedPrice = useMemo(() => {
    const name = (customProductMode ? customProductName : selectedProduct).trim().toLowerCase();
    const unit = productPriceMap.get(name) || 0;
    const q = parseInt(qty, 10) || 0;
    return unit * q;
  }, [customProductMode, customProductName, selectedProduct, productPriceMap, qty]);

  const parsedProcessingCost = useMemo(() => {
    if (!estimatedProcessingCost.trim()) return 0;
    const val = Number(estimatedProcessingCost);
    return Number.isFinite(val) ? val : NaN;
  }, [estimatedProcessingCost]);

  const perUnitProcessingCost = useMemo(() => {
    const q = parseInt(qty, 10) || 0;
    if (!Number.isFinite(parsedProcessingCost) || parsedProcessingCost <= 0 || q <= 0) return 0;
    return parsedProcessingCost / q;
  }, [parsedProcessingCost, qty]);

  if (!isOpen) return null;

  const handleLinkedOrderChange = (orderId: string) => {
    setLinkedOrderId(orderId);
    if (!orderId) return;
    const order = transactions.find(tx => tx.id === orderId);
    if (!order) return;
    if (order.factory) {
      if (customerOptions.includes(order.factory)) {
        setCustomFactoryMode(false);
        setSelectedFactory(order.factory);
      } else {
        setCustomFactoryMode(true);
        setCustomFactoryName(order.factory);
      }
    }
    if (order.itemsSummary) {
      const matchedProd = products.find(p =>
        order.itemsSummary.toLowerCase().includes(p.name.toLowerCase())
      );
      if (matchedProd) {
        setCustomProductMode(false);
        setSelectedProduct(matchedProd.name);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = parseInt(qty, 10);
    if (!q || q <= 0) return;

    if (estimatedProcessingCost.trim() !== '') {
      const costVal = Number(estimatedProcessingCost);
      if (!Number.isFinite(costVal) || costVal < 0) {
        setCostError('Estimated processing cost cannot be negative.');
        return;
      }
    }

    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setReasonError('Return reason is required (e.g., Defective, Wrong Size, Customer Return).');
      return;
    }

    const finalProduct = (customProductMode ? customProductName : selectedProduct).trim() || 'Product';
    const finalFactory =
      (customFactoryMode ? customFactoryName : selectedFactory).trim() || 'Walk-in Customer';
    const cleanCost =
      estimatedProcessingCost.trim() !== '' && Number(estimatedProcessingCost) > 0
        ? Math.round(Number(estimatedProcessingCost) * 100) / 100
        : undefined;

    const logged = onLogReturn({
      date: returnDate,
      productName: finalProduct,
      qty: q,
      factory: finalFactory,
      reason: trimmedReason,
      estimatedProcessingCost: cleanCost,
      originalOrderId: linkedOrderId || undefined
    });

    if (logged === false) {
      setReasonError('Return reason is required.');
      return;
    }

    setCostError('');
    setReasonError('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono overflow-y-auto">
      <div className="w-full max-w-md max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
            {t('log_return')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3 text-xs">
          {/* Optional Link Recent Order */}
          {recentOrders.length > 0 && (
            <div>
              <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                Link Sales Order (Optional — auto-fills party)
              </label>
              <select
                value={linkedOrderId}
                onChange={e => handleLinkedOrderChange(e.target.value)}
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)]"
              >
                <option value="">No linked order (direct return)</option>
                {recentOrders.map(tx => (
                  <option key={tx.id} value={tx.id}>
                    #{tx.id} · {tx.factory || 'Walk-in'} ({tx.date}) — {tx.itemsSummary}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Product Selection */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[10px] text-[var(--text-dim)] uppercase">Product</label>
              {products.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCustomProductMode(!customProductMode)}
                  className="text-[10px] text-amber-700 dark:text-[var(--yellow)] hover:underline cursor-pointer font-bold"
                >
                  {customProductMode ? 'Pick from Catalog' : '+ Custom Product Name'}
                </button>
              )}
            </div>
            {customProductMode || products.length === 0 ? (
              <input
                type="text"
                required
                value={customProductName}
                onChange={e => setCustomProductName(e.target.value)}
                placeholder="Enter product name..."
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
              />
            ) : (
              <select
                value={selectedProduct}
                onChange={e => setSelectedProduct(e.target.value)}
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)]"
              >
                {products.map(p => (
                  <option key={p.id} value={p.name}>
                    {p.name} ({fmt(p.price)}/pc)
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Customer / Workshop Selection */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[10px] text-[var(--text-dim)] uppercase">
                Customer / Workshop
              </label>
              <button
                type="button"
                onClick={() => setCustomFactoryMode(!customFactoryMode)}
                className="text-[10px] text-amber-700 dark:text-[var(--yellow)] hover:underline cursor-pointer font-bold"
              >
                {customFactoryMode ? 'Pick from List' : '+ Enter Other Name'}
              </button>
            </div>
            {customFactoryMode ? (
              <input
                type="text"
                required
                value={customFactoryName}
                onChange={e => setCustomFactoryName(e.target.value)}
                placeholder="Enter customer or workshop name..."
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
              />
            ) : (
              <select
                value={selectedFactory}
                onChange={e => setSelectedFactory(e.target.value)}
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)]"
              >
                {customerOptions.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Quantity & Date */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                Quantity (pcs)
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setQty(String(Math.max(1, (parseInt(qty, 10) || 1) - 1)))}
                  className="px-2.5 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] font-bold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer"
                >
                  −
                </button>
                <input
                  type="number"
                  min="1"
                  required
                  value={qty}
                  onChange={e => setQty(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-2 text-xs text-center font-bold text-[var(--text)] tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => setQty(String((parseInt(qty, 10) || 0) + 1))}
                  className="px-2.5 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] font-bold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                Return Date
              </label>
              <input
                type="date"
                value={returnDate}
                onChange={e => setReturnDate(e.target.value)}
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)]"
              />
            </div>
          </div>

          {/* Quick Qty Presets + Value Estimate */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {QUICK_QTY_PRESETS.map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setQty(String(preset))}
                  className={`px-2 py-1 rounded border text-[11px] font-semibold tabular-nums cursor-pointer transition ${
                    Number(qty) === preset
                      ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                      : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            {modalEstimatedPrice > 0 && (
              <span className="text-[11px] text-amber-700 dark:text-amber-400 font-bold tabular-nums">
                Value: ~{fmt(modalEstimatedPrice)}
              </span>
            )}
          </div>

          {/* Estimated Processing Cost */}
          <div className="p-3 rounded-lg bg-[var(--panel-raised)]/60 border border-[var(--steel-line)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="estimated-processing-cost-input"
                className="block text-[10px] text-[var(--text-dim)] uppercase font-bold"
              >
                Estimated Processing Cost (Rs)
              </label>
              <span className="text-[10px] text-[var(--text-dim)]">
                Optional · Hidden Cost
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="estimated-processing-cost-input"
                type="number"
                min="0"
                step="any"
                value={estimatedProcessingCost}
                onChange={e => {
                  setEstimatedProcessingCost(e.target.value);
                  if (costError) setCostError('');
                }}
                placeholder="e.g. 500 (inspection, freight, handling)"
                aria-invalid={Boolean(costError)}
                className={`w-full bg-[var(--panel)] border rounded-lg px-3 py-2 text-xs text-[var(--text)] tabular-nums focus:outline-none ${
                  costError
                    ? 'border-red-500 focus:border-red-500'
                    : 'border-[var(--steel-line)] focus:border-[var(--yellow)]'
                }`}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
              <div className="flex flex-wrap items-center gap-1">
                {PROCESSING_COST_PRESETS.map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setEstimatedProcessingCost(preset === 0 ? '' : String(preset));
                      if (costError) setCostError('');
                    }}
                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold tabular-nums cursor-pointer transition ${
                      (preset === 0 && estimatedProcessingCost === '') ||
                      (preset > 0 && Number(estimatedProcessingCost) === preset)
                        ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                        : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {preset === 0 ? 'None' : fmt(preset)}
                  </button>
                ))}
              </div>
              {perUnitProcessingCost > 0 && (
                <span className="text-[10px] text-amber-700 dark:text-amber-400 font-bold tabular-nums">
                  ~{fmt(perUnitProcessingCost)}/pc overhead
                </span>
              )}
            </div>
            {costError ? (
              <div className="text-[11px] text-red-700 dark:text-red-400 font-sans">
                {costError}
              </div>
            ) : (
              <div className="text-[10px] text-[var(--text-dim)] font-sans">
                Tracks hidden inspection, transport, repacking, or initial rework overhead.
              </div>
            )}
          </div>

          {/* Mandatory Return Reason & Quick Chips */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="return-reason-input"
                className="block text-[10px] text-[var(--text-dim)] uppercase font-bold"
              >
                Return Reason <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <span className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                Required
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {RETURN_REASON_CHIPS.map(chip => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setReason(chip);
                    if (reasonError) setReasonError('');
                  }}
                  className={`px-2 py-1 rounded border text-[10px] font-medium font-sans cursor-pointer transition ${
                    reason === chip
                      ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                      : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
            <input
              id="return-reason-input"
              type="text"
              required
              value={reason}
              onChange={e => {
                setReason(e.target.value);
                if (reasonError) setReasonError('');
              }}
              placeholder="e.g. Defective, Wrong Size, Customer Return"
              aria-invalid={Boolean(reasonError)}
              className={`w-full bg-[var(--panel-raised)] border rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none ${
                reasonError
                  ? 'border-red-500 focus:border-red-500'
                  : 'border-[var(--steel-line)] focus:border-[var(--yellow)]'
              }`}
            />
            {reasonError && (
              <div className="text-[11px] text-red-700 dark:text-red-400 font-sans">
                {reasonError}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase text-xs shadow hover:bg-amber-400 cursor-pointer whitespace-nowrap"
            >
              Log Return
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
