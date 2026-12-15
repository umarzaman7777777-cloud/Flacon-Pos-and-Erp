import React, { useState, useMemo, useEffect } from 'react';
import {
  Receipt,
  Plus,
  Trash2,
  Image as ImageIcon,
  Sliders,
  Edit2,
  Search,
  Copy,
  X,
  AlertTriangle,
  Calendar,
  TrendingUp,
  Layers,
  CheckSquare,
  Square,
  RotateCcw,
  Calculator
} from 'lucide-react';
import { Expense, AppLanguage, LedgerColumnConfig, ExportDocumentConfig } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, todayISO, downloadCSV, exportTablePDF } from '../utils/helpers';
import { exportTableJPG } from '../utils/exportManager';
import {
  buildLedgerExportTableData,
  getStoredLedgerColumnConfig,
  saveStoredLedgerColumnConfig
} from '../utils/ledgerExportHelper';
import { EditLedgerEntryModal } from './EditLedgerEntryModal';
import { LedgerStudioModal, DEFAULT_LEDGER_COLUMNS } from './LedgerStudioModal';

interface ExpensesViewProps {
  expenses: Expense[];
  categories: string[];
  language: AppLanguage;
  companyName: string;
  onAddExpense: (expense: Omit<Expense, 'id'>) => void;
  onDeleteExpense: (id: string) => void;
  onBulkDeleteExpenses?: (ids: string[]) => void;
  onUpdateExpense?: (id: string, updatedData: any) => void;
  onAddCategory: (category: string) => void;
  onOpenTaxReportModal?: () => void;
}

type DateWindow = 'all' | 'today' | '7d' | '30d' | 'month';
type SortMode = 'newest' | 'oldest' | 'highest' | 'lowest';

const QUICK_EXPENSE_TEMPLATES: Array<{
  label: string;
  desc: string;
  categoryKeywords: string[];
  defaultAmount?: number;
}> = [
  {
    label: 'Tea & Refreshment',
    desc: 'Workshop tea & refreshment for staff',
    categoryKeywords: ['cleaner', 'sanitation', 'misc', 'labour'],
    defaultAmount: 500
  },
  {
    label: 'Gas Cylinder Refill',
    desc: 'Oxygen & Acetylene welding gas refill',
    categoryKeywords: ['gas'],
    defaultAmount: 2500
  },
  {
    label: 'Rickshaw / Freight',
    desc: 'Rickshaw / loader transport & delivery fare',
    categoryKeywords: ['rickshaw', 'transport', 'rent'],
    defaultAmount: 1000
  },
  {
    label: 'Electricity Bill',
    desc: 'Workshop WAPDA electricity bill payment',
    categoryKeywords: ['electricity']
  },
  {
    label: 'Tooling & Consumables',
    desc: 'Welding rods, cutting discs & drill bits',
    categoryKeywords: ['raw material', 'repair', 'rework'],
    defaultAmount: 1500
  },
  {
    label: 'Shop Cleaning',
    desc: 'Factory floor cleaning & sanitation supplies',
    categoryKeywords: ['cleaner', 'sanitation'],
    defaultAmount: 500
  }
];

const QUICK_AMOUNT_INCREMENTS = [500, 1000, 2000, 5000];

const CATEGORY_BAR_COLORS = [
  'bg-amber-500',
  'bg-red-500',
  'bg-sky-500',
  'bg-emerald-500',
  'bg-indigo-500',
  'bg-orange-500'
];

