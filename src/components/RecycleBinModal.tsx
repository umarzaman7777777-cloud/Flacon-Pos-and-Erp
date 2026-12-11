import React, { useState, useMemo, useEffect } from 'react';
import { RecycleBinItem, RecycleBinItemType, AppLanguage } from '../types';
import { fmt, downloadJSON, todayISO } from '../utils/helpers';
import {
  formatRecycleBinAge,
  getRecycleBinAgeDays
} from '../utils/recycleBin';
import {
  Trash2,
  RotateCcw,
  AlertTriangle,
  Search,
  X,
  ShieldAlert,
  FileText,
  Users,
  Factory as FactoryIcon,
  Package,
  DollarSign,
  HardHat,
  BookOpen,
  CheckCircle2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Download,
  Clock,
  CheckSquare,
  Square,
  ArrowUpDown,
  BarChart3,
  Landmark
} from 'lucide-react';

type FilterCategory =
  | 'all'
  | 'only_transaction'
  | 'only_product'
  | 'only_painter'
  | 'only_raw_material'
  | 'transaction'
  | 'customer_ledger'
  | 'paint_scrap'
  | 'worker'
  | 'raw'
  | 'expense'
  | 'auto_archived';

type SortOrder = 'newest' | 'oldest' | 'amount_desc' | 'type';

type ConfirmPurgeAction =
  | { mode: 'single'; item: RecycleBinItem }
  | { mode: 'selected'; ids: string[] }
  | { mode: 'older_30d'; ids: string[] }
  | { mode: 'all' };

interface RecycleBinModalProps {
  isOpen?: boolean;
  recycleBin?: RecycleBinItem[];
  items?: RecycleBinItem[];
  language: AppLanguage;
  onClose: () => void;
  onRestoreItem: (item: RecycleBinItem) => void;
  onRestoreSelected?: (itemIds: string[]) => void;
  onRestoreAll: () => void;
  onPurgeItem: (itemId: string) => void;
  onPurgeSelected?: (itemIds: string[]) => void;
  onEmptyBin: () => void;
}

const TYPE_CONFIG: Record<
  RecycleBinItemType,
  { labelEn: string; labelUr: string; icon: React.ComponentType<{ size?: number; className?: string }>; color: string; bg: string }