export const ExpensesView: React.FC<ExpensesViewProps> = ({
  expenses,
  categories,
  language,
  companyName,
  onAddExpense,
  onDeleteExpense,
  onBulkDeleteExpenses,
  onUpdateExpense,
  onAddCategory,
  onOpenTaxReportModal
}) => {
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(categories[0] || 'Electricity');
  const [method, setMethod] = useState('Cash');
  const [date, setDate] = useState(todayISO());
  const [formError, setFormError] = useState('');

  // Extended payment & Studio states
  const [editingEntry, setEditingEntry] = useState<Expense | null>(null);
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [colConfig, setColConfig] = useState<LedgerColumnConfig>(() =>
    getStoredLedgerColumnConfig('expenses', DEFAULT_LEDGER_COLUMNS)
  );
  const [showExtendedPaymentFields, setShowExtendedPaymentFields] = useState(false);
  const [entryPaidBy, setEntryPaidBy] = useState('');
  const [entryPaidTo, setEntryPaidTo] = useState('');
  const [entryBankName, setEntryBankName] = useState('');
  const [entryAccountNumber, setEntryAccountNumber] = useState('');
  const [entryChequeNo, setEntryChequeNo] = useState('');

  // Filter, search, sort & selection states
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals
  const [newCatModal, setNewCatModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<
    | { type: 'single'; expense: Expense }
    | { type: 'bulk'; ids: string[]; totalAmt: number }
    | null
  >(null);

  useEffect(() => {
    if (categories.length > 0 && !categories.includes(category)) {
      setCategory(categories[0]);
    }
  }, [categories, category]);

  const handleUpdateColConfig = (newCfg: LedgerColumnConfig) => {
    setColConfig(newCfg);
    saveStoredLedgerColumnConfig('expenses', newCfg);
  };

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;
  const today = todayISO();
  const currentMonthPrefix = today.slice(0, 7);

  // KPI Metrics across all expenses
  const kpiStats = useMemo(() => {
    const todayDate = new Date(`${today}T00:00:00`);
    const ms7 = 7 * 24 * 60 * 60 * 1000;
    const ms30 = 30 * 24 * 60 * 60 * 1000;

    let todayTotal = 0;
    let todayCount = 0;
    let monthTotal = 0;
    let monthCount = 0;
    let last7Total = 0;
    let last30Total = 0;
    let grandTotal = 0;
    const byCat: Record<string, { amount: number; count: number }> = {};

    for (const e of expenses) {
      const amt = Number(e.amount) || 0;
      grandTotal += amt;

      if (e.date === today) {
        todayTotal += amt;
        todayCount++;
      }
      if (e.date && e.date.startsWith(currentMonthPrefix)) {
        monthTotal += amt;
        monthCount++;
      }
      if (e.date) {
        const parsed = Date.parse(`${e.date}T00:00:00`);
        if (!isNaN(parsed)) {
          const diff = todayDate.getTime() - parsed;
          if (diff >= 0 && diff <= ms7) last7Total += amt;
          if (diff >= 0 && diff <= ms30) last30Total += amt;
        }
      }

      const catKey = e.category || 'Uncategorized';
      if (!byCat[catKey]) byCat[catKey] = { amount: 0, count: 0 };
      byCat[catKey].amount += amt;
      byCat[catKey].count += 1;
    }

    const sortedCats = Object.entries(byCat)
      .map(([name, info]) => ({
        name,
        amount: info.amount,
        count: info.count,
        share: grandTotal > 0 ? (info.amount / grandTotal) * 100 : 0
      }))
      .sort((a, b) => b.amount - a.amount);

    const topCat = sortedCats[0] || null;
    const dayOfMonth = Math.max(1, new Date().getDate());
    const monthDailyAvg = monthTotal / dayOfMonth;

    return {
      todayTotal,
      todayCount,
      monthTotal,
      monthCount,
      monthDailyAvg,
      last7Total,
      last30Total,
      grandTotal,
      byCat,
      sortedCats,
      topCat
    };
  }, [expenses, today, currentMonthPrefix]);

  // Filtered + sorted expenses
  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayMs = new Date(`${today}T00:00:00`).getTime();

    const list = expenses.filter(e => {
      if (selectedCategoryFilter !== 'all' && e.category !== selectedCategoryFilter) return false;

      if (methodFilter !== 'all') {
        const m = (e.method || 'Cash').toLowerCase();
        if (methodFilter === 'Online') {
          if (!m.includes('online') && !m.includes('easypaisa') && !m.includes('jazzcash')) return false;
        } else if (!m.includes(methodFilter.toLowerCase())) {
          return false;
        }
      }

      if (dateWindow !== 'all') {
        if (!e.date) return false;
        if (dateWindow === 'today' && e.date !== today) return false;
        if (dateWindow === 'month' && !e.date.startsWith(currentMonthPrefix)) return false;
        if (dateWindow === '7d' || dateWindow === '30d') {
          const ms = Date.parse(`${e.date}T00:00:00`);
          const maxMs = (dateWindow === '7d' ? 7 : 30) * 24 * 60 * 60 * 1000;
          if (isNaN(ms) || todayMs - ms > maxMs || ms > todayMs + 86400000) return false;
        }
      }

      if (q) {
        const haystack = [
          e.desc,
          e.category,
          e.method,
          e.paidBy,
          e.paidTo,
          e.bankName,
          e.accountNumber,
          e.chequeNo,
          e.detail,
          e.date
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'highest') return (b.amount || 0) - (a.amount || 0);
      if (sortMode === 'lowest') return (a.amount || 0) - (b.amount || 0);
      const da = `${a.date || ''} ${a.time || ''}`;
      const db = `${b.date || ''} ${b.time || ''}`;
      return sortMode === 'oldest' ? da.localeCompare(db) : db.localeCompare(da);
    });
  }, [expenses, selectedCategoryFilter, methodFilter, dateWindow, searchQuery, sortMode, today, currentMonthPrefix]);

  const totalExpense = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [filteredExpenses]
  );

  const avgFilteredExpense = filteredExpenses.length > 0 ? totalExpense / filteredExpenses.length : 0;

  const hasActiveFilters =
    selectedCategoryFilter !== 'all' ||
    dateWindow !== 'all' ||
    methodFilter !== 'all' ||
    searchQuery.trim() !== '' ||
    sortMode !== 'newest';

  const resetAllFilters = () => {
    setSelectedCategoryFilter('all');
    setDateWindow('all');
    setMethodFilter('all');
    setSearchQuery('');
    setSortMode('newest');
  };

  // Selection helpers
  const visibleIdSet = useMemo(() => new Set(filteredExpenses.map(e => e.id)), [filteredExpenses]);
  const selectedVisibleIds = useMemo(
    () => selectedIds.filter(id => visibleIdSet.has(id)),
    [selectedIds, visibleIdSet]
  );
  const allVisibleSelected =
    filteredExpenses.length > 0 && selectedVisibleIds.length === filteredExpenses.length;

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(prev => prev.filter(id => !visibleIdSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filteredExpenses.map(e => e.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleApplyTemplate = (tpl: typeof QUICK_EXPENSE_TEMPLATES[number]) => {
    setFormError('');
    setDesc(tpl.desc);
    if (tpl.defaultAmount && !amount) {
      setAmount(String(tpl.defaultAmount));
    }
    const matchedCat = categories.find(c =>
      tpl.categoryKeywords.some(kw => c.toLowerCase().includes(kw))
    );
    if (matchedCat) {
      setCategory(matchedCat);
    }
  };

  const handleAddQuickAmount = (delta: number) => {
    setFormError('');
    const cur = parseFloat(amount) || 0;
    setAmount(String(cur + delta));
  };

  const handleDuplicateToForm = (exp: Expense) => {
    setFormError('');
    setDesc(exp.desc);
    setAmount(String(exp.amount));
    if (categories.includes(exp.category)) {
      setCategory(exp.category);
    }
    setMethod(exp.method || 'Cash');
    setDate(todayISO());
    setEntryPaidBy(exp.paidBy || '');
    setEntryPaidTo(exp.paidTo || '');
    setEntryBankName(exp.bankName || '');
    setEntryAccountNumber(exp.accountNumber || '');
    setEntryChequeNo(exp.chequeNo || '');
    if (exp.paidBy || exp.paidTo || exp.bankName || exp.accountNumber || exp.chequeNo) {
      setShowExtendedPaymentFields(true);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amount);
    if (!desc.trim()) {
      setFormError('Please enter an expense description.');
      return;
    }
    if (!amt || amt <= 0) {
      setFormError('Please enter a valid expense amount greater than 0.');
      return;
    }
    setFormError('');

    onAddExpense({
      date,
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      desc: desc.trim(),
      amount: amt,
      category,
      method,
      paidBy: entryPaidBy.trim() || undefined,
      paidTo: entryPaidTo.trim() || undefined,
      bankName: entryBankName.trim() || undefined,
      accountNumber: entryAccountNumber.trim() || undefined,
      chequeNo: entryChequeNo.trim() || undefined
    });

    setDesc('');
    setAmount('');
    setEntryPaidBy('');
    setEntryPaidTo('');
    setEntryBankName('');
    setEntryAccountNumber('');
    setEntryChequeNo('');
  };

  const handleExportCSV = (customCols?: LedgerColumnConfig, subset?: Expense[]) => {
    const effectiveCols = customCols || colConfig;
    const rowsSource = subset || filteredExpenses;
    const { headers, rows } = buildLedgerExportTableData(
      rowsSource.map(e => ({
        ...e,
        debit: e.amount,
        credit: 0,
        runningBalance: e.amount,
        desc: `${e.desc} (${e.category})`
      })),
      effectiveCols
    );
    downloadCSV('Factory_Expenses_Log', headers, rows);
  };

  const handleExportPDF = (customCols?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(
      filteredExpenses.map(e => ({
        ...e,
        debit: e.amount,
        credit: 0,
        runningBalance: e.amount,
        desc: `${e.desc} (${e.category})`
      })),
      effectiveCols
    );
    exportTablePDF(
      'Factory Overheads & Expenses Log',
      headers,
      rows,
      'Factory_Expenses_Log',
      exportDocConfig?.orientation || 'landscape',
      companyName,
      exportDocConfig?.subtitle || 'Operational & Overhead Expense Ledger',
      exportDocConfig?.customNote || `Total Expenses: ${fmt(totalExpense)}`,
      exportDocConfig
    );
  };

  const handleExportJPG = (customCols?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(
      filteredExpenses.map(e => ({
        ...e,
        debit: e.amount,
        credit: 0,
        runningBalance: e.amount,
        desc: `${e.desc} (${e.category})`
      })),
      effectiveCols
    );
    exportTableJPG(
      'Factory Overheads & Expenses Log',
      headers,
      rows,
      'Factory_Expenses_Log',
      companyName,
      exportDocConfig?.subtitle || 'Operational & Overhead Expense Ledger',
      exportDocConfig?.customNote || `Total Expenses: ${fmt(totalExpense)}`,
      exportDocConfig
    );
  };

  return (
    <div className="space-y-5 font-mono max-w-full overflow-x-hidden break-words">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3 font-sans">
        <div>
          <h2 className="font-serif font-black text-xl text-[var(--text)]">{t('expenses_title')}</h2>
          <p className="text-xs text-[var(--text-dim)]">{t('expenses_sub')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono">
          <button
            type="button"
            onClick={() => setIsStudioOpen(true)}
            className="px-3 py-1.5 rounded-lg border border-[var(--yellow)]/40 bg-[var(--yellow)]/15 text-xs font-bold text-amber-800 dark:text-[var(--yellow)] hover:bg-[var(--yellow)]/25 transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            title="Open Ledger Studio to select export columns & visual layout"
          >
            <Sliders size={13} />
            <span>Ledger Studio</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportCSV()}
            className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            CSV
          </button>
          <button
            type="button"
            onClick={() => handleExportPDF()}
            className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            PDF
          </button>
          <button
            type="button"
            onClick={() => handleExportJPG()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-500 hover:text-black transition cursor-pointer whitespace-nowrap shrink-0"
            title="Export High-Resolution JPG Image"
          >
            <ImageIcon size={13} />
            <span>JPG</span>
          </button>
          {onOpenTaxReportModal && (
            <button
              type="button"
              onClick={onOpenTaxReportModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-black transition cursor-pointer whitespace-nowrap shrink-0"
              title="Generate Monthly Tax & GST Accounting Summary Report"
            >
              <Calculator size={13} />
              <span>Tax & GST</span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setDateWindow(dateWindow === 'today' ? 'all' : 'today')}
          className={`text-left p-4 rounded-xl border transition cursor-pointer ${
            dateWindow === 'today'
              ? 'bg-amber-500/10 border-amber-500/60 shadow-sm'
              : 'bg-[var(--panel)] border-[var(--steel-line)] hover:border-[var(--yellow)]/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Today&apos;s Overhead</span>
            <Calendar size={13} className="text-amber-700 dark:text-amber-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-[var(--text)] mt-1 tabular-nums">{fmt(kpiStats.todayTotal)}</div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {kpiStats.todayCount} {kpiStats.todayCount === 1 ? 'entry' : 'entries'} today
          </div>
        </button>

        <button
          type="button"
          onClick={() => setDateWindow(dateWindow === 'month' ? 'all' : 'month')}
          className={`text-left p-4 rounded-xl border transition cursor-pointer ${
            dateWindow === 'month'
              ? 'bg-amber-500/10 border-amber-500/60 shadow-sm'
              : 'bg-[var(--panel)] border-[var(--steel-line)] hover:border-[var(--yellow)]/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>This Month</span>
            <TrendingUp size={13} className="text-sky-700 dark:text-sky-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-sky-700 dark:text-sky-400 mt-1 tabular-nums">
            {fmt(kpiStats.monthTotal)}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            Avg {fmt(Math.round(kpiStats.monthDailyAvg))}/day · {kpiStats.monthCount} entries
          </div>
        </button>

        <div className="p-4 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)]">
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>{hasActiveFilters ? 'Filtered Total' : 'Total Overhead'}</span>
            <Receipt size={13} className="text-red-700 dark:text-red-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-red-700 dark:text-red-400 mt-1 tabular-nums">
            {fmt(totalExpense)}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {filteredExpenses.length} entries · Avg {fmt(Math.round(avgFilteredExpense))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (kpiStats.topCat) {
              setSelectedCategoryFilter(
                selectedCategoryFilter === kpiStats.topCat.name ? 'all' : kpiStats.topCat.name
              );
            }
          }}
          disabled={!kpiStats.topCat}
          className={`text-left p-4 rounded-xl border transition ${
            kpiStats.topCat ? 'cursor-pointer' : 'opacity-70'
          } ${
            kpiStats.topCat && selectedCategoryFilter === kpiStats.topCat.name
              ? 'bg-amber-500/10 border-amber-500/60 shadow-sm'
              : 'bg-[var(--panel)] border-[var(--steel-line)] hover:border-[var(--yellow)]/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Top Spend Category</span>
            <Layers size={13} className="text-amber-700 dark:text-amber-400 shrink-0" />
          </div>
          {kpiStats.topCat ? (
            <>
              <div className="text-base font-bold text-[var(--text)] mt-1 truncate font-sans">
                {kpiStats.topCat.name}
              </div>
              <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
                {fmt(kpiStats.topCat.amount)} ({kpiStats.topCat.share.toFixed(0)}%)
              </div>
            </>
          ) : (
            <div className="text-xs text-[var(--text-dim)] mt-2">No expenses recorded</div>
          )}
        </button>
      </div>

      {/* Category Spend Breakdown Bar */}
      {kpiStats.sortedCats.length > 0 && (
        <div className="p-4 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase font-bold text-[var(--text-dim)] tracking-wider">
              Overhead Cost Distribution (Click to filter)
            </span>
            <span className="text-[11px] text-[var(--text-dim)] tabular-nums">
              All-time: <strong className="text-[var(--text)]">{fmt(kpiStats.grandTotal)}</strong>
            </span>
          </div>
          <div className="h-2.5 rounded-md overflow-hidden flex bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            {kpiStats.sortedCats.slice(0, 6).map((cat, idx) => (
              <button
                key={cat.name}
                type="button"
                onClick={() =>
                  setSelectedCategoryFilter(selectedCategoryFilter === cat.name ? 'all' : cat.name)
                }
                style={{ width: `${Math.max(cat.share, 2)}%` }}
                className={`${CATEGORY_BAR_COLORS[idx % CATEGORY_BAR_COLORS.length]} hover:opacity-80 transition cursor-pointer`}
                title={`${cat.name}: ${fmt(cat.amount)} (${cat.share.toFixed(1)}%)`}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px]">
            {kpiStats.sortedCats.slice(0, 6).map((cat, idx) => {
              const isSelected = selectedCategoryFilter === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setSelectedCategoryFilter(isSelected ? 'all' : cat.name)}
                  className={`flex items-center gap-1.5 cursor-pointer transition ${
                    isSelected
                      ? 'text-amber-700 dark:text-[var(--yellow)] font-bold underline'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-xs ${CATEGORY_BAR_COLORS[idx % CATEGORY_BAR_COLORS.length]}`} />
                  <span className="font-sans">{cat.name}</span>
                  <span className="tabular-nums">({cat.share.toFixed(0)}%)</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick Add Form */}
      <div className="p-4 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-serif font-bold text-sm text-[var(--text)] flex items-center gap-2 font-sans">
            <Plus size={16} className="text-[var(--yellow)]" />
            <span>Record Daily Expense</span>
          </h3>
          <button
            type="button"
            onClick={() => setShowExtendedPaymentFields(!showExtendedPaymentFields)}
            className="text-[11px] text-amber-700 dark:text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer font-bold whitespace-nowrap shrink-0"
          >
            {showExtendedPaymentFields
              ? 'Hide Channel & Bank Fields'
              : '+ Detailed Payment (By / To / Bank / Cheque)'}
          </button>
        </div>

        {/* 1-Click Common Expense Templates */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase text-[var(--text-dim)] mr-1">Quick Templates:</span>
          {QUICK_EXPENSE_TEMPLATES.map(tpl => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => handleApplyTemplate(tpl)}
              className="px-2.5 py-1 rounded-md border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[11px] font-medium text-[var(--text)] hover:border-[var(--yellow)] hover:text-amber-700 dark:hover:text-[var(--yellow)] transition cursor-pointer whitespace-nowrap shrink-0 font-sans"
            >
              {tpl.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {/* Extended Payment Channels when toggled (NO duplicate method dropdown) */}
          {(showExtendedPaymentFields || method === 'Cheque') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
              <input
                type="text"
                value={entryChequeNo}
                onChange={e => setEntryChequeNo(e.target.value)}
                placeholder={method === 'Cheque' ? 'Cheque No. (e.g. CHQ-4021)' : 'Ref / Slip / Trx ID'}
                className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
              />
              {showExtendedPaymentFields && (
                <>
                  <input
                    type="text"
                    value={entryPaidBy}
                    onChange={e => setEntryPaidBy(e.target.value)}
                    placeholder="Paid By (e.g. Cashier / Umar)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                  <input
                    type="text"
                    value={entryPaidTo}
                    onChange={e => setEntryPaidTo(e.target.value)}
                    placeholder="Paid To / Vendor Name"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                  <input
                    type="text"
                    value={entryBankName}
                    onChange={e => setEntryBankName(e.target.value)}
                    placeholder="Bank (e.g. Meezan, HBL)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                  <input
                    type="text"
                    value={entryAccountNumber}
                    onChange={e => setEntryAccountNumber(e.target.value)}
                    placeholder="Account Number / IBAN"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                Expense Description
              </label>
              <input
                type="text"
                required
                value={desc}
                onChange={e => {
                  setDesc(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="e.g. Oxygen & Acetylene gas cylinder refill"
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
              />
            </div>

            <div>
              <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                Amount (Rs)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={amount}
                onChange={e => {
                  setAmount(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="Rs"
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] font-bold tabular-nums focus:outline-none focus:border-[var(--yellow)]"
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="block text-[10px] text-[var(--text-dim)] uppercase">Category</label>
                <button
                  type="button"
                  onClick={() => setNewCatModal(true)}
                  className="text-[10px] text-amber-700 dark:text-[var(--yellow)] hover:underline cursor-pointer font-bold"
                >
                  + Add New
                </button>
              </div>
              <select
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)] truncate"
              >
                {categories.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick Amount Increments + Date / Method / Submit */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase text-[var(--text-dim)] mr-0.5">Quick Rs:</span>
              {QUICK_AMOUNT_INCREMENTS.map(val => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleAddQuickAmount(val)}
                  className="px-2 py-1 rounded border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[11px] font-semibold text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer tabular-nums whitespace-nowrap shrink-0"
                >
                  +{val.toLocaleString()}
                </button>
              ))}
              {amount && (
                <button
                  type="button"
                  onClick={() => setAmount('')}
                  className="px-2 py-1 rounded border border-[var(--steel-line)] text-[10px] text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <select
                value={method}
                onChange={e => setMethod(e.target.value)}
                aria-label="Payment method"
                className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                <option value="Cash">Cash</option>
                <option value="Bank">Bank Account</option>
                <option value="Online">EasyPaisa / JazzCash</option>
                <option value="Cheque">Cheque</option>
              </select>

              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                aria-label="Expense date"
                className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
              />

              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase text-xs shadow hover:bg-amber-400 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Save Expense
              </button>
            </div>
          </div>

          {formError && (
            <div className="text-[11px] text-red-700 dark:text-red-400 font-sans pt-1">
              {formError}
            </div>
          )}
        </form>
      </div>

      {/* Search, Window, Method & Sort Toolbar */}
      <div className="p-3 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-0 w-full sm:min-w-[200px]">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search description, category, vendor, bank, or ref #..."
              className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Date window segmented tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All Time' },
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' },
                { id: 'month', label: 'This Month' }
              ] as Array<{ id: DateWindow; label: string }>
            ).map(win => (
              <button
                key={win.id}
                type="button"
                onClick={() => setDateWindow(win.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  dateWindow === win.id
                    ? 'bg-[var(--yellow)] text-black shadow-xs'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {win.label}
              </button>
            ))}
          </div>

          <select
            value={methodFilter}
            onChange={e => setMethodFilter(e.target.value)}
            aria-label="Filter by payment method"
            className="flex-1 sm:flex-initial min-w-[130px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
          >
            <option value="all">All Methods</option>
            <option value="Cash">Cash</option>
            <option value="Bank">Bank</option>
            <option value="Online">EasyPaisa / Online</option>
            <option value="Cheque">Cheque</option>
          </select>

          <select
            value={sortMode}
            onChange={e => setSortMode(e.target.value as SortMode)}
            aria-label="Sort expenses"
            className="flex-1 sm:flex-initial min-w-[130px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
          >
            <option value="newest">Newest First</option>
            <option value="highest">Highest Amount</option>
            <option value="lowest">Lowest Amount</option>
            <option value="oldest">Oldest First</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] text-[11px] font-semibold text-amber-700 dark:text-[var(--yellow)] hover:bg-[var(--panel-raised)] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Category Segmented Filter Buttons (clean rounded-lg tabs with counts) */}
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedCategoryFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
              selectedCategoryFilter === 'all'
                ? 'bg-[var(--yellow)] text-black'
                : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            All ({expenses.length})
          </button>
          {categories.map(cat => {
            const count = kpiStats.byCat[cat]?.count || 0;
            const active = selectedCategoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategoryFilter(active ? 'all' : cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                  active
                    ? 'bg-[var(--yellow)] text-black'
                    : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {cat}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bulk Action Bar (when rows selected) */}
      {selectedVisibleIds.length > 0 && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-semibold text-[var(--text)] tabular-nums">
            {selectedVisibleIds.length} expense{selectedVisibleIds.length > 1 ? 's' : ''} selected ·{' '}
            <span className="text-amber-700 dark:text-amber-400">
              {fmt(
                filteredExpenses
                  .filter(e => selectedVisibleIds.includes(e.id))
                  .reduce((s, e) => s + (Number(e.amount) || 0), 0)
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                handleExportCSV(
                  undefined,
                  filteredExpenses.filter(e => selectedVisibleIds.includes(e.id))
                )
              }
              className="px-3 py-1 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] text-xs font-semibold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap shrink-0"
            >
              Export Selected CSV
            </button>
            <button
              type="button"
              onClick={() => {
                const chosen = filteredExpenses.filter(e => selectedVisibleIds.includes(e.id));
                setDeleteConfirmTarget({
                  type: 'bulk',
                  ids: chosen.map(e => e.id),
                  totalAmt: chosen.reduce((s, e) => s + (Number(e.amount) || 0), 0)
                });
              }}
              className="px-3 py-1 rounded-lg border border-red-500/40 bg-red-500/15 text-xs font-bold text-red-700 dark:text-red-400 hover:bg-red-500/25 cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1"
            >
              <Trash2 size={12} />
              <span>Delete Selected</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1 text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap shrink-0"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Expenses Table (Mobile Cards + Desktop Table) */}
      <div className="border border-[var(--steel-line)] rounded-xl overflow-x-auto max-w-full bg-[var(--panel)] ledger-scroll-container ledger-card-shell">
        <table className="w-full text-left text-xs border-collapse sm:min-w-[900px] ledger-responsive-table">
          <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] uppercase text-[10px] border-b border-[var(--steel-line)] sticky top-0 z-10">
            <tr>
              <th className="p-3 w-10 text-center">
                <button
                  type="button"
                  onClick={toggleSelectVisible}
                  className="text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer inline-flex items-center justify-center"
                  title={allVisibleSelected ? 'Deselect all visible' : 'Select all visible'}
                  aria-label="Toggle select all visible expenses"
                >
                  {allVisibleSelected ? (
                    <CheckSquare size={15} className="text-[var(--yellow)]" />
                  ) : (
                    <Square size={15} />
                  )}
                </button>
              </th>
              <th className="p-3 whitespace-nowrap min-w-[105px]">Date / Time</th>
              <th className="p-3 min-w-[210px]">Description</th>
              <th className="p-3 whitespace-nowrap min-w-[130px]">Category</th>
              <th className="p-3 text-right whitespace-nowrap min-w-[120px]">Amount</th>
              <th className="p-3 min-w-[190px]">Payment Method & Channels</th>
              <th className="p-3 text-center whitespace-nowrap min-w-[105px]">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--steel-line)]">
            {filteredExpenses.length === 0 ? (
              <tr className="ledger-empty-row">
                <td colSpan={7} className="text-center py-10 text-[var(--text-dim)]">
                  {hasActiveFilters
                    ? 'No expenses match your current filters.'
                    : 'No expenses logged yet. Record your first overhead item above.'}
                </td>
              </tr>
            ) : (
              filteredExpenses.map(e => {
                const isSelected = selectedIds.includes(e.id);
                return (
                  <tr
                    key={e.id}
                    className={`hover:bg-[var(--panel-raised)]/50 transition ${
                      isSelected ? 'bg-amber-500/5' : ''
                    }`}
                  >
                    <td className="p-3 text-center" data-label="Select" data-card-role="checkbox">
                      <button
                        type="button"
                        onClick={() => toggleSelectOne(e.id)}
                        className="text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer inline-flex items-center justify-center"
                        aria-label={`Select ${e.desc}`}
                      >
                        {isSelected ? (
                          <CheckSquare size={15} className="text-[var(--yellow)]" />
                        ) : (
                          <Square size={15} />
                        )}
                      </button>
                    </td>
                    <td className="p-3 whitespace-nowrap tabular-nums" data-label="Date" data-card-role="header-row">
                      <span className="inline-flex items-baseline gap-2">
                        <span className="text-[var(--text)]">{e.date}</span>
                        {e.time && (
                          <span className="text-[10px] text-[var(--text-dim)]">{e.time}</span>
                        )}
                      </span>
                    </td>
                    <td className="p-3 font-semibold text-[var(--text)] font-sans" data-label="Description" data-card-role="detail">
                      <span>{e.desc}</span>
                    </td>
                    <td className="p-3 whitespace-nowrap" data-label="Category" data-card-role="metric">
                      <span className="text-[11px] font-medium text-amber-700 dark:text-[var(--yellow)] font-sans">
                        {e.category}
                      </span>
                    </td>
                    <td className="p-3 text-right font-bold text-sm text-red-700 dark:text-[var(--red)] whitespace-nowrap font-mono tabular-nums sm:min-w-[120px]" data-label="Amount" data-card-role="metric">
                      <span>{fmt(e.amount)}</span>
                    </td>
                    <td className="p-3 text-[var(--text-dim)]" data-label="Payment & Channels" data-card-role="detail">
                      <div className="font-semibold text-[var(--text)]">{e.method || 'Cash'}</div>
                      {(e.paidBy || e.paidTo) && (
                        <div className="text-[10px] text-[var(--text-dim)] flex items-center gap-1 mt-0.5 flex-wrap">
                          {e.paidBy && (
                            <span>
                              By: <strong className="text-[var(--text)]">{e.paidBy}</strong>
                            </span>
                          )}
                          {e.paidTo && (
                            <span>
                              → To: <strong className="text-[var(--text)]">{e.paidTo}</strong>
                            </span>
                          )}
                        </div>
                      )}
                      {e.accountNumber && (
                        <div className="text-[10px] text-amber-700 dark:text-[var(--yellow)] font-mono mt-0.5">
                          A/C: {e.accountNumber} {e.bankName && `(${e.bankName})`}
                        </div>
                      )}
                      {!e.accountNumber && e.bankName && (
                        <div className="text-[10px] text-[var(--text-dim)] mt-0.5">
                          Bank: {e.bankName}
                        </div>
                      )}
                      {(e.chequeNo || e.detail) && (
                        <div className="text-[10px] text-[var(--text-dim)] mt-0.5">
                          Ref: {e.chequeNo || e.detail}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-center whitespace-nowrap" data-label="Actions" data-card-role="actions">
                      <div className="flex items-center justify-end sm:justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDuplicateToForm(e)}
                          className="p-1.5 rounded text-[var(--text-dim)] hover:text-amber-700 dark:hover:text-[var(--yellow)] hover:bg-[var(--panel-raised)] transition cursor-pointer"
                          title="Repeat this expense in form for today"
                          aria-label={`Repeat ${e.desc}`}
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingEntry(e)}
                          className="p-1.5 rounded text-[var(--text-dim)] hover:text-amber-700 dark:hover:text-[var(--yellow)] hover:bg-[var(--panel-raised)] transition cursor-pointer"
                          title="Edit Expense Details"
                          aria-label={`Edit ${e.desc}`}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmTarget({ type: 'single', expense: e })}
                          className="p-1.5 rounded text-red-700 dark:text-red-400 hover:bg-red-500/10 transition cursor-pointer"
                          title="Delete Expense"
                          aria-label={`Delete ${e.desc}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {filteredExpenses.length > 0 && (
            <tfoot className="bg-[var(--panel-raised)] border-t border-[var(--steel-line)] font-bold">
              <tr>
                <td colSpan={4} className="p-3 text-right text-[11px] uppercase text-[var(--text-dim)]" data-label="Summary">
                  <span>Showing {filteredExpenses.length} {filteredExpenses.length === 1 ? 'entry' : 'entries'} · Total</span>
                </td>
                <td className="p-3 text-right text-sm text-red-700 dark:text-[var(--red)] tabular-nums whitespace-nowrap" data-label="Filtered Total">
                  <span>{fmt(totalExpense)}</span>
                </td>
                <td colSpan={2} className="p-3 text-[11px] font-normal text-[var(--text-dim)] tabular-nums" data-label="Average">
                  <span>Avg {fmt(Math.round(avgFilteredExpense))} / entry</span>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Edit Expense Entry Modal */}
      {editingEntry && (
        <EditLedgerEntryModal
          isOpen={!!editingEntry}
          onClose={() => setEditingEntry(null)}
          title="Edit Factory Overhead Expense"
          ledgerName="Factory Expenses"
          entry={{
            ...editingEntry,
            debit: editingEntry.amount,
            credit: 0
          }}
          onSave={updated => {
            if (onUpdateExpense) {
              onUpdateExpense(editingEntry.id, {
                ...updated,
                amount: updated.debit || updated.amount || editingEntry.amount
              });
            }
          }}
        />
      )}

      {/* Ledger Column & Export Studio Modal */}
      {isStudioOpen && (
        <LedgerStudioModal
          isOpen={isStudioOpen}
          onClose={() => setIsStudioOpen(false)}
          ledgerName="Factory Overhead Expenses Log"
          ledgerSubtitle="Operational & Overhead Expense Ledger"
          columnConfig={colConfig}
          onUpdateColumnConfig={handleUpdateColConfig}
          companyName={companyName}
          activeBalance={totalExpense}
          sampleRows={filteredExpenses.map(e => ({
            ...e,
            debit: e.amount,
            credit: 0,
            runningBalance: e.amount,
            desc: `${e.desc} (${e.category})`
          }))}
          onExportCSV={cfg => handleExportCSV(cfg)}
          onExportPDF={(cfg, docCfg) => handleExportPDF(cfg, docCfg)}
          onExportJPG={(cfg, docCfg) => handleExportJPG(cfg, docCfg)}
        />
      )}

      {/* Add Category Modal */}
      {newCatModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-sm max-w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl">
            <h3 className="font-serif font-bold text-base text-[var(--text)] mb-3 font-sans">
              Add Expense Category
            </h3>
            <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
              Category Name
            </label>
            <input
              type="text"
              required
              value={newCatName}
              onChange={e => setNewCatName(e.target.value)}
              placeholder="e.g. Generator Fuel"
              className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] mb-4"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setNewCatModal(false)}
                className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (newCatName.trim()) {
                    onAddCategory(newCatName.trim());
                    setCategory(newCatName.trim());
                    setNewCatName('');
                    setNewCatModal(false);
                  }
                }}
                className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase cursor-pointer whitespace-nowrap"
              >
                Add Category
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-500/15 border border-red-500/40 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  {deleteConfirmTarget.type === 'bulk'
                    ? `Delete ${deleteConfirmTarget.ids.length} Expenses?`
                    : 'Delete Expense Entry?'}
                </h3>
                <p className="text-xs text-[var(--text-dim)] mt-1">
                  {deleteConfirmTarget.type === 'bulk' ? (
                    <>
                      Selected total: <strong className="text-[var(--text)]">{fmt(deleteConfirmTarget.totalAmt)}</strong>.
                      Moved safely to Recycle Bin.
                    </>
                  ) : (
                    <>
                      <strong className="text-[var(--text)]">{deleteConfirmTarget.expense.desc}</strong> (
                      {fmt(deleteConfirmTarget.expense.amount)}) will be moved to the Recycle Bin.
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteConfirmTarget(null)}
                className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (deleteConfirmTarget.type === 'single') {
                    onDeleteExpense(deleteConfirmTarget.expense.id);
                    setSelectedIds(prev => prev.filter(id => id !== deleteConfirmTarget.expense.id));
                  } else {
                    if (onBulkDeleteExpenses) {
                      onBulkDeleteExpenses(deleteConfirmTarget.ids);
                    } else {
                      deleteConfirmTarget.ids.forEach(id => onDeleteExpense(id));
                    }
                    const idSet = new Set(deleteConfirmTarget.ids);
                    setSelectedIds(prev => prev.filter(id => !idSet.has(id)));
                  }
                  setDeleteConfirmTarget(null);
                }}
                className="flex-1 py-2 rounded-lg bg-red-600 text-white font-bold text-xs uppercase hover:bg-red-500 cursor-pointer whitespace-nowrap"
              >
                Move to Bin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