> = {
  transaction: { labelEn: 'Sales Invoice', labelUr: 'سیلز انوائس', icon: FileText, color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/30' },
  customer: { labelEn: 'Customer Account', labelUr: 'کسٹمر کھاتہ', icon: Users, color: 'text-sky-400', bg: 'bg-sky-500/10 border-sky-500/30' },
  payment: { labelEn: 'Payment Entry', labelUr: 'ادائیگی اندراج', icon: DollarSign, color: 'text-teal-400', bg: 'bg-teal-500/10 border-teal-500/30' },
  product: { labelEn: 'Catalog Product', labelUr: 'پراڈکٹ کیٹلاگ', icon: Package, color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/30' },
  factory: { labelEn: 'Factory Account', labelUr: 'فیکٹری کھاتہ', icon: FactoryIcon, color: 'text-indigo-400', bg: 'bg-indigo-500/10 border-indigo-500/30' },
  factory_ledger_entry: { labelEn: 'Factory Entry', labelUr: 'فیکٹری اندراج', icon: FactoryIcon, color: 'text-indigo-400', bg: 'bg-indigo-500/10 border-indigo-500/30' },
  custom_ledger: { labelEn: 'Custom Ledger', labelUr: 'کسٹم لیجر', icon: BookOpen, color: 'text-purple-400', bg: 'bg-purple-500/10 border-purple-500/30' },
  custom_ledger_entry: { labelEn: 'Custom Entry', labelUr: 'کسٹم اندراج', icon: BookOpen, color: 'text-purple-400', bg: 'bg-purple-500/10 border-purple-500/30' },
  painter: { labelEn: 'Paint Workshop', labelUr: 'پینٹ کھاتہ', icon: Sparkles, color: 'text-pink-400', bg: 'bg-pink-500/10 border-pink-500/30' },
  paint_entry: { labelEn: 'Paint Entry', labelUr: 'پینٹ اندراج', icon: Sparkles, color: 'text-pink-400', bg: 'bg-pink-500/10 border-pink-500/30' },
  supplier: { labelEn: 'Raw Supplier', labelUr: 'خام مال سپلائر', icon: Package, color: 'text-orange-400', bg: 'bg-orange-500/10 border-orange-500/30' },
  raw_entry: { labelEn: 'Raw Material Entry', labelUr: 'خام مال اندراج', icon: Package, color: 'text-orange-400', bg: 'bg-orange-500/10 border-orange-500/30' },
  worker: { labelEn: 'Labour Worker', labelUr: 'مزدور کھاتہ', icon: HardHat, color: 'text-yellow-400', bg: 'bg-yellow-500/10 border-yellow-500/30' },
  labour_entry: { labelEn: 'Labour Entry', labelUr: 'مزدور اندراج', icon: HardHat, color: 'text-yellow-400', bg: 'bg-yellow-500/10 border-yellow-500/30' },
  scrap_buyer: { labelEn: 'Scrap Buyer', labelUr: 'سکریپ خریدار', icon: Trash2, color: 'text-rose-400', bg: 'bg-rose-500/10 border-rose-500/30' },
  scrap_entry: { labelEn: 'Scrap Entry', labelUr: 'سکریپ اندراج', icon: Trash2, color: 'text-rose-400', bg: 'bg-rose-500/10 border-rose-500/30' },
  expense: { labelEn: 'Workshop Expense', labelUr: 'ورکشاپ خرچ', icon: DollarSign, color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/30' },
  withdrawal: { labelEn: 'Cash Withdrawal', labelUr: 'رقم نکلوائی', icon: DollarSign, color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/30' },
  inquiry: { labelEn: 'Customer Inquiry', labelUr: 'کسٹمر استفسار', icon: FileText, color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/30' },
  raw_stock: { labelEn: 'Inventory Item', labelUr: 'سٹاک آئٹم', icon: Package, color: 'text-cyan-400', bg: 'bg-cyan-500/10 border-cyan-500/30' },
  product_return: { labelEn: 'Product Return', labelUr: 'پروڈکٹ واپسی', icon: Package, color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/30' },
  investor: { labelEn: 'Investor Profile', labelUr: 'سرمایہ کار پروفائل', icon: Landmark, color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/30' },
  investment_record: { labelEn: 'Investment / Payback', labelUr: 'سرمایہ کاری و واپسی', icon: Landmark, color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/30' }
};

function isAutoArchivedItem(item: RecycleBinItem): boolean {
  return Boolean(
    (item.deletedBy && item.deletedBy.includes('Batch Expiration')) ||
      (item.subtitle && item.subtitle.includes('Expired (>1yr'))
  );
}

function matchesCategory(item: RecycleBinItem, category: FilterCategory): boolean {
  switch (category) {
    case 'all':
      return true;
    case 'only_transaction':
      return item.itemType === 'transaction';
    case 'only_product':
      return item.itemType === 'product';
    case 'only_painter':
      return item.itemType === 'painter' || item.itemType === 'paint_entry';
    case 'only_raw_material':
      return item.itemType === 'supplier' || item.itemType === 'raw_entry' || item.itemType === 'raw_stock';
    case 'transaction':
      return item.itemType === 'transaction' || item.itemType === 'payment';
    case 'customer_ledger':
      return (
        item.itemType === 'customer' ||
        item.itemType === 'factory' ||
        item.itemType === 'factory_ledger_entry' ||
        item.itemType === 'custom_ledger' ||
        item.itemType === 'custom_ledger_entry'
      );
    case 'paint_scrap':
      return (
        item.itemType === 'painter' ||
        item.itemType === 'paint_entry' ||
        item.itemType === 'scrap_buyer' ||
        item.itemType === 'scrap_entry'
      );
    case 'worker':
      return item.itemType === 'worker' || item.itemType === 'labour_entry';
    case 'raw':
      return (
        item.itemType === 'supplier' ||
        item.itemType === 'raw_entry' ||
        item.itemType === 'raw_stock' ||
        item.itemType === 'product'
      );
    case 'expense':
      return (
        item.itemType === 'expense' ||
        item.itemType === 'withdrawal' ||
        item.itemType === 'inquiry' ||
        item.itemType === 'product_return' ||
        item.itemType === 'investor' ||
        item.itemType === 'investment_record'
      );
    case 'auto_archived':
      return isAutoArchivedItem(item);
  }
}

function resolveItemValuation(item: RecycleBinItem): number {
  if (typeof item.amount === 'number' && !isNaN(item.amount) && item.amount >= 0) {
    return item.amount;
  }
  const p = item.payload;
  if (!p || typeof p !== 'object') return 0;
  const candidate =
    p.transaction?.total ??
    p.total ??
    p.amount ??
    p.price ??
    Math.max(Number(p.debit || 0), Number(p.credit || 0));
  const num = Number(candidate);
  return !isNaN(num) && num > 0 ? num : 0;
}

interface AnalyticsCategoryRow {
  key: string;
  labelEn: string;
  labelUr: string;
  filterTab: FilterCategory;
  count: number;
  valuation: number;
  barClass: string;
}

const ANALYTICS_CATEGORY_DEFS: Array<{
  key: string;
  labelEn: string;
  labelUr: string;
  filterTab: FilterCategory;
  types: RecycleBinItemType[];
  barClass: string;
}> = [
  {
    key: 'transactions',
    labelEn: 'Transactions',
    labelUr: 'سیلز انوائسز',
    filterTab: 'only_transaction',
    types: ['transaction'],
    barClass: 'bg-emerald-400'
  },
  {
    key: 'payments',
    labelEn: 'Payments',
    labelUr: 'ادائیگیاں',
    filterTab: 'transaction',
    types: ['payment'],
    barClass: 'bg-teal-400'
  },
  {
    key: 'products',
    labelEn: 'Products',
    labelUr: 'پراڈکٹس',
    filterTab: 'only_product',
    types: ['product'],
    barClass: 'bg-amber-400'
  },
  {
    key: 'customers',
    labelEn: 'Customers & Factories',
    labelUr: 'کسٹمرز و فیکٹریز',
    filterTab: 'customer_ledger',
    types: ['customer', 'factory', 'factory_ledger_entry'],
    barClass: 'bg-sky-400'
  },
  {
    key: 'custom_ledgers',
    labelEn: 'Custom Ledgers',
    labelUr: 'کسٹم لیجرز',
    filterTab: 'customer_ledger',
    types: ['custom_ledger', 'custom_ledger_entry'],
    barClass: 'bg-purple-400'
  },
  {
    key: 'painters',
    labelEn: 'Painters',
    labelUr: 'پینٹرز',
    filterTab: 'only_painter',
    types: ['painter', 'paint_entry'],
    barClass: 'bg-pink-400'
  },
  {
    key: 'scrap',
    labelEn: 'Scrap Buyers',
    labelUr: 'سکریپ خریدار',
    filterTab: 'paint_scrap',
    types: ['scrap_buyer', 'scrap_entry'],
    barClass: 'bg-rose-400'
  },
  {
    key: 'labour',
    labelEn: 'Labour & Wages',
    labelUr: 'مزدور و اجرت',
    filterTab: 'worker',
    types: ['worker', 'labour_entry'],
    barClass: 'bg-yellow-400'
  },
  {
    key: 'raw_stock',
    labelEn: 'Raw Materials',
    labelUr: 'خام مال',
    filterTab: 'only_raw_material',
    types: ['supplier', 'raw_entry', 'raw_stock'],
    barClass: 'bg-orange-400'
  },
  {
    key: 'expenses',
    labelEn: 'Expenses & Withdrawals',
    labelUr: 'اخراجات و نکلوائی',
    filterTab: 'expense',
    types: ['expense', 'withdrawal'],
    barClass: 'bg-red-400'
  },
  {
    key: 'inquiries',
    labelEn: 'Inquiries',
    labelUr: 'استفسارات',
    filterTab: 'expense',
    types: ['inquiry'],
    barClass: 'bg-blue-400'
  }
];

export const RecycleBinModal: React.FC<RecycleBinModalProps> = ({
  isOpen = true,
  recycleBin,
  items,
  language,
  onClose,
  onRestoreItem,
  onRestoreSelected,
  onRestoreAll,
  onPurgeItem,
  onPurgeSelected,
  onEmptyBin
}) => {
  const activeItems = useMemo(() => recycleBin || items || [], [recycleBin, items]);
  const isUrdu = language === 'ur';

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<FilterCategory>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showAnalyticsBreakdown, setShowAnalyticsBreakdown] = useState(true);
  const [confirmAction, setConfirmAction] = useState<ConfirmPurgeAction | null>(null);
  const [notification, setNotification] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null);

  // Reset ephemeral modal UI state whenever closed so reopening always starts clean
  useEffect(() => {
    if (!isOpen) {
      setSearchTerm('');
      setSelectedFilter('all');
      setSelectedIds([]);
      setExpandedIds({});
      setShowAnalyticsBreakdown(true);
      setConfirmAction(null);
      setNotification(null);
    }
  }, [isOpen]);

  // Prune IDs no longer present in activeItems
  useEffect(() => {
    const validIds = new Set(activeItems.map(i => i.id));
    setSelectedIds(prev => {
      const next = prev.filter(id => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [activeItems]);

  // Escape key closes confirmation dialog first, then modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmAction) {
          setConfirmAction(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, confirmAction, onClose]);

  const categoryCounts = useMemo(() => {
    const counts: Record<FilterCategory, number> = {
      all: activeItems.length,
      only_transaction: 0,
      only_product: 0,
      only_painter: 0,
      only_raw_material: 0,
      transaction: 0,
      customer_ledger: 0,
      paint_scrap: 0,
      worker: 0,
      raw: 0,
      expense: 0,
      auto_archived: 0
    };
    for (const item of activeItems) {
      if (matchesCategory(item, 'only_transaction')) counts.only_transaction++;
      if (matchesCategory(item, 'only_product')) counts.only_product++;
      if (matchesCategory(item, 'only_painter')) counts.only_painter++;
      if (matchesCategory(item, 'only_raw_material')) counts.only_raw_material++;
      if (matchesCategory(item, 'transaction')) counts.transaction++;
      if (matchesCategory(item, 'customer_ledger')) counts.customer_ledger++;
      if (matchesCategory(item, 'paint_scrap')) counts.paint_scrap++;
      if (matchesCategory(item, 'worker')) counts.worker++;
      if (matchesCategory(item, 'raw')) counts.raw++;
      if (matchesCategory(item, 'expense')) counts.expense++;
      if (matchesCategory(item, 'auto_archived')) counts.auto_archived++;
    }
    return counts;
  }, [activeItems]);

  const olderThan30DaysIds = useMemo(
    () => activeItems.filter(item => getRecycleBinAgeDays(item.deletedAt) >= 30).map(item => item.id),
    [activeItems]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const matched = activeItems.filter(item => {
      if (!matchesCategory(item, selectedFilter)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.subtitle ? item.subtitle.toLowerCase().includes(q) : false) ||
        (item.parentEntityName ? item.parentEntityName.toLowerCase().includes(q) : false) ||
        item.originalId.toLowerCase().includes(q) ||
        item.itemType.toLowerCase().includes(q)
      );
    });

    return [...matched].sort((a, b) => {
      if (sortOrder === 'oldest') {
        return Date.parse(a.deletedAt || '') - Date.parse(b.deletedAt || '');
      }
      if (sortOrder === 'amount_desc') {
        return (b.amount || 0) - (a.amount || 0);
      }
      if (sortOrder === 'type') {
        return a.itemType.localeCompare(b.itemType) || Date.parse(b.deletedAt || '') - Date.parse(a.deletedAt || '');
      }
      // newest first
      return Date.parse(b.deletedAt || '') - Date.parse(a.deletedAt || '');
    });
  }, [activeItems, selectedFilter, searchTerm, sortOrder]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every(item => selectedIdSet.has(item.id));

  const recoverableFilteredTotal = useMemo(
    () => filteredItems.reduce((sum, item) => sum + resolveItemValuation(item), 0),
    [filteredItems]
  );

  const analytics = useMemo(() => {
    let totalValuation = 0;
    let autoArchivedCount = 0;
    let manualCount = 0;

    const bucketMap = new Map<string, AnalyticsCategoryRow>();
    for (const def of ANALYTICS_CATEGORY_DEFS) {
      bucketMap.set(def.key, {
        key: def.key,
        labelEn: def.labelEn,
        labelUr: def.labelUr,
        filterTab: def.filterTab,
        count: 0,
        valuation: 0,
        barClass: def.barClass
      });
    }

    for (const item of activeItems) {
      const val = resolveItemValuation(item);
      totalValuation += val;
      if (isAutoArchivedItem(item)) {
        autoArchivedCount++;
      } else {
        manualCount++;
      }

      const matchedDef = ANALYTICS_CATEGORY_DEFS.find(def => def.types.includes(item.itemType));
      if (matchedDef) {
        const bucket = bucketMap.get(matchedDef.key)!;
        bucket.count += 1;
        bucket.valuation += val;
      }
    }

    const categories = Array.from(bucketMap.values())
      .filter(cat => cat.count > 0)
      .sort((a, b) => b.count - a.count || b.valuation - a.valuation);

    const topCategory = categories[0] || null;

    return {
      totalItems: activeItems.length,
      totalValuation,
      autoArchivedCount,
      manualCount,
      categories,
      topCategory
    };
  }, [activeItems]);

  if (isOpen === false) return null;

  const showToast = (text: string, tone: 'success' | 'danger' = 'success') => {
    setNotification({ text, tone });
    setTimeout(() => {
      setNotification(prev => (prev && prev.text === text ? null : prev));
    }, 4000);
  };

  const toggleSelectItem = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredItems.map(i => i.id));
      setSelectedIds(prev => prev.filter(id => !filteredSet.has(id)));
    } else {
      const combined = new Set([...selectedIds, ...filteredItems.map(i => i.id)]);
      setSelectedIds(Array.from(combined));
    }
  };

  const toggleExpandItem = (id: string) => {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const handleRestore = (item: RecycleBinItem) => {
    onRestoreItem(item);
    setSelectedIds(prev => prev.filter(id => id !== item.id));
    showToast(
      `${isUrdu ? 'کامیابی سے بحال کر دیا گیا:' : 'Restored to active records:'} ${item.title}`,
      'success'
    );
  };

  const handleRestoreSelected = () => {
    if (selectedIds.length === 0) return;
    if (onRestoreSelected) {
      onRestoreSelected(selectedIds);
    } else {
      const idSet = new Set(selectedIds);
      activeItems.filter(i => idSet.has(i.id)).forEach(item => onRestoreItem(item));
    }
    const count = selectedIds.length;
    setSelectedIds([]);
    showToast(
      isUrdu ? `${count} منتخب ریکارڈز کامیابی سے بحال کر دیے گئے!` : `Restored ${count} selected record(s) to workspace.`,
      'success'
    );
  };

  const handleRestoreAllItems = () => {
    if (activeItems.length === 0) return;
    onRestoreAll();
    setSelectedIds([]);
    showToast(
      isUrdu ? 'تمام حذف شدہ آئٹمز بحال کر دیے گئے!' : 'All deleted items restored to active records.',
      'success'
    );
  };

  const handleExecuteConfirmPurge = () => {
    if (!confirmAction) return;
    if (confirmAction.mode === 'single') {
      onPurgeItem(confirmAction.item.id);
      setSelectedIds(prev => prev.filter(id => id !== confirmAction.item.id));
      showToast(
        isUrdu ? `مستقل طور پر حذف کر دیا گیا: ${confirmAction.item.title}` : `Permanently purged: ${confirmAction.item.title}`,
        'danger'
      );
    } else if (confirmAction.mode === 'selected') {
      const ids = confirmAction.ids;
      if (onPurgeSelected) {
        onPurgeSelected(ids);
      } else {
        ids.forEach(id => onPurgeItem(id));
      }
      setSelectedIds([]);
      showToast(
        isUrdu ? `${ids.length} منتخب ریکارڈز مستقل طور پر مٹا دیے گئے۔` : `Permanently purged ${ids.length} selected record(s).`,
        'danger'
      );
    } else if (confirmAction.mode === 'older_30d') {
      const ids = confirmAction.ids;
      if (onPurgeSelected) {
        onPurgeSelected(ids);
      } else {
        ids.forEach(id => onPurgeItem(id));
      }
      const purgedSet = new Set(ids);
      setSelectedIds(prev => prev.filter(id => !purgedSet.has(id)));
      showToast(
        isUrdu ? `30 دن سے پرانے ${ids.length} ریکارڈز مٹا دیے گئے۔` : `Cleaned ${ids.length} record(s) older than 30 days.`,
        'danger'
      );
    } else if (confirmAction.mode === 'all') {
      onEmptyBin();
      setSelectedIds([]);
      showToast(
        isUrdu ? 'کوڑا دان مکمل طور پر خالی کر دیا گیا۔' : 'Recycle Bin permanently emptied.',
        'danger'
      );
    }
    setConfirmAction(null);
  };

  const handleExportBinArchive = () => {
    const target = filteredItems.length > 0 ? filteredItems : activeItems;
    if (target.length === 0) return;
    downloadJSON(
      {
        exportedAt: new Date().toISOString(),
        filter: selectedFilter,
        recordCount: target.length,
        items: target
      },
      `falcon-recycle-bin-${todayISO()}.json`
    );
    showToast(
      isUrdu ? `ری سائیکل بن آرکائیو (${target.length} ریکارڈز) ڈاؤن لوڈ ہو گیا۔` : `Exported ${target.length} bin record(s) as JSON archive.`,
      'success'
    );
  };

  const filterTabs: { id: FilterCategory; labelEn: string; labelUr: string }[] = [
    { id: 'all', labelEn: 'All Deleted', labelUr: 'سب ریکارڈز' },
    { id: 'transaction', labelEn: 'Invoices & Payments', labelUr: 'انوائسز و ادائیگی' },
    { id: 'customer_ledger', labelEn: 'Customers & Ledgers', labelUr: 'کسٹمرز و لیجرز' },
    { id: 'paint_scrap', labelEn: 'Paint & Scrap', labelUr: 'پینٹ و سکریپ' },
    { id: 'worker', labelEn: 'Labour & Wages', labelUr: 'مزدور و اجرت' },
    { id: 'raw', labelEn: 'Stock & Raw', labelUr: 'سٹاک و خام مال' },
    { id: 'expense', labelEn: 'Expenses & Other', labelUr: 'اخراجات و دیگر' },
    { id: 'auto_archived', labelEn: 'Auto-Archived (>1yr)', labelUr: 'پرانے محفوظ (>1 سال)' }
  ];

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-4 overflow-y-auto animate-fade-in"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl w-full max-w-5xl max-w-full overflow-x-hidden break-words shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
        dir={isUrdu ? 'rtl' : 'ltr'}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[var(--steel-line)] flex items-center justify-between gap-3 bg-[var(--panel-raised)]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
              <Trash2 size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                  {isUrdu ? 'بحالی کوڑا دان (Recycle Bin)' : 'Recycle Bin & Recovery Vault'}
                </h2>
                <span className="text-xs font-mono tabular-nums text-[var(--text-dim)]">
                  · {activeItems.length} {isUrdu ? 'آئٹمز' : activeItems.length === 1 ? 'item' : 'items'}
                </span>
              </div>
              <p className="text-xs text-[var(--text-dim)] truncate">
                {isUrdu
                  ? 'غلطی سے ڈیلیٹ ہونے والے ریکارڈز اور 1 سال سے پرانی آرکائیو انوائسز یہاں محفوظ ہیں۔'
                  : 'Recover deleted records, inspect snapshots before purging, or restore archived history safely.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] border border-transparent hover:border-[var(--steel-line)] transition-colors shrink-0 cursor-pointer"
            title={isUrdu ? 'بند کریں' : 'Close (Esc)'}
          >
            <X size={20} />
          </button>
        </div>

        {/* Action & Notification Banner */}
        {notification && (
          <div
            className={`px-4 py-2.5 border-b text-xs sm:text-sm font-medium flex items-center justify-between gap-2 ${
              notification.tone === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 size={16} className="shrink-0" />
              <span className="truncate">{notification.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotification(null)}
              className="p-1 rounded hover:bg-black/20 shrink-0 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Toolbar: Search, Sort & Global Actions */}
        <div className="p-3 sm:p-4 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2.5 bg-[var(--panel)]">
          {/* Search Box */}
          <div className="relative flex-1 min-w-0 w-full sm:min-w-[260px]">
            <Search size={15} className="absolute left-3 rtl:left-auto rtl:right-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder={isUrdu ? 'انوائس #، نام، آئی ڈی یا کھاتہ تلاش کریں...' : 'Search by title, invoice #, party name, or ID...'}
              className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl py-2 pl-9 pr-8 rtl:pl-8 rtl:pr-9 text-xs sm:text-sm text-[var(--text)] placeholder-[var(--text-dim)] focus:outline-none focus:border-[var(--yellow)] transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 rtl:right-auto rtl:left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                title={isUrdu ? 'تلاش صاف کریں' : 'Clear search'}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Sort Dropdown */}
          <div className="flex items-center gap-1.5 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 shrink-0">
            <ArrowUpDown size={13} className="text-[var(--text-dim)] shrink-0" />
            <select
              value={sortOrder}
              onChange={e => setSortOrder(e.target.value as SortOrder)}
              aria-label="Sort deleted records"
              className="bg-transparent text-xs font-medium text-[var(--text)] focus:outline-none cursor-pointer"
            >
              <option value="newest" className="bg-[var(--panel)] text-[var(--text)]">
                {isUrdu ? 'تازہ ترین حذف شدہ' : 'Newest Deleted'}
              </option>
              <option value="oldest" className="bg-[var(--panel)] text-[var(--text)]">
                {isUrdu ? 'قدیم ترین حذف شدہ' : 'Oldest Deleted'}
              </option>
              <option value="amount_desc" className="bg-[var(--panel)] text-[var(--text)]">
                {isUrdu ? 'زیادہ رقم پہلے' : 'Highest Amount'}
              </option>
              <option value="type" className="bg-[var(--panel)] text-[var(--text)]">
                {isUrdu ? 'ریکارڈ کی قسم' : 'Record Type'}
              </option>
            </select>
          </div>

          {/* Action Buttons */}
          {activeItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportBinArchive}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-[var(--text)] border border-[var(--steel-line)] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title={isUrdu ? 'ری سائیکل بن بیک اپ ڈاؤن لوڈ کریں' : 'Export Recycle Bin records as JSON'}
              >
                <Download size={13} />
                <span>{isUrdu ? 'آرکائیو JSON' : 'Export JSON'}</span>
              </button>

              {olderThan30DaysIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmAction({ mode: 'older_30d', ids: olderThan30DaysIds })}
                  className="px-3 py-2 rounded-xl text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  title={isUrdu ? '30 دن سے پرانے آئٹمز صاف کریں' : 'Purge items sitting in Recycle Bin for 30+ days'}
                >
                  <Clock size={13} />
                  <span className="tabular-nums">
                    {isUrdu ? `پرانے (>30d) صاف کریں (${olderThan30DaysIds.length})` : `Purge >30d (${olderThan30DaysIds.length})`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handleRestoreAllItems}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title={isUrdu ? 'تمام آئٹمز بحال کریں' : 'Restore all items safely (accounts before entries)'}
              >
                <RotateCcw size={13} />
                <span>{isUrdu ? 'تمام بحال کریں' : 'Restore All'}</span>
              </button>

              <button
                type="button"
                onClick={() => setConfirmAction({ mode: 'all' })}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title={isUrdu ? 'کوڑا دان خالی کریں' : 'Permanently purge all items'}
              >
                <Trash2 size={13} />
                <span>{isUrdu ? 'خالی کریں' : 'Empty Bin'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Recycle Bin Analytics Section */}
        <section
          aria-label={isUrdu ? 'ری سائیکل بن تجزیات' : 'Recycle Bin Analytics'}
          className="px-4 py-3 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/45"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 size={15} className="text-[var(--yellow)] shrink-0" />
              <h3 className="text-xs font-bold text-[var(--text)]">
                {isUrdu ? 'ری سائیکل بن تجزیات' : 'Recycle Bin Analytics'}
              </h3>
              <span className="text-[11px] text-[var(--text-dim)] font-mono tabular-nums">
                · {analytics.manualCount} {isUrdu ? 'دستی' : 'manual'} · {analytics.autoArchivedCount}{' '}
                {isUrdu ? 'خودکار آرکائیو' : 'auto-archived'}
              </span>
            </div>

            {activeItems.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAnalyticsBreakdown(prev => !prev)}
                className="text-[11px] font-medium text-[var(--text-dim)] hover:text-[var(--text)] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>
                  {showAnalyticsBreakdown
                    ? isUrdu
                      ? 'تفصیل چھپائیں'
                      : 'Hide Breakdown'
                    : isUrdu
                    ? 'زمرہ وار تفصیل دکھائیں'
                    : 'Show Breakdown'}
                </span>
                {showAnalyticsBreakdown ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            )}
          </div>

          {/* Primary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-2.5">
            <div className="px-3 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)]">
              <div className="text-[11px] text-[var(--text-dim)]">
                {isUrdu ? 'کل حذف شدہ آئٹمز' : 'Total Deleted Items'}
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-[var(--text)] mt-0.5">
                {analytics.totalItems}
              </div>
            </div>

            <div className="px-3 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)]">
              <div className="text-[11px] text-[var(--text-dim)]">
                {isUrdu ? 'ممکنہ مجموعی مالیت' : 'Total Potential Valuation'}
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-[var(--yellow)] mt-0.5">
                PKR {fmt(analytics.totalValuation)}
              </div>
            </div>

            <div className="px-3 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)]">
              <div className="text-[11px] text-[var(--text-dim)]">
                {isUrdu ? 'سب سے بڑا زمرہ' : 'Category Breakdown'}
              </div>
              <div className="text-xs sm:text-sm font-semibold text-[var(--text)] mt-1 truncate">
                {analytics.topCategory
                  ? `${isUrdu ? analytics.topCategory.labelUr : analytics.topCategory.labelEn} · ${analytics.topCategory.count} (${analytics.categories.length} ${isUrdu ? 'اقسام' : 'active'})`
                  : isUrdu
                  ? 'کوئی حذف شدہ زمرہ نہیں'
                  : 'No deleted categories'}
              </div>
            </div>
          </div>

          {/* Quick Category Isolation Filters inside Analytics */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-dim)] mr-1">
              {isUrdu ? 'فوری فلٹر:' : 'Quick Filter:'}
            </span>
            {(
              [
                { id: 'all', labelEn: 'All', labelUr: 'سب', count: categoryCounts.all },
                { id: 'only_transaction', labelEn: 'Transaction', labelUr: 'ٹرانزیکشن', count: categoryCounts.only_transaction },
                { id: 'only_product', labelEn: 'Product', labelUr: 'پراڈکٹ', count: categoryCounts.only_product },
                { id: 'only_painter', labelEn: 'Painter', labelUr: 'پینٹر', count: categoryCounts.only_painter },
                { id: 'only_raw_material', labelEn: 'Raw Material', labelUr: 'خام مال', count: categoryCounts.only_raw_material }
              ] as const
            ).map(btn => {
              const isSelected = selectedFilter === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() =>
                    setSelectedFilter(prev => (prev === btn.id && btn.id !== 'all' ? 'all' : btn.id))
                  }
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                      : 'bg-[var(--panel)] text-[var(--text-dim)] border-[var(--steel-line)] hover:text-[var(--text)] hover:border-[var(--yellow)]/60'
                  }`}
                >
                  {isUrdu ? btn.labelUr : btn.labelEn} ({btn.count})
                </button>
              );
            })}
          </div>

          {/* Category Breakdown Grid */}
          {showAnalyticsBreakdown && analytics.categories.length > 0 && (
            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-36 overflow-y-auto">
              {analytics.categories.map(cat => {
                const sharePct =
                  analytics.totalItems > 0
                    ? Math.round((cat.count / analytics.totalItems) * 100)
                    : 0;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedFilter(cat.filterTab)}
                    title={
                      isUrdu
                        ? `${cat.labelUr} فلٹر دیکھنے کے لیے کلک کریں`
                        : `Filter list by ${cat.labelEn}`
                    }
                    className="text-left rtl:text-right px-3 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] hover:border-[var(--yellow)]/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--text)] truncate">
                        {isUrdu ? cat.labelUr : cat.labelEn}
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-dim)] shrink-0">
                        {cat.count} · {sharePct}%
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <span className="text-[var(--text-dim)]">
                        {isUrdu ? 'مالیت' : 'Valuation'}
                      </span>
                      <span className="text-[var(--yellow)] font-semibold">
                        PKR {fmt(cat.valuation)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 w-full rounded-full bg-[var(--panel-raised)] overflow-hidden">
                      <div
                        className={`h-full ${cat.barClass}`}
                        style={{ width: `${Math.max(sharePct, 4)}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Category Filter Tabs (with live counts) */}
        <div className="px-4 py-2 border-b border-[var(--steel-line)] flex items-center gap-1.5 overflow-x-auto text-xs bg-[var(--panel-raised)]/60 no-scrollbar">
          {filterTabs.map(tab => {
            const count = categoryCounts[tab.id];
            const isActive = selectedFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums cursor-pointer ${
                  isActive
                    ? 'bg-[var(--yellow)] text-black font-bold shadow-xs'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)]'
                }`}
              >
                {isUrdu ? tab.labelUr : tab.labelEn} ({count})
              </button>
            );
          })}
        </div>

        {/* Batch Multi-Select Bar */}
        {filteredItems.length > 0 && (
          <div className="px-4 py-2 border-b border-[var(--steel-line)] bg-[var(--panel)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="flex items-center gap-2 text-[var(--text-dim)] hover:text-[var(--text)] font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              {allFilteredSelected ? (
                <CheckSquare size={15} className="text-[var(--yellow)]" />
              ) : (
                <Square size={15} className="text-[var(--text-dim)]" />
              )}
              <span>
                {allFilteredSelected
                  ? isUrdu
                    ? `سب منتخب شدہ ہٹائیں (${filteredItems.length})`
                    : `Deselect all shown (${filteredItems.length})`
                  : isUrdu
                  ? `دکھائے گئے سب منتخب کریں (${filteredItems.length})`
                  : `Select all shown (${filteredItems.length})`}
              </span>
            </button>

            {selectedIds.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono tabular-nums text-[var(--yellow)] font-semibold">
                  {selectedIds.length} {isUrdu ? 'منتخب' : 'selected'}
                </span>
                <button
                  type="button"
                  onClick={handleRestoreSelected}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw size={12} />
                  <span>{isUrdu ? `منتخب بحال کریں (${selectedIds.length})` : `Restore Selected (${selectedIds.length})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction({ mode: 'selected', ids: selectedIds })}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>{isUrdu ? `منتخب مستقل مٹائیں (${selectedIds.length})` : `Purge Selected (${selectedIds.length})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-2 py-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  {isUrdu ? 'صاف کریں' : 'Clear'}
                </button>
              </div>
            ) : (
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-dim)]">
                {isUrdu ? 'دکھائے گئے ریکارڈز کی کل مالیت:' : 'Recoverable value shown:'} PKR {fmt(recoverableFilteredTotal)}
              </span>
            )}
          </div>
        )}

        {/* Empty State */}
        {filteredItems.length === 0 && (
          <div className="p-12 text-center flex flex-col items-center justify-center flex-1">
            <div className="w-16 h-16 rounded-2xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center text-[var(--text-dim)] mb-4">
              <Trash2 size={28} className="opacity-45" />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-[var(--text)] mb-1">
              {activeItems.length === 0
                ? isUrdu
                  ? 'کوڑا دان خالی ہے'
                  : 'Recycle Bin is Empty'
                : isUrdu
                ? 'کوئی ریکارڈ نہیں ملا'
                : 'No matching deleted items found'}
            </h3>
            <p className="text-xs text-[var(--text-dim)] max-w-md mb-4">
              {activeItems.length === 0
                ? isUrdu
                  ? 'جب بھی آپ کوئی انوائس، کھاتہ، خرچ یا مزدور ڈیلیٹ کریں گے تو وہ حادثاتی ڈیلیٹ سے بچنے کے لیے یہاں محفوظ ہو جائے گا۔'
                  : 'Whenever you delete an invoice, ledger entry, worker, or expense, it is safely placed here so you never lose workshop records.'
                : isUrdu
                ? 'تلاش کا لفظ تبدیل کریں یا فلٹر کلیئر کریں۔'
                : 'Try adjusting your search query or reset the category filter to view other deleted records.'}
            </p>
            {activeItems.length > 0 && (searchTerm || selectedFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setSelectedFilter('all');
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-[var(--text)] border border-[var(--steel-line)] cursor-pointer"
              >
                {isUrdu ? 'تمام فلٹرز ہٹائیں' : 'Reset Filters'}
              </button>
            )}
          </div>
        )}

        {/* Items List */}
        {filteredItems.length > 0 && (
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
            {filteredItems.map(item => {
              const cfg = TYPE_CONFIG[item.itemType] || TYPE_CONFIG.transaction;
              const Icon = cfg.icon;
              const isSelected = selectedIdSet.has(item.id);
              const isExpanded = Boolean(expandedIds[item.id]);
              const relativeAge = formatRecycleBinAge(item.deletedAt, isUrdu);
              const formattedDate = new Date(item.deletedAt).toLocaleDateString(isUrdu ? 'ur-PK' : 'en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
              });

              return (
                <div
                  key={item.id}
                  className={`border rounded-xl transition-colors ${
                    isSelected
                      ? 'bg-[var(--panel-raised)] border-[var(--yellow)]/60'
                      : 'bg-[var(--panel-raised)]/80 hover:bg-[var(--panel-raised)] border-[var(--steel-line)]'
                  }`}
                >
                  <div className="p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {/* Multi-Select Checkbox */}
                      <button
                        type="button"
                        onClick={() => toggleSelectItem(item.id)}
                        aria-label={`Select ${item.title}`}
                        className="mt-1 sm:mt-0.5 text-[var(--text-dim)] hover:text-[var(--text)] shrink-0 cursor-pointer"
                      >
                        {isSelected ? (
                          <CheckSquare size={17} className="text-[var(--yellow)]" />
                        ) : (
                          <Square size={17} />
                        )}
                      </button>

                      {/* Type Icon */}
                      <div className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${cfg.bg} ${cfg.color}`}>
                        <Icon size={17} />
                      </div>

                      {/* Primary Record Summary & Clean Unboxed Metadata */}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <h4 className="text-xs sm:text-sm font-bold text-[var(--text)] break-words">
                            {item.title}
                          </h4>
                          {item.amount !== undefined && item.amount !== null && (
                            <span className="text-xs font-mono tabular-nums font-bold text-[var(--yellow)]">
                              PKR {fmt(item.amount)}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] text-[var(--text-dim)]">
                          <span className={`font-semibold ${cfg.color}`}>
                            {isUrdu ? cfg.labelUr : cfg.labelEn}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{relativeAge}</span>
                          {item.parentEntityName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {isUrdu ? 'کھاتہ:' : 'Party:'}{' '}
                                <strong className="text-[var(--text)]">{item.parentEntityName}</strong>
                              </span>
                            </>
                          )}
                          {item.subtitle && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{item.subtitle}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formattedDate}</span>
                          {item.deletedBy && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{item.deletedBy}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Row Actions */}
                    <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleExpandItem(item.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] border border-[var(--steel-line)] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        title={isUrdu ? 'تفصیلات دیکھیں' : 'Inspect deleted record details'}
                      >
                        {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        <span>{isUrdu ? 'تفصیل' : 'Inspect'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRestore(item)}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        title={isUrdu ? 'ریکارڈ واپس بحال کریں' : 'Restore this item back to active records'}
                      >
                        <RotateCcw size={13} />
                        <span>{isUrdu ? 'بحال کریں' : 'Restore'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmAction({ mode: 'single', item })}
                        className="p-1.5 rounded-lg text-xs text-rose-400 hover:text-rose-200 hover:bg-rose-500/20 border border-transparent hover:border-rose-500/35 transition-colors shrink-0 cursor-pointer"
                        title={isUrdu ? 'مستقل ڈیلیٹ کریں' : 'Permanently delete this entry'}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {/* Expandable Record Payload Inspector */}
                  {isExpanded && (
                    <div className="px-4 pb-3.5 pt-2.5 border-t border-[var(--steel-line)] bg-[var(--panel)]/70 text-xs space-y-2 rounded-b-xl">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                        <div>
                          <span className="text-[var(--text-dim)]">{isUrdu ? 'اصل آئی ڈی:' : 'Original ID:'} </span>
                          <span className="font-mono text-[var(--text)] break-all">{item.originalId}</span>
                        </div>
                        <div>
                          <span className="text-[var(--text-dim)]">{isUrdu ? 'ریکارڈ قسم:' : 'Type Key:'} </span>
                          <span className="font-mono text-[var(--text)]">{item.itemType}</span>
                        </div>
                        <div>
                          <span className="text-[var(--text-dim)]">{isUrdu ? 'ماخذ:' : 'Source:'} </span>
                          <span className="text-[var(--text)]">
                            {isAutoArchivedItem(item)
                              ? isUrdu
                                ? 'خودکار 1 سالہ آرکائیو'
                                : 'Automatic >1yr Cleanup'
                              : isUrdu
                              ? 'دستی حذف'
                              : 'Manual Deletion'}
                          </span>
                        </div>
                      </div>
                      <pre className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-[11px] font-mono text-[var(--text-dim)] overflow-x-auto max-h-48">
                        {JSON.stringify(item.payload, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Footer Info */}
        <div className="p-3 sm:p-4 border-t border-[var(--steel-line)] bg-[var(--panel-raised)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-dim)]">
          <div className="flex items-center gap-1.5">
            <ShieldAlert size={14} className="text-[var(--yellow)] shrink-0" />
            <span>
              {isUrdu
                ? 'محفوظ ریکوری: بحال کردہ ریکارڈز خودکار کلاؤڈ اور مقامی ڈیٹا بیس میں سنک ہو جاتے ہیں۔'
                : 'Vault Sync Active: Restores and purges sync automatically to cloud and local storage.'}
            </span>
          </div>
          <span className="text-[11px] font-mono tabular-nums">
            {filteredItems.length} / {activeItems.length} {isUrdu ? 'ریکارڈز دکھائے جا رہے ہیں' : 'records shown'}
          </span>
        </div>
      </div>

      {/* Confirmation Dialog for Single, Selected, >30d, or Full Purge */}
      {confirmAction && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div
            className="bg-[var(--panel)] border border-rose-500/40 rounded-2xl p-5 max-w-md w-full shadow-2xl space-y-4"
            dir={isUrdu ? 'rtl' : 'ltr'}
          >
            <div className="flex items-center gap-3 text-rose-400">
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 shrink-0">
                <AlertTriangle size={22} />
              </div>
              <h3 className="text-base font-bold text-[var(--text)]">
                {confirmAction.mode === 'single'
                  ? isUrdu
                    ? 'ریکارڈ مستقل مٹائیں؟'
                    : 'Permanently Delete Record?'
                  : confirmAction.mode === 'selected'
                  ? isUrdu
                    ? `${confirmAction.ids.length} منتخب ریکارڈز مٹائیں؟`
                    : `Purge ${confirmAction.ids.length} Selected Records?`
                  : confirmAction.mode === 'older_30d'
                  ? isUrdu
                    ? `30 دن سے پرانے ${confirmAction.ids.length} ریکارڈز مٹائیں؟`
                    : `Clean ${confirmAction.ids.length} Records Older Than 30 Days?`
                  : isUrdu
                  ? 'کوڑا دان مکمل خالی کریں؟'
                  : 'Permanently Empty Recycle Bin?'}
              </h3>
            </div>

            <p className="text-xs sm:text-sm text-[var(--text-dim)] leading-relaxed">
              {confirmAction.mode === 'single'
                ? isUrdu
                  ? `کیا آپ واقعی "${confirmAction.item.title}" کو مستقل طور پر مٹانا چاہتے ہیں؟ اس کے بعد یہ بحال نہیں ہو سکے گا۔`
                  : `Are you sure you want to permanently purge "${confirmAction.item.title}"? This action cannot be undone.`
                : confirmAction.mode === 'selected'
                ? isUrdu
                  ? `منتخب کردہ ${confirmAction.ids.length} ریکارڈز مستقل طور پر حذف ہو جائیں گے اور دوبارہ بحال نہیں ہو سکیں گے۔`
                  : `These ${confirmAction.ids.length} selected records will be permanently erased and cannot be recovered.`
                : confirmAction.mode === 'older_30d'
                ? isUrdu
                  ? `30 دن سے پرانے ${confirmAction.ids.length} حذف شدہ ریکارڈز مستقل طور پر مٹ جائیں گے۔`
                  : `${confirmAction.ids.length} record(s) sitting in the Recycle Bin for 30+ days will be permanently deleted.`
                : isUrdu
                ? `کیا آپ واقعی تمام ${activeItems.length} آئٹمز کو مستقل طور پر مٹانا چاہتے ہیں؟ اس کے بعد یہ ریکارڈز دوبارہ بحال نہیں ہو سکیں گے۔`
                : `Are you sure you want to permanently purge all ${activeItems.length} deleted records? Once purged, they cannot be restored.`}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)] border border-[var(--steel-line)] transition-colors cursor-pointer"
              >
                {isUrdu ? 'منسوخ کریں' : 'Cancel'}
              </button>

              <button
                type="button"
                onClick={handleExecuteConfirmPurge}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/25 transition-colors flex items-center gap-2 cursor-pointer"
              >
                <Trash2 size={15} />
                <span>{isUrdu ? 'ہاں، مستقل مٹائیں' : 'Yes, Purge Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
