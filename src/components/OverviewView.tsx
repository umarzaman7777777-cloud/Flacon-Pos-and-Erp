import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
  ReferenceLine
} from 'recharts';
import {
  TrendingUp,
  CreditCard,
  Layers,
  ChevronDown,
  ChevronUp,
  Coins,
  BarChart3,
  PieChart,
  Calendar,
  Activity,
  Boxes,
  FileCheck,
  Truck,
  AlertTriangle,
  PlusCircle,
  Receipt,
  Users,
  ArrowUpRight,
  Clock,
  ShieldAlert,
  ArrowRight,
  XCircle,
  CheckCircle2,
  PackagePlus,
  Banknote,
  FileBarChart2,
  SlidersHorizontal,
  X,
  Check,
  Factory as FactoryIcon,
  Landmark,
  Calculator,
  MessageSquare,
  Send
} from 'lucide-react';
import {
  AppState,
  AppLanguage,
  OverviewQuickActionId,
  ProductReturn,
  Transaction,
  CustomerPayment,
  Expense
} from '../types';
import { fmt, parseDMY, todayISO, generateId } from '../utils/helpers';
import { computeSystemFinancials, computeCustomerLedgerDetails } from '../utils/mathEngine';
import { extractAllCheques } from '../utils/chequeManager';
import { computeBatchProfitabilityDataset } from '../utils/batchProfitability';
import { computeInvestmentPortfolioSummary } from '../utils/investmentMath';
import { ChequeManagementWidget } from './ChequeManagementWidget';
import { ReturnsSummaryWidget } from './ReturnsSummaryWidget';
import { OVERVIEW_QUICK_ACTIONS, isQuickActionVisible } from '../utils/quickActionsConfig';
import { openExportModal } from '../utils/exportSettingsHelper';
import { LedgerSmsQuickModal } from './LedgerSmsQuickModal';
import {
  formatCustomerAccountSmsMessage,
  formatDailyOwnerDigestSmsMessage,
  resolveFactorySmsTarget,
  SmsLedgerCategory
} from '../utils/smsShare';

interface OverviewViewProps {
  state: AppState;
  language: AppLanguage;
  onNavigate: (view: any) => void;
  onOpenCustomerLedger: (factoryName: string) => void;
  onUpdateState?: (newState: AppState) => void;
  onLogReturn?: (entry: Omit<ProductReturn, 'id' | 'status'>) => boolean | void;
  onConfigureQuickActions?: () => void;
  onOpenTaxReportModal?: () => void;
}

export type DateRangePreset =
  | '30days'
  | '7days'
  | 'thisMonth'
  | 'currentQuarter'
  | 'lastQuarter'
  | 'thisYear'
  | 'custom';

function extractTxnUnits(t: Transaction): number {
  if (typeof t.itemCount === 'number' && !isNaN(t.itemCount) && t.itemCount > 0) {
    return t.itemCount;
  }
  const summary = t.itemsSummary || '';
  const matches = [...summary.matchAll(/(\d+)\s*(?:x|pcs|items|rods|عدد)/gi)];
  if (matches.length > 0) {
    return matches.reduce((acc, m) => acc + (parseInt(m[1], 10) || 0), 0) || 1;
  }
  return 1;
}

function parseDateRobust(dStr: string | null | undefined): Date | null {
  if (!dStr) return null;
  const trimmed = String(dStr).trim();
  if (!trimmed) return null;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  const p = parseDMY(trimmed);
  if (p && !isNaN(p.getTime())) return p;
  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? null : d;
}

function isSameCalendarDay(a: Date | null, b: Date): boolean {
  if (!a) return false;
  return (
    a.getDate() === b.getDate() &&
    a.getMonth() === b.getMonth() &&
    a.getFullYear() === b.getFullYear()
  );
}

const EXPENSE_CATEGORIES = [
  'Electricity & Gas',
  'Fuel & Transport',
  'Machine Tooling',
  'Packaging & Supplies',
  'Tea & Hospitality',
  'Rent & Maintenance',
  'Other'
];

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  language,
  onNavigate,
  onOpenCustomerLedger,
  onUpdateState,
  onLogReturn,
  onConfigureQuickActions,
  onOpenTaxReportModal
}) => {
  const [calendarExpanded, setCalendarExpanded] = useState(false);
  const [selectedCalendarDay, setSelectedCalendarDay] = useState<number>(() => new Date().getDate());
  const [salesPeriod, setSalesPeriod] = useState('monthly');
  const [summaryPeriod, setSummaryPeriod] = useState('monthly');
  const [chartMetricView, setChartMetricView] = useState<'weekly_sales' | 'monthly_profit'>('weekly_sales');
  const [dateRangePreset, setDateRangePreset] = useState<DateRangePreset>('30days');
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
  const [activeChartBar, setActiveChartBar] = useState<number | null>(null);
  const [overheadWindow, setOverheadWindow] = useState<'6m' | '12m' | 'all'>('6m');
  const [selectedOverheadCategory, setSelectedOverheadCategory] = useState<string | null>(null);
  const [selectedOverheadMonthKey, setSelectedOverheadMonthKey] = useState<string | null>(null);

  // Interactive Overview enhancements state
  const [activityFilter, setActivityFilter] = useState<'all' | 'sale' | 'payment' | 'expense'>('all');
  const [showAllDebtors, setShowAllDebtors] = useState(false);
  const [quickToast, setQuickToast] = useState<string | null>(null);
  const [overviewSmsModal, setOverviewSmsModal] = useState<{
    title: string;
    recipientName: string;
    phone: string;
    ledgerCategory: SmsLedgerCategory;
    ledgerLabel: string;
    message: string;
  } | null>(null);

  // Quick Expense Modal state
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expCategory, setExpCategory] = useState('Electricity & Gas');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState('Cash');
  const [expDate, setExpDate] = useState(todayISO());

  // Quick Collect Payment Modal state
  const [collectModalOpen, setCollectModalOpen] = useState(false);
  const [collectTargetType, setCollectTargetType] = useState<'order' | 'factory'>('order');
  const [collectTxnId, setCollectTxnId] = useState('');
  const [collectFactoryName, setCollectFactoryName] = useState('');
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState('Cash');
  const [collectDetail, setCollectDetail] = useState('');

  const showToast = (msg: string) => {
    setQuickToast(msg);
    setTimeout(() => {
      setQuickToast(prev => (prev === msg ? null : prev));
    }, 3200);
  };

  // Calendar Calculation
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const today = now.getDate();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const firstDow = (new Date(currentYear, currentMonth, 1).getDay() + 6) % 7;

  // Compute live mathematical financials using unified math engine
  const fin = useMemo(
    () => computeSystemFinancials(state, salesPeriod, summaryPeriod),
    [state, salesPeriod, summaryPeriod]
  );

  const investmentPortfolio = useMemo(
    () =>
      computeInvestmentPortfolioSummary({
        investors: state.investors || [],
        investments: state.investments || [],
        operatingProfitBeforeInvestments: fin.periodOperatingProfitBeforeInvestments
      }),
    [state.investors, state.investments, fin.periodOperatingProfitBeforeInvestments]
  );

  // Build map of partial payments per transaction ID
  const paidByTxnMap = useMemo(() => {
    const map = new Map<string, number>();
    (state.customerPayments || []).forEach(p => {
      if (!p.txnId) return;
      map.set(p.txnId, (map.get(p.txnId) || 0) + (Number(p.amount) || 0));
    });
    return map;
  }, [state.customerPayments]);

  // Pending unpaid/partially paid orders for Quick Collect modal
  const pendingOrders = useMemo(() => {
    return (state.transactions || [])
      .map(t => {
        const paidSoFar = t.paid ? t.total || 0 : Math.min(t.total || 0, paidByTxnMap.get(t.id) || 0);
        const remaining = Math.max(0, (t.total || 0) - paidSoFar);
        return { txn: t, paidSoFar, remaining };
      })
      .filter(item => !item.txn.paid && item.remaining > 0)
      .slice(0, 40);
  }, [state.transactions, paidByTxnMap]);

  // Comprehensive Debtors Leaderboard (Factory Ledgers + Custom Job-Work Ledgers)
  const debtorAccounts = useMemo(() => {
    const factoryDebtors = (state.customerLedgers || []).map(cl => {
      const details = computeCustomerLedgerDetails(cl.entries);
      return {
        name: cl.name,
        balance: details.netBalance,
        isCustom: false,
        entryCount: cl.entries.length
      };
    });

    const customDebtors = (state.customLedgersList || []).map(cl => {
      const debit = (cl.entries || []).reduce((s, e) => s + (Number(e.debit) || 0), 0);
      const credit = (cl.entries || []).reduce((s, e) => s + (Number(e.credit) || 0), 0);
      return {
        name: cl.name,
        balance: debit - credit,
        isCustom: true,
        entryCount: (cl.entries || []).length
      };
    });

    return [...factoryDebtors, ...customDebtors]
      .filter(f => f.balance > 0)
      .sort((a, b) => b.balance - a.balance);
  }, [state.customerLedgers, state.customLedgersList]);

  const displayedDebtors = showAllDebtors ? debtorAccounts : debtorAccounts.slice(0, 4);

  // Chronological Recent Activity Log (Transactions + Payments + Expenses)
  const recentActivities = useMemo(() => {
    const saleItems = (state.transactions || []).map((t, idx) => {
      const d = parseDateRobust(t.date);
      const paidSoFar = t.paid ? t.total || 0 : Math.min(t.total || 0, paidByTxnMap.get(t.id) || 0);
      return {
        id: `tx_${t.id}_${idx}`,
        sortTs: d ? d.getTime() : 0,
        orderSeq: (state.transactions || []).length - idx,
        type: 'sale' as const,
        title: `Order #${t.id} · ${t.factory || 'Walk-in'}`,
        sub: `${t.date} · ${(t.itemsSummary || '').replace(/\n/g, ', ')}`,
        statusLabel: t.paid ? 'Paid' : paidSoFar > 0 ? 'Partial' : 'Credit',
        amount: t.total || 0,
        positive: Boolean(t.paid),
        targetView: 'transactions' as const,
        factoryName: t.factory || undefined
      };
    });

    const paymentItems = (state.customerPayments || []).map((p, idx) => {
      const d = parseDateRobust(p.date);
      return {
        id: `pay_${p.id}_${idx}`,
        sortTs: d ? d.getTime() : 0,
        orderSeq: idx + 1000,
        type: 'payment' as const,
        title: `Payment Recv · Order #${p.txnId}`,
        sub: `${p.date} · ${p.method}${p.detail ? ` (${p.detail})` : ''}`,
        statusLabel: 'Received',
        amount: p.amount || 0,
        positive: true,
        targetView: 'transactions' as const,
        factoryName: undefined
      };
    });

    const expenseItems = (state.expenses || []).map((e, idx) => {
      const d = parseDateRobust(e.date);
      return {
        id: `exp_${e.id}_${idx}`,
        sortTs: d ? d.getTime() : 0,
        orderSeq: (state.expenses || []).length - idx,
        type: 'expense' as const,
        title: `${e.category}: ${e.desc}`,
        sub: `${e.date} · ${e.method || 'Cash'}`,
        statusLabel: 'Expense',
        amount: e.amount || 0,
        positive: false,
        targetView: 'expenses' as const,
        factoryName: undefined
      };
    });

    return [...saleItems, ...paymentItems, ...expenseItems]
      .filter(item => activityFilter === 'all' || item.type === activityFilter)
      .sort((a, b) => {
        if (b.sortTs !== a.sortTs) return b.sortTs - a.sortTs;
        return b.orderSeq - a.orderSeq;
      })
      .slice(0, 8);
  }, [state.transactions, state.customerPayments, state.expenses, paidByTxnMap, activityFilter]);

  // Live today operational metrics (revenue, orders, pieces, cash collected, expenses)
  const todayMetrics = useMemo(() => {
    const todayDate = new Date();
    const todayTx = (state.transactions || []).filter(t => isSameCalendarDay(parseDateRobust(t.date), todayDate));
    const revenue = todayTx.reduce((sum, t) => sum + (t.total || 0), 0);
    const count = todayTx.length;
    const pieces = todayTx.reduce((sum, t) => sum + extractTxnUnits(t), 0);

    const posPaidToday = todayTx.reduce((sum, t) => sum + (t.paid ? t.total || 0 : 0), 0);
    const paymentsToday = (state.customerPayments || [])
      .filter(p => isSameCalendarDay(parseDateRobust(p.date), todayDate))
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const expensesToday = (state.expenses || [])
      .filter(e => isSameCalendarDay(parseDateRobust(e.date), todayDate))
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    return {
      revenue,
      count,
      pieces,
      cashCollected: posPaidToday + paymentsToday,
      expensesToday
    };
  }, [state.transactions, state.customerPayments, state.expenses]);

  // Real-time analytics summary card data: Total Orders Today, Total Revenue This Week, Low Stock Alerts
  const realtimeAnalytics = useMemo(() => {
    const todayDate = new Date();
    const weekStart = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate());
    const daysSinceMonday = (todayDate.getDay() + 6) % 7;
    weekStart.setDate(weekStart.getDate() - daysSinceMonday);
    weekStart.setHours(0, 0, 0, 0);

    const todayEnd = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate(), 23, 59, 59, 999);

    let ordersTodayCount = 0;
    let unitsToday = 0;
    let revenueToday = 0;
    let pendingTodayCount = 0;

    let ordersThisWeekCount = 0;
    let revenueThisWeek = 0;
    let collectedThisWeek = 0;

    for (const txn of state.transactions || []) {
      const parsedDate = parseDateRobust(txn.date);
      if (!parsedDate) continue;

      if (isSameCalendarDay(parsedDate, todayDate)) {
        ordersTodayCount += 1;
        unitsToday += extractTxnUnits(txn);
        revenueToday += Number(txn.total) || 0;
        if (!txn.confirmed) pendingTodayCount += 1;
      }

      if (parsedDate >= weekStart && parsedDate <= todayEnd) {
        ordersThisWeekCount += 1;
        const txnTotal = Number(txn.total) || 0;
        revenueThisWeek += txnTotal;
        const txnPaid = txn.paid ? txnTotal : Math.min(txnTotal, paidByTxnMap.get(txn.id) || 0);
        collectedThisWeek += txnPaid;
      }
    }

    const lowStockProducts = (state.products || [])
      .map(p => {
        const stock = Number(p.stock ?? 0);
        const reorderLevel = Number(p.reorderLevel ?? 5);
        return {
          id: p.id,
          name: p.name,
          size: p.size || (Array.isArray(p.sizes) && p.sizes.length > 0 ? p.sizes[0] : ''),
          stock,
          reorderLevel,
          isOutOfStock: stock <= 0
        };
      })
      .filter(p => p.stock <= p.reorderLevel)
      .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));

    const outOfStockCount = lowStockProducts.filter(p => p.isOutOfStock).length;
    const lowOnlyCount = lowStockProducts.length - outOfStockCount;

    const fmtShortDate = (d: Date) =>
      d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

    return {
      ordersTodayCount,
      unitsToday,
      revenueToday,
      pendingTodayCount,
      ordersThisWeekCount,
      revenueThisWeek,
      collectedThisWeek,
      weekRangeLabel: `${fmtShortDate(weekStart)} – ${fmtShortDate(todayDate)}`,
      todayLabel: fmtShortDate(todayDate),
      totalCatalogProducts: (state.products || []).length,
      lowStockProducts,
      outOfStockCount,
      lowOnlyCount
    };
  }, [state.transactions, state.products, paidByTxnMap]);

  // Selected Calendar Day Breakdown (for Interactive Day Drill-Down)
  const selectedDayStats = useMemo(() => {
    const targetDate = new Date(currentYear, currentMonth, selectedCalendarDay);
    const dayTx = (state.transactions || []).filter(t => isSameCalendarDay(parseDateRobust(t.date), targetDate));
    const dayPay = (state.customerPayments || []).filter(p => isSameCalendarDay(parseDateRobust(p.date), targetDate));
    const dayExp = (state.expenses || []).filter(e => isSameCalendarDay(parseDateRobust(e.date), targetDate));

    const sales = dayTx.reduce((s, t) => s + (t.total || 0), 0);
    const units = dayTx.reduce((s, t) => s + extractTxnUnits(t), 0);
    const collected =
      dayTx.reduce((s, t) => s + (t.paid ? t.total || 0 : 0), 0) +
      dayPay.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const expenses = dayExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    return {
      dateLabel: targetDate.toLocaleDateString('en-GB', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      }),
      orderCount: dayTx.length,
      units,
      sales,
      collected,
      expenses,
      netFlow: collected - expenses
    };
  }, [state.transactions, state.customerPayments, state.expenses, currentYear, currentMonth, selectedCalendarDay]);

  // Precompute active days in current month for calendar dots
  const activeDaysSet = useMemo(() => {
    const set = new Set<number>();
    const check = (dateStr?: string) => {
      const d = parseDateRobust(dateStr);
      if (d && d.getFullYear() === currentYear && d.getMonth() === currentMonth) {
        set.add(d.getDate());
      }
    };
    (state.transactions || []).forEach(t => check(t.date));
    (state.expenses || []).forEach(e => check(e.date));
    (state.customerPayments || []).forEach(p => check(p.date));
    return set;
  }, [state.transactions, state.expenses, state.customerPayments, currentYear, currentMonth]);

  // Operational alerts: Pending Gate Passes, Urgent Inquiries, Low Steel Pipe Stock
  const operationsAlerts = useMemo(() => {
    const pendingPasses = (state.transactions || []).filter(t => !t.gatePass || !t.gatePassVerified);
    const urgentInquiries = (state.inquiries || []).filter(
      i => !i.resolved && (i.urgency === 'urgent' || i.urgency === 'high')
    );
    const lowStockPipes = (state.rawStock || []).filter(r => {
      const threshold = r.lowStockThreshold || r.reorderLevel || (r.unit === 'kg' ? 100 : 150);
      const current = r.unit === 'kg' ? (r.weight ?? 0) : (r.quantity ?? r.items ?? 0);
      return current <= threshold;
    });
    return {
      pendingPassesCount: pendingPasses.length,
      urgentInquiriesCount: urgentInquiries.length,
      lowStockPipesCount: lowStockPipes.length,
      hasAlerts: pendingPasses.length > 0 || urgentInquiries.length > 0 || lowStockPipes.length > 0
    };
  }, [state.transactions, state.inquiries, state.rawStock]);

  // Cheque payment issues (Overdue & Bounced)
  const chequeIssueSummary = useMemo(() => {
    const allCheques = extractAllCheques(state);
    const overdue = allCheques.filter(c => c.status === 'overdue');
    const bounced = allCheques.filter(c => c.status === 'bounced');
    const overdueAmount = overdue.reduce((sum, c) => sum + c.amount, 0);
    const bouncedAmount = bounced.reduce((sum, c) => sum + c.amount, 0);
    const urgentItems = [...bounced, ...[...overdue].sort((a, b) => a.daysRemaining - b.daysRemaining)].slice(0, 3);

    return {
      totalChequesCount: allCheques.length,
      overdueCount: overdue.length,
      overdueAmount,
      bouncedCount: bounced.length,
      bouncedAmount,
      totalIssueCount: overdue.length + bounced.length,
      totalIssueAmount: overdueAmount + bouncedAmount,
      urgentItems
    };
  }, [state]);

  // Batch Profitability Pulse Summary (links Overview with Batch Tracking Dashboard)
  const batchProfitPulse = useMemo(() => {
    const dataset = computeBatchProfitabilityDataset({
      transactions: state.transactions || [],
      products: state.products || [],
      rawSuppliers: state.rawSuppliers || [],
      rawStock: state.rawStock || [],
      expenses: state.expenses || [],
      productionProjects: state.productionProjects || []
    });
    const batches = Object.values(dataset.byBatchId);
    const totalValue = batches.reduce((s, b) => s + b.totalValue, 0);
    const totalRaw = batches.reduce((s, b) => s + b.rawMaterialCost, 0);
    const totalOverhead = batches.reduce((s, b) => s + b.productionOverhead, 0);
    const totalProfit = totalValue - totalRaw - totalOverhead;
    const avgMargin = totalValue > 0 ? (totalProfit / totalValue) * 100 : 0;
    const topBatches = [...batches].sort((a, b) => b.netProfit - a.netProfit).slice(0, 3);
    const lossBatchesCount = batches.filter(b => b.netProfit < 0).length;

    return {
      batchCount: batches.length,
      totalValue,
      totalRaw,
      totalOverhead,
      totalProfit,
      avgMargin,
      topBatches,
      lossBatchesCount
    };
  }, [state.transactions, state.products, state.rawSuppliers, state.rawStock, state.expenses, state.productionProjects]);

  // Raw Materials inventory summary
  const rawMaterialsSummary = useMemo(() => {
    const rawItems = state.rawStock || [];
    let pipeKg = 0;
    let fittingsCount = 0;
    rawItems.forEach(r => {
      if (r.unit === 'kg' || (r.name && r.name.toLowerCase().includes('pipe'))) {
        pipeKg += r.weight || 0;
      } else {
        fittingsCount += r.quantity || r.items || 0;
      }
    });
    return {
      pipeKg,
      fittingsCount,
      items: rawItems.slice(0, 4)
    };
  }, [state.rawStock]);

  // Finished down rods totals
  const finishedRodsTotals = useMemo(() => {
    let totalPieces = 0;
    let totalValue = 0;
    (state.products || []).forEach(p => {
      const qty = p.stock || 0;
      totalPieces += qty;
      totalValue += qty * (p.price || 0);
    });
    return { totalPieces, totalValue };
  }, [state.products]);

  // Date range bounds
  const dateRangeBounds = useMemo(() => {
    const refNow = new Date();
    refNow.setHours(23, 59, 59, 999);
    let start = new Date(refNow);
    let end = new Date(refNow);
    let labelEn = 'Last 30 Days';
    let labelUr = 'آخری ۳۰ دن';

    if (dateRangePreset === '30days') {
      start = new Date(refNow);
      start.setDate(refNow.getDate() - 29);
      start.setHours(0, 0, 0, 0);
    } else if (dateRangePreset === '7days') {
      start = new Date(refNow);
      start.setDate(refNow.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      labelEn = 'Last 7 Days';
      labelUr = 'آخری ۷ دن';
    } else if (dateRangePreset === 'thisMonth') {
      start = new Date(refNow.getFullYear(), refNow.getMonth(), 1, 0, 0, 0, 0);
      end = new Date(refNow.getFullYear(), refNow.getMonth() + 1, 0, 23, 59, 59, 999);
      labelEn = 'This Month';
      labelUr = 'موجودہ مہینہ';
    } else if (dateRangePreset === 'currentQuarter') {
      const qIndex = Math.floor(refNow.getMonth() / 3);
      start = new Date(refNow.getFullYear(), qIndex * 3, 1, 0, 0, 0, 0);
      end = new Date(refNow.getFullYear(), (qIndex + 1) * 3, 0, 23, 59, 59, 999);
      labelEn = `Current Quarter (Q${qIndex + 1} ${refNow.getFullYear()})`;
      labelUr = `موجودہ سہ ماہی (Q${qIndex + 1})`;
    } else if (dateRangePreset === 'lastQuarter') {
      const currentQ = Math.floor(refNow.getMonth() / 3);
      const prevQ = currentQ === 0 ? 3 : currentQ - 1;
      const year = currentQ === 0 ? refNow.getFullYear() - 1 : refNow.getFullYear();
      start = new Date(year, prevQ * 3, 1, 0, 0, 0, 0);
      end = new Date(year, (prevQ + 1) * 3, 0, 23, 59, 59, 999);
      labelEn = `Last Quarter (Q${prevQ + 1} ${year})`;
      labelUr = `گزشتہ سہ ماہی (Q${prevQ + 1})`;
    } else if (dateRangePreset === 'thisYear') {
      start = new Date(refNow.getFullYear(), 0, 1, 0, 0, 0, 0);
      end = new Date(refNow.getFullYear(), 11, 31, 23, 59, 59, 999);
      labelEn = `Current Year (${refNow.getFullYear()})`;
      labelUr = `موجودہ سال (${refNow.getFullYear()})`;
    } else if (dateRangePreset === 'custom') {
      if (customStartDate) {
        const parts = customStartDate.split('-').map(Number);
        start = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
      }
      if (customEndDate) {
        const parts = customEndDate.split('-').map(Number);
        end = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
      }
      labelEn = 'Custom Range';
      labelUr = 'مخصوص مدت';
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const dateSpanText = `${pad(start.getDate())}/${pad(start.getMonth() + 1)} – ${pad(end.getDate())}/${pad(end.getMonth() + 1)}/${end.getFullYear()}`;
    const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);

    return { start, end, labelEn, labelUr, dateSpanText, totalDays };
  }, [dateRangePreset, customStartDate, customEndDate]);

  // Build timeline chart data
  const chartData = useMemo(() => {
    const { start, end, totalDays } = dateRangeBounds;
    const days = [];
    const urduDays = ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'];
    const engDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const computeCollectedForTxns = (txns: Transaction[]) =>
      txns.reduce((sum, t) => {
        const paidVal = t.paid ? t.total || 0 : Math.min(t.total || 0, paidByTxnMap.get(t.id) || 0);
        return sum + paidVal;
      }, 0);

    if (totalDays <= 35) {
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const targetDate = new Date(d);
        const dayNum = targetDate.getDate();
        const monthNum = targetDate.getMonth() + 1;
        const dateKeyDMY = `${String(dayNum).padStart(2, '0')}/${String(monthNum).padStart(2, '0')}/${targetDate.getFullYear()}`;
        const dayOfWeek = targetDate.getDay();

        const dayTransactions = (state.transactions || []).filter(t =>
          isSameCalendarDay(parseDateRobust(t.date), targetDate)
        );
        const daySales = dayTransactions.reduce((sum, t) => sum + (t.total || 0), 0);
        const cashReceived = computeCollectedForTxns(dayTransactions);
        const creditReceivable = Math.max(0, daySales - cashReceived);
        const itemsCount = dayTransactions.reduce((sum, t) => sum + extractTxnUnits(t), 0);

        const dayExpenseItems = (state.expenses || []).filter(e =>
          isSameCalendarDay(parseDateRobust(e.date), targetDate)
        );
        const dayExpenses = dayExpenseItems.reduce((sum, e) => sum + (e.amount || 0), 0);
        const netProfit = daySales - dayExpenses;
        const marginPct = daySales > 0 ? Math.round((netProfit / daySales) * 100) : 0;

        days.push({
          date: dateKeyDMY,
          dayLabel: `${dayNum}/${monthNum}`,
          engDay: totalDays <= 8 ? engDays[dayOfWeek] : `${dayNum}/${monthNum}`,
          urduDay: totalDays <= 8 ? urduDays[dayOfWeek] : `${dayNum}`,
          sales: daySales,
          expenses: dayExpenses,
          netProfit,
          ordersCount: dayTransactions.length,
          itemsCount,
          cashReceived,
          creditReceivable,
          expenseCount: dayExpenseItems.length,
          marginPct
        });
      }
    } else {
      const bucketSpanDays = totalDays > 120 ? 14 : 7;
      let weekIndex = 1;
      for (let cur = new Date(start); cur <= end; ) {
        const wStart = new Date(cur);
        const wEnd = new Date(cur);
        wEnd.setDate(wEnd.getDate() + bucketSpanDays - 1);
        if (wEnd > end) wEnd.setTime(end.getTime());

        const bucketTx = (state.transactions || []).filter(t => {
          const td = parseDateRobust(t.date);
          return td ? td >= wStart && td <= wEnd : false;
        });
        const bucketExp = (state.expenses || []).filter(e => {
          const ed = parseDateRobust(e.date);
          return ed ? ed >= wStart && ed <= wEnd : false;
        });

        const sales = bucketTx.reduce((sum, t) => sum + (t.total || 0), 0);
        const expenses = bucketExp.reduce((sum, e) => sum + (e.amount || 0), 0);
        const netProfit = sales - expenses;
        const marginPct = sales > 0 ? Math.round((netProfit / sales) * 100) : 0;
        const cashReceived = computeCollectedForTxns(bucketTx);
        const creditReceivable = Math.max(0, sales - cashReceived);
        const itemsCount = bucketTx.reduce((sum, t) => sum + extractTxnUnits(t), 0);

        const pad = (n: number) => String(n).padStart(2, '0');
        const spanLabel = `${pad(wStart.getDate())}/${pad(wStart.getMonth() + 1)}–${pad(wEnd.getDate())}/${pad(wEnd.getMonth() + 1)}`;

        days.push({
          date: `${spanLabel} (${wStart.getFullYear()})`,
          dayLabel: spanLabel,
          engDay: `W${weekIndex}`,
          urduDay: `ہفتہ ${weekIndex}`,
          sales,
          expenses,
          netProfit,
          ordersCount: bucketTx.length,
          itemsCount,
          cashReceived,
          creditReceivable,
          expenseCount: bucketExp.length,
          marginPct
        });

        weekIndex++;
        cur.setDate(cur.getDate() + bucketSpanDays);
      }
    }

    const maxVal = Math.max(...days.map(d => Math.max(d.sales, d.expenses)), 1000);
    return {
      days,
      maxVal,
      totalSales: days.reduce((acc, d) => acc + d.sales, 0),
      totalExpenses: days.reduce((acc, d) => acc + d.expenses, 0),
      totalNet: days.reduce((acc, d) => acc + d.netProfit, 0)
    };
  }, [state.transactions, state.expenses, dateRangeBounds, paidByTxnMap]);

  // Monthly profit data
  const monthlyProfitData = useMemo(() => {
    const { start, end } = dateRangeBounds;
    const urduMonths = [
      'جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون',
      'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'
    ];
    const engMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    let monthStart = new Date(start.getFullYear(), start.getMonth(), 1);
    const monthEnd = new Date(end.getFullYear(), end.getMonth(), 1);
    const diffMonths =
      (monthEnd.getFullYear() - monthStart.getFullYear()) * 12 +
      (monthEnd.getMonth() - monthStart.getMonth()) +
      1;
    if (diffMonths <= 2) {
      monthStart = new Date(monthEnd.getFullYear(), monthEnd.getMonth() - 5, 1);
    }

    const months = [];
    for (let m = new Date(monthStart); m <= monthEnd; m.setMonth(m.getMonth() + 1)) {
      const targetYear = m.getFullYear();
      const targetMonth = m.getMonth();

      const monthTransactions = (state.transactions || []).filter(t => {
        const td = parseDateRobust(t.date);
        return td ? td.getFullYear() === targetYear && td.getMonth() === targetMonth : false;
      });
      const monthExpenseItems = (state.expenses || []).filter(e => {
        const ed = parseDateRobust(e.date);
        return ed ? ed.getFullYear() === targetYear && ed.getMonth() === targetMonth : false;
      });

      const monthSales = monthTransactions.reduce((sum, t) => sum + (t.total || 0), 0);
      const monthExpenses = monthExpenseItems.reduce((sum, e) => sum + (e.amount || 0), 0);
      const netProfit = monthSales - monthExpenses;
      const marginPct = monthSales > 0 ? Math.round((netProfit / monthSales) * 100) : 0;
      const shortYear = String(targetYear).slice(2);

      months.push({
        key: `${targetYear}-${targetMonth}`,
        monthLabel: `${engMonths[targetMonth]} '${shortYear}`,
        engMonth: engMonths[targetMonth],
        urduMonth: urduMonths[targetMonth],
        fullYear: targetYear,
        sales: monthSales,
        expenses: monthExpenses,
        netProfit,
        marginPct,
        ordersCount: monthTransactions.length,
        expenseCount: monthExpenseItems.length,
        isProfitable: netProfit >= 0
      });
    }

    const totalSales = months.reduce((acc, m) => acc + m.sales, 0);
    const totalExpenses = months.reduce((acc, m) => acc + m.expenses, 0);
    const totalNet = months.reduce((acc, m) => acc + m.netProfit, 0);
    const avgMonthlyProfit = Math.round(totalNet / (months.length || 1));
    const avgMargin = totalSales > 0 ? Math.round((totalNet / totalSales) * 100) : 0;
    const bestMonth = [...months].sort((a, b) => b.netProfit - a.netProfit)[0] || months[0];

    return {
      months,
      totalSales,
      totalExpenses,
      totalNet,
      avgMonthlyProfit,
      avgMargin,
      bestMonth
    };
  }, [state.transactions, state.expenses, dateRangeBounds]);

  // Monthly Overhead Expenses vs Sales Income & High-Spending Categories
  const overheadAnalytics = useMemo(() => {
    const engMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const nowRef = new Date();
    const txns = state.transactions || [];
    const exps = state.expenses || [];

    // Determine start & end calendar months based on chosen window
    let endMonthDate = new Date(nowRef.getFullYear(), nowRef.getMonth(), 1);
    let earliestMonthDate = new Date(endMonthDate.getFullYear(), endMonthDate.getMonth() - 5, 1);

    if (overheadWindow === '12m') {
      earliestMonthDate = new Date(endMonthDate.getFullYear(), endMonthDate.getMonth() - 11, 1);
    } else if (overheadWindow === 'all') {
      const allDates: Date[] = [];
      txns.forEach(t => {
        const d = parseDateRobust(t.date);
        if (d) allDates.push(new Date(d.getFullYear(), d.getMonth(), 1));
      });
      exps.forEach(e => {
        const d = parseDateRobust(e.date);
        if (d) allDates.push(new Date(d.getFullYear(), d.getMonth(), 1));
      });
      if (allDates.length > 0) {
        allDates.sort((a, b) => a.getTime() - b.getTime());
        earliestMonthDate = allDates[0];
        const maxRecordMonth = allDates[allDates.length - 1];
        if (maxRecordMonth > endMonthDate) endMonthDate = maxRecordMonth;
      }
      // Cap at 18 months max so bars remain crisp & legible
      const spanMonths =
        (endMonthDate.getFullYear() - earliestMonthDate.getFullYear()) * 12 +
        (endMonthDate.getMonth() - earliestMonthDate.getMonth()) +
        1;
      if (spanMonths > 18) {
        earliestMonthDate = new Date(endMonthDate.getFullYear(), endMonthDate.getMonth() - 17, 1);
      }
    }

    const monthlyMap = new Map<
      string,
      {
        key: string;
        monthLabel: string;
        salesIncome: number;
        overheadTotal: number;
        netIncome: number;
        overheadRatioPct: number;
        orderCount: number;
        expenseCount: number;
        byCategory: Map<string, number>;
      }
    >();

    for (
      let cursor = new Date(earliestMonthDate.getFullYear(), earliestMonthDate.getMonth(), 1);
      cursor <= endMonthDate;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
    ) {
      const y = cursor.getFullYear();
      const m = cursor.getMonth();
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      monthlyMap.set(key, {
        key,
        monthLabel: `${engMonths[m]} '${String(y).slice(2)}`,
        salesIncome: 0,
        overheadTotal: 0,
        netIncome: 0,
        overheadRatioPct: 0,
        orderCount: 0,
        expenseCount: 0,
        byCategory: new Map<string, number>()
      });
    }

    txns.forEach(t => {
      const d = parseDateRobust(t.date);
      if (!d) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const bucket = monthlyMap.get(key);
      if (!bucket) return;
      bucket.salesIncome += Number(t.total) || 0;
      bucket.orderCount += 1;
    });

    exps.forEach(e => {
      const d = parseDateRobust(e.date);
      if (!d) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const bucket = monthlyMap.get(key);
      if (!bucket) return;
      const amt = Number(e.amount) || 0;
      const cat = (e.category || 'Other').trim() || 'Other';
      bucket.overheadTotal += amt;
      bucket.expenseCount += 1;
      bucket.byCategory.set(cat, (bucket.byCategory.get(cat) || 0) + amt);
    });

    const months = Array.from(monthlyMap.values()).map(m => {
      const netIncome = m.salesIncome - m.overheadTotal;
      const overheadRatioPct = m.salesIncome > 0 ? Math.round((m.overheadTotal / m.salesIncome) * 100) : m.overheadTotal > 0 ? 100 : 0;
      const selectedCatAmount = selectedOverheadCategory ? m.byCategory.get(selectedOverheadCategory) || 0 : 0;
      return {
        ...m,
        netIncome,
        overheadRatioPct,
        selectedCatAmount
      };
    });

    // Aggregate category breakdown (filtered to a specific clicked month if active, else full window)
    const activeMonthBucket = selectedOverheadMonthKey
      ? months.find(m => m.key === selectedOverheadMonthKey) || null
      : null;

    const categoryAgg = new Map<
      string,
      { category: string; amount: number; count: number; peakMonth: string; peakAmount: number }
    >();

    const sourceMonths = activeMonthBucket ? [activeMonthBucket] : months;
    const periodSalesTotal = sourceMonths.reduce((s, m) => s + m.salesIncome, 0);
    const periodOverheadTotal = sourceMonths.reduce((s, m) => s + m.overheadTotal, 0);

    exps.forEach(e => {
      const d = parseDateRobust(e.date);
      if (!d) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (activeMonthBucket) {
        if (key !== activeMonthBucket.key) return;
      } else if (!monthlyMap.has(key)) {
        return;
      }
      const amt = Number(e.amount) || 0;
      const cat = (e.category || 'Other').trim() || 'Other';
      const monthLabel = monthlyMap.get(key)?.monthLabel || key;
      const existing = categoryAgg.get(cat) || {
        category: cat,
        amount: 0,
        count: 0,
        peakMonth: monthLabel,
        peakAmount: 0
      };
      existing.amount += amt;
      existing.count += 1;
      const monthCatSpend = monthlyMap.get(key)?.byCategory.get(cat) || 0;
      if (monthCatSpend >= existing.peakAmount) {
        existing.peakAmount = monthCatSpend;
        existing.peakMonth = monthLabel;
      }
      categoryAgg.set(cat, existing);
    });

    const rankedCategories = Array.from(categoryAgg.values())
      .sort((a, b) => b.amount - a.amount)
      .map((item, idx) => ({
        ...item,
        rank: idx + 1,
        shortName: item.category.length > 18 ? `${item.category.slice(0, 16)}…` : item.category,
        shareOfOverheadPct: periodOverheadTotal > 0 ? Math.round((item.amount / periodOverheadTotal) * 100) : 0,
        shareOfSalesPct: periodSalesTotal > 0 ? Number(((item.amount / periodSalesTotal) * 100).toFixed(1)) : 0
      }));

    const totalSalesWindow = months.reduce((s, m) => s + m.salesIncome, 0);
    const totalOverheadWindow = months.reduce((s, m) => s + m.overheadTotal, 0);
    const overallRatioPct =
      totalSalesWindow > 0 ? Number(((totalOverheadWindow / totalSalesWindow) * 100).toFixed(1)) : 0;
    const peakOverheadMonth =
      [...months].sort((a, b) => b.overheadTotal - a.overheadTotal)[0] || null;
    const topCategory = rankedCategories[0] || null;

    return {
      months,
      rankedCategories,
      chartCategories: rankedCategories.slice(0, 7),
      totalSalesWindow,
      totalOverheadWindow,
      netAfterOverheadWindow: totalSalesWindow - totalOverheadWindow,
      overallRatioPct,
      peakOverheadMonth,
      topCategory,
      activeMonthBucket,
      periodSalesTotal,
      periodOverheadTotal
    };
  }, [state.transactions, state.expenses, overheadWindow, selectedOverheadCategory, selectedOverheadMonthKey]);

  // Product mix
  const productMix = useMemo(() => {
    let ceilingStock = 0;
    let ceilingVal = 0;
    let pedestalStock = 0;
    let pedestalVal = 0;

    (state.products || []).forEach(p => {
      const isPedestal = (p.cat || p.name || '').toLowerCase().includes('pedestal');
      const qty = p.stock || 0;
      const price = p.price || 0;
      if (isPedestal) {
        pedestalStock += qty;
        pedestalVal += qty * price;
      } else {
        ceilingStock += qty;
        ceilingVal += qty * price;
      }
    });

    const totalStock = ceilingStock + pedestalStock;
    const ceilingPct = totalStock > 0 ? Math.round((ceilingStock / totalStock) * 100) : 50;
    const pedestalPct = totalStock > 0 ? 100 - ceilingPct : 50;

    return {
      ceilingStock,
      ceilingVal,
      ceilingPct,
      pedestalStock,
      pedestalVal,
      pedestalPct,
      totalStock
    };
  }, [state.products]);

  // Quick Modal Handlers
  const openQuickExpenseModal = () => {
    if (!onUpdateState) {
      onNavigate('expenses');
      return;
    }
    setExpDate(todayISO());
    setExpDesc('');
    setExpAmount('');
    setExpenseModalOpen(true);
  };

  const handleSaveQuickExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateState) return;
    const amt = parseFloat(expAmount);
    if (!expDesc.trim() || isNaN(amt) || amt <= 0) return;

    const newExpense: Expense = {
      id: generateId('exp'),
      date: expDate || todayISO(),
      category: expCategory,
      desc: expDesc.trim(),
      amount: amt,
      method: expMethod
    };

    onUpdateState({
      ...state,
      expenses: [newExpense, ...(state.expenses || [])]
    });
    setExpenseModalOpen(false);
    showToast(`Expense logged: ${expDesc.trim()} (${fmt(amt)})`);
  };

  const openQuickCollectModal = (factoryPrefill?: string) => {
    if (!onUpdateState) {
      onNavigate('transactions');
      return;
    }
    if (factoryPrefill) {
      setCollectTargetType('factory');
      setCollectFactoryName(factoryPrefill);
      const found = debtorAccounts.find(d => d.name === factoryPrefill);
      setCollectAmount(found && found.balance > 0 ? String(Math.round(found.balance)) : '');
    } else if (pendingOrders.length > 0) {
      setCollectTargetType('order');
      setCollectTxnId(pendingOrders[0].txn.id);
      setCollectAmount(String(Math.round(pendingOrders[0].remaining)));
    } else if (debtorAccounts.length > 0) {
      setCollectTargetType('factory');
      setCollectFactoryName(debtorAccounts[0].name);
      setCollectAmount(String(Math.round(debtorAccounts[0].balance)));
    } else {
      setCollectTargetType('factory');
      setCollectFactoryName(state.customerLedgers?.[0]?.name || '');
      setCollectAmount('');
    }
    setCollectDetail('');
    setCollectModalOpen(true);
  };

  const handleSaveQuickCollection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateState) return;
    const amt = parseFloat(collectAmount);
    if (isNaN(amt) || amt <= 0) return;

    const nowTime = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const todayStr = todayISO();

    if (collectTargetType === 'order' && collectTxnId) {
      const targetTxn = (state.transactions || []).find(t => t.id === collectTxnId);
      if (!targetTxn) return;

      const payment: CustomerPayment = {
        id: generateId('pay'),
        txnId: collectTxnId,
        amount: amt,
        date: todayStr,
        time: nowTime,
        method: collectMethod,
        detail: collectDetail.trim() || `${collectMethod} collection via Overview`
      };

      const updatedPayments = [...(state.customerPayments || []), payment];
      const totalPaidForTxn = updatedPayments
        .filter(p => p.txnId === collectTxnId)
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const isNowPaid = totalPaidForTxn >= (targetTxn.total || 0);

      const updatedLedgers = (state.customerLedgers || []).map(cl => {
        if (targetTxn.factory && cl.name === targetTxn.factory) {
          return {
            ...cl,
            entries: [
              ...cl.entries,
              {
                id: generateId('cledger'),
                date: todayStr,
                time: nowTime,
                desc: `Payment for Order #${collectTxnId} (${collectDetail.trim() || collectMethod})`,
                debit: 0,
                credit: amt,
                method: collectMethod
              }
            ]
          };
        }
        return cl;
      });

      onUpdateState({
        ...state,
        customerPayments: updatedPayments,
        transactions: (state.transactions || []).map(t =>
          t.id === collectTxnId ? { ...t, paid: isNowPaid } : t
        ),
        customerLedgers: updatedLedgers
      });
      setCollectModalOpen(false);
      showToast(`Collected ${fmt(amt)} for Order #${collectTxnId}`);
      return;
    }

    if (collectFactoryName) {
      const payment: CustomerPayment = {
        id: generateId('pay'),
        txnId: 'LEDGER',
        amount: amt,
        date: todayStr,
        time: nowTime,
        method: collectMethod,
        detail: `${collectFactoryName}${collectDetail.trim() ? ` · ${collectDetail.trim()}` : ''}`
      };

      let posted = false;
      const updatedCustomerLedgers = (state.customerLedgers || []).map(cl => {
        if (cl.name === collectFactoryName) {
          posted = true;
          return {
            ...cl,
            entries: [
              ...cl.entries,
              {
                id: generateId('cledger'),
                date: todayStr,
                time: nowTime,
                desc: `Payment Received (${collectDetail.trim() || collectMethod})`,
                debit: 0,
                credit: amt,
                method: collectMethod
              }
            ]
          };
        }
        return cl;
      });

      const updatedCustomLedgers = posted
        ? state.customLedgersList
        : (state.customLedgersList || []).map(cl => {
            if (cl.name === collectFactoryName) {
              return {
                ...cl,
                entries: [
                  ...cl.entries,
                  {
                    id: generateId('custl'),
                    date: todayStr,
                    time: nowTime,
                    desc: `Payment Received (${collectDetail.trim() || collectMethod})`,
                    debit: 0,
                    credit: amt,
                    method: collectMethod
                  }
                ]
              };
            }
            return cl;
          });

      onUpdateState({
        ...state,
        customerPayments: [...(state.customerPayments || []), payment],
        customerLedgers: updatedCustomerLedgers,
        customLedgersList: updatedCustomLedgers
      });
      setCollectModalOpen(false);
      showToast(`Posted ${fmt(amt)} credit to ${collectFactoryName}`);
    }
  };

  const scrollToSection = (sectionId: string) => {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openDailyDigestSms = () => {
    const message = formatDailyOwnerDigestSmsMessage({
      companyName: state.companyName || 'Falcon Rod Maker',
      date: todayISO(),
      todayRevenue: todayMetrics.revenue,
      todayOrders: todayMetrics.count,
      totalReceivables: fin.totalReceivables,
      debtorCount: debtorAccounts.length,
      chequeIssueCount: chequeIssueSummary.totalIssueCount,
      chequeIssueAmount: chequeIssueSummary.totalIssueAmount,
      pendingGatePasses: operationsAlerts.pendingPassesCount,
      topDebtors: debtorAccounts.slice(0, 3).map(d => ({ name: d.name, balance: d.balance }))
    });
    setOverviewSmsModal({
      title: 'Send Daily Owner Digest SMS',
      recipientName: 'Owner / Management',
      phone: '',
      ledgerCategory: 'overview',
      ledgerLabel: 'Daily Owner Digest',
      message
    });
  };

  const openDebtorReminderSms = (debtor: { name: string; balance: number; isCustom: boolean }) => {
    const factoryLedger = !debtor.isCustom
      ? (state.customerLedgers || []).find(cl => cl.name === debtor.name)
      : undefined;
    const customLedger = debtor.isCustom
      ? (state.customLedgersList || []).find(cl => cl.name === debtor.name)
      : undefined;

    const factoryDetails = computeCustomerLedgerDetails(factoryLedger?.entries || []);
    const customDebits = (customLedger?.entries || []).reduce((s, e) => s + (Number(e.debit) || 0), 0);
    const customCredits = (customLedger?.entries || []).reduce((s, e) => s + (Number(e.credit) || 0), 0);

    const resolvedPhone = resolveFactorySmsTarget(debtor.name, state.factories);
    const message = formatCustomerAccountSmsMessage({
      factoryName: debtor.name,
      totalDebits: debtor.isCustom ? customDebits : factoryDetails.totalDebits,
      totalCredits: debtor.isCustom ? customCredits : factoryDetails.totalCredits,
      netBalance: debtor.balance,
      ledgerEntries: factoryLedger?.entries || [],
      transactions: state.transactions || [],
      customerPayments: state.customerPayments || [],
      companyName: state.companyName || 'Falcon Rod Maker',
      mode: 'pending_orders'
    });

    setOverviewSmsModal({
      title: `Payment Reminder SMS — ${debtor.name}`,
      recipientName: debtor.name,
      phone: resolvedPhone.smsTarget || resolvedPhone.rawContact || '',
      ledgerCategory: debtor.isCustom ? 'custom_ledger' : 'factories',
      ledgerLabel: 'Overdue Receivable Reminder',
      message
    });
  };

  const renderBilingual = (en: string, ur: string, className = '', urClassName = '') => (
    <div className={`flex flex-col text-left min-w-0 ${className}`}>
      <span className="leading-tight truncate">{en}</span>
      <span className={`text-[10.5px] font-serif opacity-80 leading-tight -mt-0.5 truncate ${urClassName}`}>
        {ur}
      </span>
    </div>
  );

  return (
    <div className="space-y-5 max-w-full overflow-x-hidden pb-28">
      {/* Live Feedback Toast */}
      {quickToast && (
        <div className="fixed bottom-20 right-4 z-50 bg-emerald-600 text-white px-4 py-2.5 rounded-xl shadow-lg border border-emerald-400/50 flex items-center gap-2 text-xs font-mono font-bold">
          <CheckCircle2 size={15} />
          <span>{quickToast}</span>
        </div>
      )}

      {/* Header with Bilingual Brand & Action Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative group shrink-0 flex items-center justify-center p-1 rounded-2xl bg-amber-500/10 border border-amber-500/30 shadow-xs hover:border-amber-400 transition-all">
            <img
              src="/falcon-theme-rod-logo.svg"
              alt="Falcon Rod Maker"
              className="h-10 w-auto object-contain select-none rounded-xl"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h2 className="font-serif font-black text-xl sm:text-2xl text-[var(--text)] leading-tight">
                Business Overview
              </h2>
              <span className="font-serif text-base sm:text-lg font-bold text-[var(--yellow)]">
                کاروباری جائزہ
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-[var(--text-dim)] mt-0.5 flex items-center gap-2 flex-wrap">
              <span>Real-time Financial Analytics &amp; Workshop Control</span>
              <span className="opacity-40 hidden sm:inline">·</span>
              <span className="font-serif text-[11px] opacity-85 hidden sm:inline">
                براہِ راست مالیاتی تجزیہ اور ورکشاپ حسابات
              </span>
            </p>
          </div>
        </div>

        {/* Primary Header Ease-of-Use Actions */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 text-xs font-bold text-amber-700 dark:text-amber-300 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <TrendingUp size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <span>New Order</span>
          </button>
          <button
            type="button"
            onClick={() => openQuickCollectModal()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-bold text-emerald-700 dark:text-emerald-300 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Banknote size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>+ Collect</span>
          </button>
          <button
            type="button"
            onClick={openQuickExpenseModal}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-bold text-rose-700 dark:text-rose-300 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Receipt size={14} className="text-rose-600 dark:text-rose-400 shrink-0" />
            <span>+ Expense</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('batch_tracking')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Layers size={14} className="text-cyan-600 dark:text-cyan-400 shrink-0" />
            <span>Batches</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('investments')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/45 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-bold text-emerald-700 dark:text-emerald-300 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Landmark size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Investments</span>
          </button>
          {onOpenTaxReportModal && (
            <button
              type="button"
              onClick={onOpenTaxReportModal}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 text-xs font-bold text-amber-700 dark:text-amber-300 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Open Monthly Tax & GST Accounting Summary Report Exporter"
            >
              <Calculator size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <span>Tax & GST</span>
            </button>
          )}
          <button
            type="button"
            onClick={openDailyDigestSms}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-500/45 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-bold text-sky-700 dark:text-sky-300 transition cursor-pointer whitespace-nowrap shrink-0"
            title="Send Daily Business Digest via SMS or WhatsApp"
          >
            <Send size={14} className="text-sky-600 dark:text-sky-400 shrink-0" />
            <span>Daily Digest SMS</span>
          </button>
        </div>
      </div>

      {/* SECTION JUMP BAR (Fast access down long dashboard on Mobile & Desktop) */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 -mx-0.5 px-0.5 text-[11px] font-mono">
        <span className="text-[var(--text-dim)] uppercase tracking-wider font-bold text-[10px] mr-1 shrink-0">
          Jump to:
        </span>
        {[
          { id: 'overview-realtime-analytics', label: 'Live Analytics' },
          { id: 'overview-kpi-strip', label: 'Key Metrics' },
          { id: 'overview-charts-section', label: 'Sales & Profit Charts' },
          { id: 'overview-batch-pulse', label: 'Batch Profit Pulse' },
          { id: 'overview-bento-ledgers', label: 'Cash & Ledgers' },
          { id: 'returns-summary-widget-section', label: 'Returns' },
          { id: 'cheque-management-widget-section', label: 'Cheques' },
          { id: 'overview-debtors-activity', label: 'Debtors & Activity' }
        ].map(sec => (
          <button
            key={sec.id}
            type="button"
            onClick={() => scrollToSection(sec.id)}
            className="px-2.5 py-1 rounded-md bg-[var(--panel)] hover:bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text-dim)] hover:text-[var(--text)] transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            {sec.label}
          </button>
        ))}
      </div>

      {/* ========================================================================= */}
      {/* SECTION: WORKSHOP QUICK ACTIONS COMMAND BAR (CONFIGURABLE IN SETTINGS)    */}
      {/* ========================================================================= */}
      {(() => {
        const visibleQuickActions = OVERVIEW_QUICK_ACTIONS.filter(item =>
          isQuickActionVisible(state.visualSettings, item.id)
        );

        const getActionStyles = (accent: string) => {
          switch (accent) {
            case 'amber':
              return {
                cardHover: 'hover:bg-amber-500/10 hover:border-amber-500/40',
                iconBg: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
                titleHover: 'group-hover:text-amber-700 dark:group-hover:text-amber-300'
              };
            case 'indigo':
              return {
                cardHover: 'hover:bg-indigo-500/10 hover:border-indigo-500/40',
                iconBg: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
                titleHover: 'group-hover:text-indigo-700 dark:group-hover:text-indigo-300'
              };
            case 'cyan':
              return {
                cardHover: 'hover:bg-cyan-500/10 hover:border-cyan-500/40',
                iconBg: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
                titleHover: 'group-hover:text-cyan-700 dark:group-hover:text-cyan-300'
              };
            case 'emerald':
              return {
                cardHover: 'hover:bg-emerald-500/10 hover:border-emerald-500/40',
                iconBg: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
                titleHover: 'group-hover:text-emerald-700 dark:group-hover:text-emerald-300'
              };
            case 'rose':
              return {
                cardHover: 'hover:bg-rose-500/10 hover:border-rose-500/40',
                iconBg: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
                titleHover: 'group-hover:text-rose-700 dark:group-hover:text-rose-300'
              };
            case 'purple':
              return {
                cardHover: 'hover:bg-purple-500/10 hover:border-purple-500/40',
                iconBg: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
                titleHover: 'group-hover:text-purple-700 dark:group-hover:text-purple-300'
              };
            default:
              return {
                cardHover: 'hover:bg-sky-500/10 hover:border-sky-500/40',
                iconBg: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
                titleHover: 'group-hover:text-sky-700 dark:group-hover:text-sky-300'
              };
          }
        };

        const renderActionIcon = (id: OverviewQuickActionId) => {
          switch (id) {
            case 'book_order':
              return <PlusCircle size={15} />;
            case 'add_product':
              return <PackagePlus size={15} />;
            case 'record_payment':
              return <Banknote size={15} />;
            case 'generate_report':
              return <FileBarChart2 size={15} />;
            case 'gate_passes':
              return <Truck size={15} />;
            case 'inward_pipe':
              return <Boxes size={15} />;
            case 'daily_expense':
              return <Receipt size={15} />;
            case 'customer_khata':
              return <Layers size={15} />;
            case 'labour_wages':
              return <Users size={15} />;
            case 'batch_tracking':
              return <BarChart3 size={15} />;
            case 'investments':
              return <Landmark size={15} />;
            case 'sms_hub':
              return <MessageSquare size={15} />;
          }
        };

        const handleQuickActionTrigger = (id: OverviewQuickActionId) => {
          switch (id) {
            case 'book_order':
              onNavigate('sales');
              break;
            case 'add_product':
              onNavigate('products');
              break;
            case 'record_payment':
              openQuickCollectModal();
              break;
            case 'generate_report':
              openExportModal({
                title: 'Business Overview Financial Summary',
                headers: ['Metric', 'Category', 'Value'],
                rows: [
                  ['Today Revenue', 'Daily POS', fmt(todayMetrics.revenue)],
                  ['Today Cash Collected', 'Daily Cash', fmt(todayMetrics.cashCollected)],
                  ['Today Orders', 'Daily POS', `${todayMetrics.count} orders (${todayMetrics.pieces} pcs)`],
                  ['Monthly Sales Total', 'Revenue', fmt(fin.periodSalesTotal)],
                  ['Monthly Expenses', 'Expenditure', fmt(fin.periodExpensesTotal)],
                  ['Investments & Payback Deduction', 'Capital', fmt(fin.periodInvestmentDeductions)],
                  ['Net Profit / Balance', 'Summary', fmt(fin.periodNetProfit)],
                  ['Total Receivables Owed', 'Customer Khata', fmt(fin.totalReceivables)],
                  ['Finished Rods Inventory', 'Stock Value', `${fmt(finishedRodsTotals.totalValue)} (${finishedRodsTotals.totalPieces} pcs)`],
                  ['Raw Steel Pipe Stock', 'Raw Material', `${rawMaterialsSummary.pipeKg} kg`],
                  ['Batch Tracking Profit', 'Production', `${fmt(batchProfitPulse.totalProfit)} (${batchProfitPulse.avgMargin.toFixed(1)}%)`],
                  ['Pending Gate Passes', 'Dispatch', `${operationsAlerts.pendingPassesCount}`],
                  ['Overdue / Bounced Cheques', 'Audit', `${chequeIssueSummary.totalIssueCount} (${fmt(chequeIssueSummary.totalIssueAmount)})`]
                ],
                filename: `Overview_Report_${new Date().toISOString().slice(0, 10)}`,
                companyName: state.companyName || 'Falcon Rod Maker',
                subtitle: 'Real-Time Business Overview & Operations Summary',
                balanceFooterText: `Net Receivables: ${fmt(fin.totalReceivables)} · Inventory Valuation: ${fmt(finishedRodsTotals.totalValue)}`,
                defaultFormat: 'pdf'
              });
              break;
            case 'gate_passes':
              onNavigate('transactions');
              break;
            case 'inward_pipe':
              onNavigate('raw_material');
              break;
            case 'daily_expense':
              openQuickExpenseModal();
              break;
            case 'customer_khata':
              onNavigate('factories');
              break;
            case 'labour_wages':
              onNavigate('labour_ledger');
              break;
            case 'batch_tracking':
              onNavigate('batch_tracking');
              break;
            case 'investments':
              onNavigate('investments');
              break;
            case 'sms_hub':
              onNavigate('sms_hub');
              break;
          }
        };

        return (
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-2.5 text-[11px] font-mono text-[var(--text-dim)]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold uppercase tracking-wider text-[var(--text)] truncate">
                  Factory Floor Quick Actions (فوری کارروائی)
                </span>
                <span className="hidden md:inline opacity-75">· {visibleQuickActions.length} active</span>
              </div>
              <button
                type="button"
                onClick={() => (onConfigureQuickActions ? onConfigureQuickActions() : onNavigate('settings'))}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-[11px] font-sans font-semibold text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer shrink-0 whitespace-nowrap"
                title="Customize Quick Actions in Settings"
              >
                <SlidersHorizontal size={11} />
                <span>Configure</span>
              </button>
            </div>

            {visibleQuickActions.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                {visibleQuickActions.map(action => {
                  const st = getActionStyles(action.accent);
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => handleQuickActionTrigger(action.id)}
                      className={`flex items-center gap-2 p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-left transition group cursor-pointer min-w-0 ${st.cardHover}`}
                    >
                      <div
                        className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform ${st.iconBg}`}
                      >
                        {renderActionIcon(action.id)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className={`text-xs font-bold text-[var(--text)] truncate ${st.titleHover}`}>
                          {action.label}
                        </div>
                        <div className="font-serif text-[10px] text-[var(--text-dim)] truncate">
                          {action.urduLabel}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-dashed border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-dim)]">
                <span>All quick actions are hidden from the Overview dashboard.</span>
                <button
                  type="button"
                  onClick={() => (onConfigureQuickActions ? onConfigureQuickActions() : onNavigate('settings'))}
                  className="text-[var(--yellow)] font-semibold hover:underline cursor-pointer"
                >
                  Enable in Settings →
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* SECTION: ACTIONABLE OPERATIONS ALERT CAPSULE                             */}
      {/* ========================================================================= */}
      {operationsAlerts.hasAlerts && (
        <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-500 text-black flex items-center justify-center font-bold shrink-0">
                <AlertTriangle size={17} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-[var(--text)]">Workshop Attention Required</span>
                  <span className="font-serif text-xs font-bold text-amber-700 dark:text-amber-300">
                    (فوری توجہ طلب امور)
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-dim)] mt-0.5 flex-wrap">
                  {operationsAlerts.pendingPassesCount > 0 && (
                    <span className="text-amber-700 dark:text-amber-300 font-semibold">
                      {operationsAlerts.pendingPassesCount} orders awaiting Gate Pass dispatch
                    </span>
                  )}
                  {operationsAlerts.urgentInquiriesCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-rose-700 dark:text-rose-400 font-semibold">
                        {operationsAlerts.urgentInquiriesCount} urgent customer inquiry
                      </span>
                    </>
                  )}
                  {operationsAlerts.lowStockPipesCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-orange-700 dark:text-orange-400 font-semibold">
                        {operationsAlerts.lowStockPipesCount} raw material below reorder level
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {operationsAlerts.pendingPassesCount > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('transactions')}
                  className="px-3 py-1.5 rounded-lg bg-amber-400 text-black hover:bg-amber-300 text-xs font-bold font-mono transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileCheck size={13} />
                  <span>Attach Gate Pass ({operationsAlerts.pendingPassesCount})</span>
                </button>
              )}
              {operationsAlerts.urgentInquiriesCount > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('notifications')}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-bold font-mono transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ShieldAlert size={13} />
                  <span>View Inquiries</span>
                </button>
              )}
              {operationsAlerts.lowStockPipesCount > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('raw_material')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-bold font-mono transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Boxes size={13} />
                  <span>Restock Pipe</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION: CHEQUE PAYMENT ISSUES WATCH                                      */}
      {/* ========================================================================= */}
      <div
        id="overview-cheque-issues-widget"
        className={`rounded-xl border p-3.5 shadow-xs transition ${
          chequeIssueSummary.bouncedCount > 0
            ? 'bg-red-500/10 border-red-500/45'
            : chequeIssueSummary.overdueCount > 0
            ? 'bg-orange-500/10 border-orange-500/45'
            : 'bg-[var(--panel)] border-[var(--steel-line)]'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                chequeIssueSummary.bouncedCount > 0
                  ? 'bg-red-500/20 border-red-500/50 text-red-700 dark:text-red-300'
                  : chequeIssueSummary.overdueCount > 0
                  ? 'bg-orange-500/20 border-orange-500/50 text-orange-700 dark:text-orange-300'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {chequeIssueSummary.totalIssueCount > 0 ? <CreditCard size={19} /> : <CheckCircle2 size={19} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-sm sm:text-base text-[var(--text)]">
                  Cheque Payment Issues Monitor
                </h3>
                <span className="font-serif text-xs font-semibold text-amber-700 dark:text-amber-300">
                  چیک ادائیگی الرٹ
                </span>
                <span
                  className={`font-mono text-[11px] font-bold tabular-nums ${
                    chequeIssueSummary.totalIssueCount > 0
                      ? 'text-red-700 dark:text-red-300'
                      : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {chequeIssueSummary.totalIssueCount > 0
                    ? `· ${chequeIssueSummary.totalIssueCount} Issue${chequeIssueSummary.totalIssueCount === 1 ? '' : 's'} (${fmt(chequeIssueSummary.totalIssueAmount)})`
                    : '· All Clear'}
                </span>
              </div>
              <p className="text-[11px] font-mono text-[var(--text-dim)] mt-0.5">
                {chequeIssueSummary.totalIssueCount > 0
                  ? 'Overdue & dishonoured cheques tracked across all ledgers'
                  : `Tracking ${chequeIssueSummary.totalChequesCount} registered cheques — zero overdue or bounced`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('cheques')}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                chequeIssueSummary.overdueCount > 0
                  ? 'bg-orange-500/15 border-orange-500/55 hover:bg-orange-500/25 text-orange-800 dark:text-orange-200'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] hover:border-orange-500/40 text-[var(--text)]'
              }`}
            >
              <Clock
                size={15}
                className={
                  chequeIssueSummary.overdueCount > 0
                    ? 'text-orange-600 dark:text-orange-300 shrink-0'
                    : 'text-[var(--text-dim)] shrink-0'
                }
              />
              <div className="font-mono">
                <div className="text-[10px] uppercase tracking-wider opacity-85">
                  Overdue <span className="font-serif normal-case">(تاریخ گزیدہ)</span>
                </div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-base font-black">{chequeIssueSummary.overdueCount}</span>
                  <span className="text-[11px] opacity-85">{fmt(chequeIssueSummary.overdueAmount)}</span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('cheques')}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                chequeIssueSummary.bouncedCount > 0
                  ? 'bg-red-500/15 border-red-500/55 hover:bg-red-500/25 text-red-800 dark:text-red-200'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] hover:border-red-500/40 text-[var(--text)]'
              }`}
            >
              <XCircle
                size={15}
                className={
                  chequeIssueSummary.bouncedCount > 0
                    ? 'text-red-600 dark:text-red-300 shrink-0'
                    : 'text-[var(--text-dim)] shrink-0'
                }
              />
              <div className="font-mono">
                <div className="text-[10px] uppercase tracking-wider opacity-85">
                  Bounced <span className="font-serif normal-case">(باؤنس)</span>
                </div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-base font-black">{chequeIssueSummary.bouncedCount}</span>
                  <span className="text-[11px] opacity-85">{fmt(chequeIssueSummary.bouncedAmount)}</span>
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 font-mono text-xs">
              {chequeIssueSummary.totalIssueCount > 0 && (
                <button
                  type="button"
                  onClick={() => scrollToSection('cheque-management-widget-section')}
                  className="px-2.5 py-2 rounded-xl bg-[var(--panel-raised)] hover:border-[var(--yellow)] border border-[var(--steel-line)] text-[var(--text)] font-bold transition cursor-pointer whitespace-nowrap"
                >
                  Reconcile ↓
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('cheques')}
                className="flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold transition cursor-pointer whitespace-nowrap"
              >
                <span>Cheques</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>

        {chequeIssueSummary.urgentItems.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-[var(--steel-line)]/60 flex items-center gap-2 flex-wrap text-[11px] font-mono">
            <span className="text-[var(--text-dim)] font-semibold uppercase tracking-wider text-[10px]">Flagged:</span>
            {chequeIssueSummary.urgentItems.map(ch => {
              const isBounced = ch.status === 'bounced';
              return (
                <button
                  key={`ov_issue_${ch.id}`}
                  type="button"
                  onClick={() => {
                    if (ch.customerLedgerName) onOpenCustomerLedger(ch.customerLedgerName);
                    else onNavigate('cheques');
                  }}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border transition cursor-pointer ${
                    isBounced
                      ? 'bg-red-500/15 border-red-500/50 text-red-800 dark:text-red-200 hover:bg-red-500/25'
                      : 'bg-orange-500/15 border-orange-500/50 text-orange-800 dark:text-orange-200 hover:bg-orange-500/25'
                  }`}
                >
                  <span className="font-bold">#{ch.chequeNo}</span>
                  <span className="opacity-85 truncate max-w-[130px]">{ch.payerParty}</span>
                  <span className="font-bold tabular-nums">{fmt(ch.amount)}</span>
                  <span className="uppercase text-[9px] font-bold">
                    · {isBounced ? 'Bounced' : `${Math.abs(ch.daysRemaining)}d Overdue`}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SECTION: REAL-TIME ANALYTICS SUMMARY CARD                                 */}
      {/* ========================================================================= */}
      <section
        id="overview-realtime-analytics"
        className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-xs overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 bg-[var(--panel-raised)]/50">
          <div className="flex items-center gap-2 min-w-0">
            <Activity size={15} className="text-[var(--yellow)] shrink-0" />
            <h3 className="font-sans font-bold text-sm text-[var(--text)] truncate">
              {language === 'ur' ? 'براہِ راست کاروباری خلاصہ' : 'Real-Time Analytics Summary'}
            </h3>
          </div>
          <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
            <span>{realtimeAnalytics.todayLabel}</span>
            <span aria-hidden="true"> · </span>
            <span>Week: {realtimeAnalytics.weekRangeLabel}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--steel-line)]/80">
          {/* Metric 1: Total Orders Today */}
          <div className="p-4 flex flex-col justify-between gap-3 min-w-0">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-dim)]">
                <span className="font-semibold text-[var(--text)]">Total Orders Today</span>
                <span className="font-serif text-[11px] opacity-85 shrink-0">آج کے آرڈرز</span>
              </div>
              <div className="text-2xl sm:text-3xl font-mono font-bold text-[var(--text)] tabular-nums leading-tight">
                {realtimeAnalytics.ordersTodayCount}
              </div>
              <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>{realtimeAnalytics.unitsToday.toLocaleString()} pcs</span>
                <span aria-hidden="true">·</span>
                <span>{fmt(realtimeAnalytics.revenueToday)} billed</span>
                {realtimeAnalytics.pendingTodayCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 dark:text-amber-300 font-semibold">
                      {realtimeAnalytics.pendingTodayCount} pending
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="inline-flex items-center gap-1 text-xs font-mono font-bold text-amber-700 dark:text-[var(--yellow)] hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Open Orders</span>
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Metric 2: Total Revenue This Week */}
          <div className="p-4 flex flex-col justify-between gap-3 min-w-0">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-dim)]">
                <span className="font-semibold text-[var(--text)]">Total Revenue This Week</span>
                <span className="font-serif text-[11px] opacity-85 shrink-0">اس ہفتے کی آمدنی</span>
              </div>
              <div className="text-2xl sm:text-3xl font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums leading-tight truncate">
                {fmt(realtimeAnalytics.revenueThisWeek)}
              </div>
              <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>
                  {realtimeAnalytics.ordersThisWeekCount}{' '}
                  {realtimeAnalytics.ordersThisWeekCount === 1 ? 'order' : 'orders'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {fmt(realtimeAnalytics.collectedThisWeek)} collected
                </span>
              </div>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => scrollToSection('overview-charts-section')}
                className="inline-flex items-center gap-1 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Revenue Breakdown</span>
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Metric 3: Low Stock Alerts */}
          <div className="p-4 flex flex-col justify-between gap-3 min-w-0">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-dim)]">
                <span className="font-semibold text-[var(--text)]">Low Stock Alerts</span>
                <span className="font-serif text-[11px] opacity-85 shrink-0">کم اسٹاک الرٹ</span>
              </div>
              <div
                className={`text-2xl sm:text-3xl font-mono font-bold tabular-nums leading-tight ${
                  realtimeAnalytics.outOfStockCount > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : realtimeAnalytics.lowStockProducts.length > 0
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {realtimeAnalytics.lowStockProducts.length}
              </div>

              {realtimeAnalytics.lowStockProducts.length === 0 ? (
                <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                  All {realtimeAnalytics.totalCatalogProducts} catalog products above reorder level
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    {realtimeAnalytics.outOfStockCount > 0 && (
                      <span className="text-rose-700 dark:text-rose-400 font-semibold">
                        {realtimeAnalytics.outOfStockCount} out of stock
                      </span>
                    )}
                    {realtimeAnalytics.outOfStockCount > 0 && realtimeAnalytics.lowOnlyCount > 0 && (
                      <span aria-hidden="true">·</span>
                    )}
                    {realtimeAnalytics.lowOnlyCount > 0 && (
                      <span className="text-amber-700 dark:text-amber-300 font-semibold">
                        {realtimeAnalytics.lowOnlyCount} low stock
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-dim)] truncate tabular-nums">
                    {realtimeAnalytics.lowStockProducts
                      .slice(0, 2)
                      .map(item => `${item.name} (${item.stock}/${item.reorderLevel})`)
                      .join(' · ')}
                    {realtimeAnalytics.lowStockProducts.length > 2
                      ? ` · +${realtimeAnalytics.lowStockProducts.length - 2} more`
                      : ''}
                  </div>
                </div>
              )}
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onNavigate('products')}
                className={`inline-flex items-center gap-1 text-xs font-mono font-bold hover:underline cursor-pointer whitespace-nowrap shrink-0 ${
                  realtimeAnalytics.lowStockProducts.length > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <span>{realtimeAnalytics.lowStockProducts.length > 0 ? 'Inspect Low Stock' : 'View Products'}</span>
                <ArrowRight size={12} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* SECTION: INVESTMENTS & CAPITAL PAYBACK SUMMARY STRIP                       */}
      {/* ========================================================================= */}
      <section className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Landmark size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-sm sm:text-base text-[var(--text)]">
                  Investments &amp; Capital Paybacks
                </h3>
                <span className="font-serif text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  سرمایہ کاری و منافع کٹوتی
                </span>
              </div>
              <p className="text-[11px] font-mono text-[var(--text-dim)] truncate">
                {investmentPortfolio.totalInvestors} investors · Subtracted directly from Net Profit on investment &amp; payback
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-5 font-mono tabular-nums">
            <div className="text-left sm:text-right">
              <div className="text-[10px] text-[var(--text-dim)]">Pooled Capital</div>
              <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                {fmt(investmentPortfolio.totalInvestedCapital)}
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-[10px] text-[var(--text-dim)]">Paid Back</div>
              <div className="text-xs font-bold text-amber-600 dark:text-amber-400">
                {fmt(investmentPortfolio.totalPaidBackCombined)}
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-[10px] text-[var(--text-dim)]">Principal Due</div>
              <div className="text-xs font-bold text-[var(--text)]">
                {fmt(investmentPortfolio.totalRemainingOwed)}
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-[10px] text-[var(--text-dim)]">Profit Due</div>
              <div className="text-xs font-bold text-sky-600 dark:text-sky-400">
                {fmt(investmentPortfolio.totalRemainingProfitPayableAll)}
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-[10px] text-[var(--text-dim)]">Profit Deducted</div>
              <div className="text-xs font-bold text-rose-600 dark:text-rose-400">
                -{fmt(fin.periodInvestmentDeductions)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('investments')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--yellow)] hover:opacity-90 text-black font-sans text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Manage Partners</span>
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* SECTION: 5-PILLAR EXECUTIVE HEARTBEAT STRIP                               */}
      {/* ========================================================================= */}
      <div id="overview-kpi-strip" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* KPI 1: Today's Orders & Revenue */}
        <div
          onClick={() => onNavigate('transactions')}
          className="bg-[var(--panel)] border border-[var(--steel-line)] hover:border-amber-500/40 rounded-xl p-3.5 shadow-xs flex flex-col justify-between cursor-pointer transition group min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-[var(--text-dim)]">
            <span className="font-semibold truncate">Today&apos;s Sales</span>
            <span className="font-serif text-amber-700 dark:text-amber-300 shrink-0">آج کی سیلز</span>
          </div>
          <div className="my-1.5 min-w-0">
            <div className="text-lg font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums truncate">
              {fmt(todayMetrics.revenue)}
            </div>
            <div className="text-[11px] font-mono text-[var(--text-dim)] mt-0.5 tabular-nums truncate">
              {todayMetrics.count} bills · {todayMetrics.pieces.toLocaleString()} pcs
            </div>
          </div>
          <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 pt-1 border-t border-[var(--steel-line)]/50 flex items-center justify-between gap-1">
            <span className="truncate">Recv: {fmt(todayMetrics.cashCollected)}</span>
            <span className="shrink-0">Exp: {fmt(todayMetrics.expensesToday)}</span>
          </div>
        </div>

        {/* KPI 2: Cash In Hand */}
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 shadow-xs flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-[var(--text-dim)]">
            <span className="font-semibold truncate">Cash In Drawer</span>
            <span className="font-serif text-emerald-700 dark:text-emerald-400 shrink-0">تجوری نقد</span>
          </div>
          <div className="my-1.5 min-w-0">
            <div
              className={`text-lg font-mono font-bold tabular-nums truncate ${
                fin.cashInHand >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmt(fin.cashInHand)}
            </div>
            <div className="text-[10.5px] font-mono text-[var(--text-dim)] mt-0.5 tabular-nums truncate">
              +{fmt(fin.cashInflow)} / -{fmt(fin.cashOutflow)}
            </div>
          </div>
          <div className="text-[10px] font-mono text-[var(--text-dim)] pt-1 border-t border-[var(--steel-line)]/50 flex items-center justify-between">
            <span>Liquid Cash</span>
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Tijori</span>
          </div>
        </div>

        {/* KPI 3: Market Receivables */}
        <div
          onClick={() => onNavigate('factories')}
          className="bg-[var(--panel)] border border-[var(--steel-line)] hover:border-amber-500/40 rounded-xl p-3.5 shadow-xs flex flex-col justify-between cursor-pointer transition group min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-[var(--text-dim)]">
            <span className="font-semibold group-hover:text-amber-700 dark:group-hover:text-amber-300 transition-colors truncate">
              Receivables
            </span>
            <span className="font-serif text-rose-700 dark:text-rose-400 shrink-0">مارکیٹ بقایا</span>
          </div>
          <div className="my-1.5 min-w-0">
            <div className="text-lg font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums truncate">
              {fmt(fin.totalReceivables)}
            </div>
            <div className="text-[11px] font-mono text-[var(--text-dim)] mt-0.5 tabular-nums truncate">
              {debtorAccounts.length} active customer accounts
            </div>
          </div>
          <div className="text-[10px] font-mono text-amber-700 dark:text-amber-300 pt-1 border-t border-[var(--steel-line)]/50 flex items-center justify-between">
            <span>View All Khata</span>
            <ArrowRight size={11} className="group-hover:translate-x-0.5 transition-transform" />
          </div>
        </div>

        {/* KPI 4: Steel Pipe Raw Materials */}
        <div
          onClick={() => onNavigate('raw_material')}
          className="bg-[var(--panel)] border border-[var(--steel-line)] hover:border-emerald-500/40 rounded-xl p-3.5 shadow-xs flex flex-col justify-between cursor-pointer transition group min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-[var(--text-dim)]">
            <span className="font-semibold group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors truncate">
              Steel Pipe Stock
            </span>
            <span className="font-serif text-teal-700 dark:text-teal-300 shrink-0">خام لوہا پائپ</span>
          </div>
          <div className="my-1.5 min-w-0">
            <div className="text-lg font-mono font-bold text-teal-600 dark:text-teal-400 tabular-nums truncate">
              {rawMaterialsSummary.pipeKg.toLocaleString()} kg
            </div>
            <div className="text-[11px] font-mono text-[var(--text-dim)] mt-0.5 tabular-nums truncate">
              +{rawMaterialsSummary.fittingsCount.toLocaleString()} fittings
            </div>
          </div>
          <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 pt-1 border-t border-[var(--steel-line)]/50 flex items-center justify-between gap-1">
            <span className="truncate">Value: {fmt(fin.rawStockValue)}</span>
            <ArrowRight size={11} className="group-hover:translate-x-0.5 transition-transform shrink-0" />
          </div>
        </div>

        {/* KPI 5: Finished Down Rods Stock */}
        <div
          onClick={() => onNavigate('products')}
          className="bg-[var(--panel)] border border-[var(--steel-line)] hover:border-sky-500/40 rounded-xl p-3.5 shadow-xs flex flex-col justify-between cursor-pointer transition group col-span-2 sm:col-span-1 min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-[var(--text-dim)]">
            <span className="font-semibold group-hover:text-sky-700 dark:group-hover:text-sky-300 transition-colors truncate">
              Ready Down Rods
            </span>
            <span className="font-serif text-sky-700 dark:text-sky-300 shrink-0">تیار راڈز</span>
          </div>
          <div className="my-1.5 min-w-0">
            <div className="text-lg font-mono font-bold text-sky-600 dark:text-sky-400 tabular-nums truncate">
              {finishedRodsTotals.totalPieces.toLocaleString()} Pcs
            </div>
            <div className="text-[11px] font-mono text-[var(--text-dim)] mt-0.5 tabular-nums truncate">
              Valued at {fmt(finishedRodsTotals.totalValue)}
            </div>
          </div>
          <div className="text-[10px] font-mono text-sky-700 dark:text-sky-300 pt-1 border-t border-[var(--steel-line)]/50 flex items-center justify-between">
            <span>Products Catalog</span>
            <ArrowRight size={11} className="group-hover:translate-x-0.5 transition-transform" />
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* FULL-WIDTH INTERACTIVE DATE & DAY ACTIVITY INSPECTOR BAR                  */}
      {/* ========================================================================= */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3.5 shadow-xs">
        <div
          onClick={() => setCalendarExpanded(!calendarExpanded)}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Calendar size={17} />
            </div>
            <div>
              <div className="font-mono font-bold text-base sm:text-lg text-[var(--text)] leading-tight">
                {now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
              </div>
              <div className="font-mono text-xs text-[var(--yellow)] font-semibold flex items-center gap-2">
                <span>{now.toLocaleDateString('en-GB', { weekday: 'long' })}</span>
                <span className="font-serif font-normal text-amber-700 dark:text-amber-300">
                  {['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'][now.getDay()]}
                </span>
              </div>
            </div>
          </div>

          {/* Quick Day Activity Summary + Toggle */}
          <div className="flex items-center justify-between sm:justify-end gap-4 flex-wrap">
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[var(--text-dim)]">
              <span>
                Today Orders: <strong className="text-[var(--text)]">{todayMetrics.count}</strong>
              </span>
              <span>·</span>
              <span>
                Collected: <strong className="text-emerald-600 dark:text-emerald-400">{fmt(todayMetrics.cashCollected)}</strong>
              </span>
              <span className="hidden md:inline">·</span>
              <span className="hidden md:inline">
                Expenses: <strong className="text-rose-600 dark:text-rose-400">{fmt(todayMetrics.expensesToday)}</strong>
              </span>
            </div>
            <div className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1 font-mono font-bold whitespace-nowrap">
              <span>{calendarExpanded ? 'Hide Day Calendar' : 'Inspect Any Day'}</span>
              {calendarExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </div>
          </div>
        </div>

        {calendarExpanded && (
          <div className="mt-4 pt-4 border-t border-[var(--steel-line)] grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
            {/* Month Grid */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-mono font-bold text-[var(--yellow)] uppercase tracking-wider">
                  {now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
                </div>
                <span className="font-serif text-xs text-amber-700 dark:text-amber-300">
                  تاریخ منتخب کریں (Tap any day)
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center font-mono">
                {[
                  { en: 'M', ur: 'پ' },
                  { en: 'T', ur: 'م' },
                  { en: 'W', ur: 'ب' },
                  { en: 'T', ur: 'ج' },
                  { en: 'F', ur: 'ج' },
                  { en: 'S', ur: 'ہ' },
                  { en: 'S', ur: 'ا' }
                ].map((d, idx) => (
                  <div key={idx} className="text-[10px] text-[var(--text-dim)] py-0.5 font-bold flex flex-col items-center">
                    <span>{d.en}</span>
                    <span className="font-serif text-[9px] opacity-70 -mt-0.5">{d.ur}</span>
                  </div>
                ))}
                {Array.from({ length: firstDow }).map((_, i) => (
                  <div key={`blank_${i}`} />
                ))}
                {Array.from({ length: daysInMonth }).map((_, i) => {
                  const dayNum = i + 1;
                  const isToday = dayNum === today;
                  const isSelected = dayNum === selectedCalendarDay;
                  const hasActivity = activeDaysSet.has(dayNum);
                  return (
                    <button
                      key={dayNum}
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        setSelectedCalendarDay(dayNum);
                      }}
                      className={`relative py-1.5 text-xs rounded-md transition cursor-pointer tabular-nums ${
                        isSelected
                          ? 'bg-[var(--yellow)] text-black font-black shadow-xs'
                          : isToday
                          ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold border border-amber-500/40'
                          : 'text-[var(--text)] hover:bg-[var(--panel-raised)]'
                      }`}
                    >
                      {dayNum}
                      {hasActivity && (
                        <span
                          className={`block mx-auto mt-0.5 w-1 h-1 rounded-full ${
                            isSelected ? 'bg-black' : 'bg-emerald-500'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Drill-down Panel */}
            <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3.5 space-y-3 font-mono">
              <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-2">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                    Selected Day Activity
                  </div>
                  <div className="text-sm font-bold text-[var(--text)]">{selectedDayStats.dateLabel}</div>
                </div>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    setSelectedCalendarDay(today);
                  }}
                  className="px-2 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] font-bold text-amber-700 dark:text-amber-300 hover:border-[var(--yellow)] cursor-pointer"
                >
                  Jump to Today
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums">
                <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                  <div className="text-[10px] text-[var(--text-dim)]">Orders &amp; Units</div>
                  <div className="font-bold text-sm text-[var(--text)] mt-0.5">
                    {selectedDayStats.orderCount} orders · {selectedDayStats.units.toLocaleString()} pcs
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                  <div className="text-[10px] text-[var(--text-dim)]">Booked Sales</div>
                  <div className="font-bold text-sm text-amber-600 dark:text-amber-400 mt-0.5">
                    {fmt(selectedDayStats.sales)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                  <div className="text-[10px] text-[var(--text-dim)]">Cash &amp; Receipts</div>
                  <div className="font-bold text-sm text-emerald-600 dark:text-emerald-400 mt-0.5">
                    +{fmt(selectedDayStats.collected)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                  <div className="text-[10px] text-[var(--text-dim)]">Daily Expenses</div>
                  <div className="font-bold text-sm text-rose-600 dark:text-rose-400 mt-0.5">
                    -{fmt(selectedDayStats.expenses)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--steel-line)] text-xs tabular-nums">
                <span className="text-[var(--text-dim)] font-semibold">Net Cash Closing (Day):</span>
                <span
                  className={`font-black text-sm ${
                    selectedDayStats.netFlow >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {selectedDayStats.netFlow >= 0 ? '+' : '-'}
                  {fmt(Math.abs(selectedDayStats.netFlow))}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SECTION: BILINGUAL INTERACTIVE CHARTS & PRODUCT MIX                       */}
      {/* ========================================================================= */}
      <div id="overview-charts-section" className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 shadow-xs flex flex-col justify-between min-w-0">
          <div>
            {/* Chart Header & Toggle */}
            <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold border shrink-0 transition-colors ${
                    chartMetricView === 'weekly_sales'
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                      : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                  }`}
                >
                  {chartMetricView === 'weekly_sales' ? <BarChart3 size={18} /> : <TrendingUp size={18} />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <h3 className="font-serif font-bold text-base text-[var(--text)]">
                      {chartMetricView === 'weekly_sales' ? 'Sales vs Expenses Trend' : 'Monthly Profit Analysis'}
                    </h3>
                    <span
                      className={`font-serif text-sm font-semibold ${
                        chartMetricView === 'weekly_sales'
                          ? 'text-[var(--yellow)]'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {chartMetricView === 'weekly_sales' ? 'سیلز و اخراجات کا رجحان' : 'ماہانہ منافع اور مارجن'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-dim)] font-mono">
                    {chartMetricView === 'weekly_sales'
                      ? 'Comparative revenue vs workshop operational expenses'
                      : 'Monthly net profit, gross sales, and margin trend'}
                  </p>
                </div>
              </div>

              {/* Clean Segmented Toggle Switch */}
              <div className="flex items-center gap-1 p-1 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setChartMetricView('weekly_sales');
                    setActiveChartBar(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold transition cursor-pointer whitespace-nowrap ${
                    chartMetricView === 'weekly_sales'
                      ? 'bg-amber-400 text-black shadow-xs'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  <BarChart3 size={13} />
                  <span>Sales Trend</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChartMetricView('monthly_profit');
                    setActiveChartBar(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold transition cursor-pointer whitespace-nowrap ${
                    chartMetricView === 'monthly_profit'
                      ? 'bg-emerald-500 text-black shadow-xs'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  <TrendingUp size={13} />
                  <span>Monthly Profit</span>
                </button>
              </div>
            </div>

            {/* DATE RANGE PICKER (Mobile Horizontal Scroll Strip) */}
            <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3 mb-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-mono">
                  <Calendar size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="font-bold text-[var(--text)]">{dateRangeBounds.labelEn}</span>
                  <span className="text-[var(--text-dim)]">
                    · {dateRangeBounds.dateSpanText} ({dateRangeBounds.totalDays}d)
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5">
                {[
                  { id: '30days', labelEn: '30 Days' },
                  { id: '7days', labelEn: '7 Days' },
                  { id: 'thisMonth', labelEn: 'This Month' },
                  { id: 'currentQuarter', labelEn: 'This Quarter' },
                  { id: 'lastQuarter', labelEn: 'Last Quarter' },
                  { id: 'thisYear', labelEn: 'This Year' },
                  { id: 'custom', labelEn: 'Custom' }
                ].map(preset => {
                  const isActive = dateRangePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setDateRangePreset(preset.id as DateRangePreset);
                        setActiveChartBar(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-mono transition cursor-pointer border whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-amber-400 text-black border-amber-400 font-black shadow-xs'
                          : 'bg-[var(--panel)] text-[var(--text-dim)] hover:text-[var(--text)] border-[var(--steel-line)]'
                      }`}
                    >
                      {preset.labelEn}
                    </button>
                  );
                })}
              </div>

              {dateRangePreset === 'custom' && (
                <div className="pt-2 border-t border-[var(--steel-line)] flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="flex items-center gap-1.5 text-[var(--text-dim)]">
                      <span>From:</span>
                      <input
                        type="date"
                        value={customStartDate}
                        onChange={e => setCustomStartDate(e.target.value)}
                        className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-md px-2 py-1 text-[var(--text)] font-mono focus:border-[var(--yellow)] focus:outline-none"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[var(--text-dim)]">
                      <span>To:</span>
                      <input
                        type="date"
                        value={customEndDate}
                        onChange={e => setCustomEndDate(e.target.value)}
                        className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-md px-2 py-1 text-[var(--text)] font-mono focus:border-[var(--yellow)] focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Dynamic Legend & Totals */}
            <div className="flex items-center justify-between flex-wrap gap-3 py-2 px-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] mb-4 text-xs font-mono">
              {chartMetricView === 'weekly_sales' ? (
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs bg-amber-400 shrink-0" />
                    <span className="font-semibold text-amber-700 dark:text-amber-300">Sales Turnover</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs bg-rose-500 shrink-0" />
                    <span className="font-semibold text-rose-700 dark:text-rose-300">Expenses</span>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs bg-emerald-400 shrink-0" />
                    <span className="font-bold text-emerald-700 dark:text-emerald-300">Net Profit</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-xs bg-amber-400 shrink-0" />
                    <span className="font-semibold text-amber-700 dark:text-amber-300">Gross Sales</span>
                  </div>
                </div>
              )}

              <div className="text-[11px] font-bold text-[var(--text-dim)] tabular-nums">
                {chartMetricView === 'weekly_sales' ? (
                  <>
                    Net Flow:{' '}
                    <span
                      className={
                        chartData.totalNet >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {chartData.totalNet >= 0 ? '+' : ''}
                      {fmt(chartData.totalNet)}
                    </span>
                  </>
                ) : (
                  <>
                    Period Profit:{' '}
                    <span
                      className={
                        monthlyProfitData.totalNet >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {monthlyProfitData.totalNet >= 0 ? '+' : ''}
                      {fmt(monthlyProfitData.totalNet)}
                    </span>{' '}
                    <span className="text-[var(--text-dim)] font-normal">({monthlyProfitData.avgMargin}% margin)</span>
                  </>
                )}
              </div>
            </div>

            {/* Interactive Recharts Container */}
            <div className="relative pt-2 pb-1 w-full min-h-[250px]">
              <ResponsiveContainer
                key={`resp-container-${chartMetricView}-${dateRangePreset}-${dateRangeBounds.dateSpanText}`}
                width="100%"
                height={250}
              >
                {chartMetricView === 'weekly_sales' ? (
                  <BarChart
                    key={`barchart-weekly-sales-${dateRangePreset}-${dateRangeBounds.dateSpanText}`}
                    data={chartData.days}
                    margin={{ top: 12, right: 12, left: -16, bottom: 22 }}
                    barGap={4}
                    onMouseMove={(st: any) => {
                      if (st && typeof st.activeTooltipIndex === 'number') {
                        setActiveChartBar(st.activeTooltipIndex);
                      }
                    }}
                    onMouseLeave={() => setActiveChartBar(null)}
                  >
                    <defs>
                      <linearGradient id="falconGoldGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FEF08A" stopOpacity={1} />
                        <stop offset="25%" stopColor="#F5B700" stopOpacity={1} />
                        <stop offset="100%" stopColor="#92400E" stopOpacity={0.9} />
                      </linearGradient>
                      <linearGradient id="falconGoldActiveGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FFFFFF" stopOpacity={1} />
                        <stop offset="30%" stopColor="#FDE047" stopOpacity={1} />
                        <stop offset="100%" stopColor="#B45309" stopOpacity={0.96} />
                      </linearGradient>
                      <linearGradient id="falconRubyGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FB7185" stopOpacity={0.92} />
                        <stop offset="100%" stopColor="#881337" stopOpacity={0.75} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid strokeDasharray="3 3" stroke="var(--steel-line)" vertical={false} opacity={0.35} />

                    <XAxis
                      dataKey="engDay"
                      interval={dateRangeBounds.totalDays > 20 ? 2 : dateRangeBounds.totalDays > 10 ? 1 : 0}
                      stroke="var(--steel-line)"
                      tick={(props: any) => {
                        const { x, y, payload } = props;
                        const item =
                          chartData.days[payload.index] ||
                          chartData.days.find(d => d.engDay === payload.value || d.dayLabel === payload.value);
                        if (!item) return null;
                        const isHovered = activeChartBar === payload.index;
                        return (
                          <g transform={`translate(${x},${y})`}>
                            <text
                              x={0}
                              y={0}
                              dy={12}
                              textAnchor="middle"
                              fill={isHovered ? 'var(--yellow)' : 'var(--text)'}
                              fontSize={10.5}
                              fontFamily="monospace"
                              fontWeight={isHovered ? 700 : 600}
                            >
                              {dateRangeBounds.totalDays <= 8 ? item.engDay : item.dayLabel}
                            </text>
                            <text
                              x={0}
                              y={0}
                              dy={25}
                              textAnchor="middle"
                              fill="var(--text-dim)"
                              fontSize={9}
                              fontFamily="Noto Nastaliq Urdu, serif"
                            >
                              {item.urduDay}
                            </text>
                          </g>
                        );
                      }}
                    />

                    <YAxis
                      stroke="var(--steel-line)"
                      tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                      tickFormatter={(val: number) => {
                        if (Math.abs(val) >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
                        if (Math.abs(val) >= 1000) return `${Math.round(val / 1000)}k`;
                        return `${val}`;
                      }}
                    />

                    <Tooltip
                      cursor={{ fill: 'rgba(245, 183, 0, 0.08)' }}
                      content={({ active, payload }: any) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload;
                          const isProfitable = data.netProfit >= 0;
                          return (
                            <div className="bg-slate-950/95 backdrop-blur-xl text-white rounded-xl p-3.5 shadow-2xl border border-amber-500/40 text-xs font-mono min-w-56 z-50">
                              <div className="border-b border-amber-500/20 pb-2 mb-2 flex items-center justify-between gap-2">
                                <span className="font-bold text-amber-300 text-sm">{data.date}</span>
                                <span className="text-[10px] text-amber-200">
                                  {data.engDay} · {data.urduDay}
                                </span>
                              </div>
                              <div className="space-y-1.5 tabular-nums">
                                <div className="flex justify-between items-center text-amber-300 font-bold">
                                  <span>Sales (سیلز):</span>
                                  <span>{fmt(data.sales)}</span>
                                </div>
                                <div className="flex justify-between items-center text-[11px] text-slate-300">
                                  <span>Orders:</span>
                                  <span>
                                    {data.ordersCount} bills ({data.itemsCount} units)
                                  </span>
                                </div>
                                {data.sales > 0 && (
                                  <div className="flex justify-between items-center text-[10.5px] text-slate-300">
                                    <span>Collected / Credit:</span>
                                    <span>
                                      <span className="text-emerald-400">{fmt(data.cashReceived)}</span> /{' '}
                                      <span className="text-amber-300">{fmt(data.creditReceivable)}</span>
                                    </span>
                                  </div>
                                )}
                                <div className="flex justify-between items-center text-rose-300">
                                  <span>Expenses ({data.expenseCount}):</span>
                                  <span className="font-bold">{fmt(data.expenses)}</span>
                                </div>
                                <div
                                  className={`flex justify-between items-center border-t border-slate-700 pt-1.5 font-bold ${
                                    isProfitable ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  <span>Net Flow ({data.marginPct}%):</span>
                                  <span>
                                    {isProfitable ? '+' : ''}
                                    {fmt(data.netProfit)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />

                    <Bar dataKey="sales" name="Daily Sales" radius={[4, 4, 0, 0]} maxBarSize={24}>
                      {chartData.days.map((_entry, index) => (
                        <Cell
                          key={`sales-cell-${index}`}
                          fill={activeChartBar === index ? 'url(#falconGoldActiveGrad)' : 'url(#falconGoldGrad)'}
                        />
                      ))}
                    </Bar>
                    <Bar dataKey="expenses" name="Expenses" fill="url(#falconRubyGrad)" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  </BarChart>
                ) : (
                  <BarChart
                    key={`barchart-monthly-profit-${dateRangePreset}-${dateRangeBounds.dateSpanText}`}
                    data={monthlyProfitData.months}
                    margin={{ top: 12, right: 12, left: -16, bottom: 22 }}
                    barGap={6}
                    onMouseMove={(st: any) => {
                      if (st && typeof st.activeTooltipIndex === 'number') {
                        setActiveChartBar(st.activeTooltipIndex);
                      }
                    }}
                    onMouseLeave={() => setActiveChartBar(null)}
                  >
                    <defs>
                      <linearGradient id="falconEmeraldGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#34D399" stopOpacity={1} />
                        <stop offset="100%" stopColor="#065F46" stopOpacity={0.9} />
                      </linearGradient>
                      <linearGradient id="falconGoldGrad2" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FDE047" stopOpacity={1} />
                        <stop offset="100%" stopColor="#B45309" stopOpacity={0.9} />
                      </linearGradient>
                      <linearGradient id="falconRubyGrad2" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FB7185" stopOpacity={0.92} />
                        <stop offset="100%" stopColor="#881337" stopOpacity={0.75} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid strokeDasharray="3 3" stroke="var(--steel-line)" vertical={false} opacity={0.35} />
                    <ReferenceLine y={0} stroke="var(--steel-line)" strokeWidth={1.5} />

                    <XAxis
                      dataKey="monthLabel"
                      interval={0}
                      stroke="var(--steel-line)"
                      tick={(props: any) => {
                        const { x, y, payload } = props;
                        const item = monthlyProfitData.months[payload.index];
                        if (!item) return null;
                        return (
                          <g transform={`translate(${x},${y})`}>
                            <text
                              x={0}
                              y={0}
                              dy={12}
                              textAnchor="middle"
                              fill="var(--text)"
                              fontSize={10.5}
                              fontFamily="monospace"
                              fontWeight={600}
                            >
                              {item.monthLabel}
                            </text>
                            <text
                              x={0}
                              y={0}
                              dy={25}
                              textAnchor="middle"
                              fill="var(--text-dim)"
                              fontSize={9}
                              fontFamily="Noto Nastaliq Urdu, serif"
                            >
                              {item.urduMonth}
                            </text>
                          </g>
                        );
                      }}
                    />

                    <YAxis
                      stroke="var(--steel-line)"
                      tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                      tickFormatter={(val: number) => {
                        if (Math.abs(val) >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
                        if (Math.abs(val) >= 1000) return `${Math.round(val / 1000)}k`;
                        return `${val}`;
                      }}
                    />

                    <Tooltip
                      cursor={{ fill: 'rgba(16, 185, 129, 0.08)' }}
                      content={({ active, payload }: any) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload;
                          const isProfitable = data.netProfit >= 0;
                          return (
                            <div className="bg-slate-950/95 backdrop-blur-xl text-white rounded-xl p-3.5 shadow-2xl border border-emerald-500/40 text-xs font-mono min-w-56 z-50">
                              <div className="border-b border-emerald-500/20 pb-2 mb-2 flex items-center justify-between gap-2">
                                <span className="font-bold text-emerald-300 text-sm">{data.monthLabel}</span>
                                <span className="text-[10px] text-slate-300">
                                  {data.urduMonth} · {isProfitable ? 'منافع' : 'خسارہ'}
                                </span>
                              </div>
                              <div className="space-y-1.5 tabular-nums">
                                <div
                                  className={`flex justify-between items-center font-bold ${
                                    isProfitable ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  <span>Net Profit:</span>
                                  <span>
                                    {isProfitable ? '+' : ''}
                                    {fmt(data.netProfit)}
                                  </span>
                                </div>
                                <div className="flex justify-between items-center text-amber-300">
                                  <span>Gross Sales:</span>
                                  <span className="font-bold">{fmt(data.sales)}</span>
                                </div>
                                <div className="flex justify-between items-center text-rose-300">
                                  <span>Expenses ({data.expenseCount}):</span>
                                  <span className="font-bold">{fmt(data.expenses)}</span>
                                </div>
                                <div className="flex justify-between items-center border-t border-slate-700 pt-1.5 text-[11px] text-slate-300">
                                  <span>Orders: {data.ordersCount}</span>
                                  <span>Margin: {data.marginPct}%</span>
                                </div>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />

                    <Bar dataKey="netProfit" name="Net Profit" radius={[5, 5, 0, 0]} maxBarSize={28}>
                      {monthlyProfitData.months.map((entry, index) => (
                        <Cell
                          key={`profit-cell-${index}`}
                          fill={entry.netProfit >= 0 ? 'url(#falconEmeraldGrad)' : 'url(#falconRubyGrad2)'}
                        />
                      ))}
                    </Bar>
                    <Bar dataKey="sales" name="Gross Sales" fill="url(#falconGoldGrad2)" radius={[5, 5, 0, 0]} maxBarSize={28} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-[var(--steel-line)] flex items-center justify-between text-xs font-mono text-[var(--text-dim)] flex-wrap gap-2 tabular-nums">
            {chartMetricView === 'weekly_sales' ? (
              <>
                <div className="flex items-center gap-1.5">
                  <Activity size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {dateRangeBounds.labelEn} Sales:{' '}
                    <strong className="text-amber-600 dark:text-amber-400">{fmt(chartData.totalSales)}</strong>
                  </span>
                </div>
                <div className="text-[11px]">
                  Expenses: <strong className="text-rose-600 dark:text-rose-400">{fmt(chartData.totalExpenses)}</strong>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <TrendingUp size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    Profit:{' '}
                    <strong
                      className={
                        monthlyProfitData.totalNet >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {monthlyProfitData.totalNet >= 0 ? '+' : ''}
                      {fmt(monthlyProfitData.totalNet)}
                    </strong>{' '}
                    · Avg: {fmt(monthlyProfitData.avgMonthlyProfit)}/mo
                  </span>
                </div>
                <div className="text-[11px]">
                  Best:{' '}
                  <strong className="text-amber-700 dark:text-amber-300">{monthlyProfitData.bestMonth.monthLabel}</strong>{' '}
                  ({fmt(monthlyProfitData.bestMonth.netProfit)})
                </div>
              </>
            )}
          </div>
        </div>

        {/* Secondary Card: Fan Rods Product Mix */}
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 shadow-xs flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="w-8 h-8 rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center font-bold border border-teal-500/30 shrink-0">
                <PieChart size={17} />
              </div>
              <div className="min-w-0">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <h3 className="font-serif font-bold text-base text-[var(--text)]">Fan Rods Mix</h3>
                  <span className="font-serif text-sm font-semibold text-teal-700 dark:text-teal-300">
                    پروڈکٹ تناسب
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-dim)] font-mono truncate">
                  Finished inventory allocation &amp; stock value
                </p>
              </div>
            </div>

            <div className="space-y-2 mb-4">
              <div className="flex justify-between items-center text-xs font-mono tabular-nums">
                <span className="text-amber-600 dark:text-amber-400 font-bold">
                  Ceiling {productMix.ceilingPct}%
                </span>
                <span className="text-sky-600 dark:text-sky-400 font-bold">
                  Pedestal {productMix.pedestalPct}%
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-[var(--steel-line)]/60 overflow-hidden flex p-0.5 border border-[var(--steel-line)]">
                <div style={{ width: `${productMix.ceilingPct}%` }} className="h-full bg-amber-400 rounded-l-full" />
                <div style={{ width: `${productMix.pedestalPct}%` }} className="h-full bg-sky-400 rounded-r-full" />
              </div>
            </div>

            <div className="space-y-2.5 font-mono text-xs">
              <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-amber-500/30 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-[var(--text)] truncate">Ceiling Fan Rods</div>
                  <span className="font-serif text-[11px] text-amber-700 dark:text-amber-300 block">
                    سیلنگ فین راڈز
                  </span>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-bold text-amber-600 dark:text-amber-400 text-sm">
                    {productMix.ceilingStock.toLocaleString()} Pcs
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)]">{fmt(productMix.ceilingVal)}</div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-sky-500/30 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-[var(--text)] truncate">Pedestal Fan Rods</div>
                  <span className="font-serif text-[11px] text-sky-700 dark:text-sky-300 block">
                    پیڈسٹل فین راڈز
                  </span>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-bold text-sky-600 dark:text-sky-400 text-sm">
                    {productMix.pedestalStock.toLocaleString()} Pcs
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)]">{fmt(productMix.pedestalVal)}</div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                <div className="flex justify-between items-baseline text-[11px] text-[var(--text-dim)]">
                  <span>Liquid Cash vs Market Owed</span>
                </div>
                <div className="flex justify-between items-baseline font-bold tabular-nums gap-2">
                  <span className="text-emerald-600 dark:text-emerald-400 truncate">Cash: {fmt(fin.cashInHand)}</span>
                  <span className="text-rose-600 dark:text-rose-400 truncate">Owed: {fmt(fin.totalReceivables)}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-3 mt-3 border-t border-[var(--steel-line)] grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="py-2 px-2 rounded-lg bg-[var(--panel-raised)] hover:border-[var(--yellow)] border border-[var(--steel-line)] text-xs text-[var(--text)] font-semibold truncate cursor-pointer"
            >
              Ready Rods →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('raw_material')}
              className="py-2 px-2 rounded-lg bg-[var(--panel-raised)] hover:border-teal-500 border border-[var(--steel-line)] text-xs text-[var(--text)] font-semibold truncate cursor-pointer"
            >
              Raw Pipes →
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION: MONTHLY OVERHEAD EXPENSES VS SALES INCOME & HIGH-SPEND CATEGORIES */}
      {/* ========================================================================= */}
      <div
        id="overview-overhead-vs-income"
        className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 space-y-4"
      >
        {/* Header & Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[var(--steel-line)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <BarChart3 size={17} />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  Monthly Overhead Expenses vs Sales Income
                </h3>
                <span className="font-serif text-sm font-semibold text-rose-600 dark:text-rose-400">
                  ماہانہ اخراجات بمقابلہ سیلز آمدنی
                </span>
              </div>
              <p className="text-[11px] font-mono text-[var(--text-dim)]">
                Track workshop overhead burden against sales turnover &amp; spotlight highest-spending cost categories
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <div className="flex items-center gap-1 p-1 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg font-mono text-xs">
              {(
                [
                  { id: '6m', label: '6 Months' },
                  { id: '12m', label: '12 Months' },
                  { id: 'all', label: 'All History' }
                ] as const
              ).map(opt => {
                const active = overheadWindow === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setOverheadWindow(opt.id);
                      setSelectedOverheadMonthKey(null);
                    }}
                    className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[var(--yellow)] text-black'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-mono font-semibold text-[var(--text)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition"
            >
              <span>Expenses Ledger</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              Period Sales Income
            </div>
            <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
              {fmt(overheadAnalytics.totalSalesWindow)}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] mt-0.5">
              Across {overheadAnalytics.months.length} months
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              Total Overhead Spend
            </div>
            <div className="text-base font-bold text-rose-600 dark:text-rose-400 mt-0.5">
              {fmt(overheadAnalytics.totalOverheadWindow)}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] mt-0.5">
              {overheadAnalytics.overallRatioPct}% of sales income
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              Highest Spend Category
            </div>
            <div className="text-sm font-bold text-amber-700 dark:text-amber-400 mt-0.5 truncate">
              {overheadAnalytics.topCategory ? overheadAnalytics.topCategory.category : 'None logged'}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] mt-0.5">
              {overheadAnalytics.topCategory
                ? `${fmt(overheadAnalytics.topCategory.amount)} (${overheadAnalytics.topCategory.shareOfOverheadPct}% share)`
                : 'Log workshop bills to track'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              Net Operating Surplus
            </div>
            <div
              className={`text-base font-bold mt-0.5 ${
                overheadAnalytics.netAfterOverheadWindow >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {overheadAnalytics.netAfterOverheadWindow >= 0 ? '+' : '-'}
              {fmt(Math.abs(overheadAnalytics.netAfterOverheadWindow))}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] mt-0.5">
              {overheadAnalytics.peakOverheadMonth && overheadAnalytics.peakOverheadMonth.overheadTotal > 0
                ? `Peak spend: ${overheadAnalytics.peakOverheadMonth.monthLabel}`
                : 'Income minus overhead'}
            </div>
          </div>
        </div>

        {/* Interactive Dual Charts Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left: Monthly Sales Income vs Overhead Expenses BarChart */}
          <div className="lg:col-span-7 bg-[var(--panel-raised)]/40 border border-[var(--steel-line)] rounded-xl p-3.5 flex flex-col justify-between min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <div className="text-xs font-bold text-[var(--text)] font-sans">
                  Monthly Income vs Overhead Comparison
                </div>
                <div className="text-[10px] font-mono text-[var(--text-dim)]">
                  Click any month bar to isolate its category spending on the right
                </div>
              </div>

              <div className="flex items-center gap-3 text-[11px] font-mono flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-semibold">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 shrink-0" />
                  Sales Income
                </span>
                <span className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-300 font-semibold">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 shrink-0" />
                  Overhead
                </span>
                {selectedOverheadCategory && (
                  <button
                    type="button"
                    onClick={() => setSelectedOverheadCategory(null)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-300 font-semibold cursor-pointer"
                    title="Clear category overlay"
                  >
                    <span className="w-2 h-2 rounded-xs bg-amber-500 shrink-0" />
                    <span className="truncate max-w-[120px]">{selectedOverheadCategory}</span>
                    <X size={10} />
                  </button>
                )}
              </div>
            </div>

            <div className="w-full min-h-[260px]">
              <ResponsiveContainer
                key={`overhead-income-chart-${overheadWindow}-${selectedOverheadCategory || 'all'}`}
                width="100%"
                height={260}
              >
                <BarChart
                  data={overheadAnalytics.months}
                  margin={{ top: 10, right: 10, left: -12, bottom: 8 }}
                  barGap={4}
                  onClick={(st: any) => {
                    const idx = st?.activeTooltipIndex;
                    if (typeof idx === 'number' && overheadAnalytics.months[idx]) {
                      const clickedKey = overheadAnalytics.months[idx].key;
                      setSelectedOverheadMonthKey(prev => (prev === clickedKey ? null : clickedKey));
                    }
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--steel-line)" vertical={false} opacity={0.35} />
                  <XAxis
                    dataKey="monthLabel"
                    stroke="var(--steel-line)"
                    tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                    interval={overheadAnalytics.months.length > 10 ? 1 : 0}
                  />
                  <YAxis
                    stroke="var(--steel-line)"
                    tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                    tickFormatter={(val: number) => {
                      if (Math.abs(val) >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
                      if (Math.abs(val) >= 1000) return `${Math.round(val / 1000)}k`;
                      return `${val}`;
                    }}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(245, 183, 0, 0.08)' }}
                    content={({ active, payload }: any) => {
                      if (!active || !payload || !payload.length) return null;
                      const d = payload[0].payload;
                      return (
                        <div className="bg-slate-950/95 backdrop-blur-xl text-white rounded-xl p-3 shadow-2xl border border-slate-700 text-xs font-mono min-w-52 tabular-nums">
                          <div className="font-bold text-amber-300 border-b border-slate-800 pb-1.5 mb-2 flex items-center justify-between">
                            <span>{d.monthLabel}</span>
                            <span className="text-[10px] text-slate-400">
                              {d.orderCount} orders · {d.expenseCount} bills
                            </span>
                          </div>
                          <div className="space-y-1">
                            <div className="flex justify-between text-emerald-400 font-bold">
                              <span>Sales Income:</span>
                              <span>{fmt(d.salesIncome)}</span>
                            </div>
                            <div className="flex justify-between text-rose-400 font-bold">
                              <span>Overhead ({d.overheadRatioPct}%):</span>
                              <span>{fmt(d.overheadTotal)}</span>
                            </div>
                            {selectedOverheadCategory && (
                              <div className="flex justify-between text-amber-300 font-semibold">
                                <span className="truncate max-w-[125px]">{selectedOverheadCategory}:</span>
                                <span>{fmt(d.selectedCatAmount)}</span>
                              </div>
                            )}
                            <div
                              className={`flex justify-between border-t border-slate-800 pt-1.5 font-bold ${
                                d.netIncome >= 0 ? 'text-emerald-300' : 'text-rose-300'
                              }`}
                            >
                              <span>Net Surplus:</span>
                              <span>
                                {d.netIncome >= 0 ? '+' : ''}
                                {fmt(d.netIncome)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="salesIncome"
                    name="Sales Income"
                    fill="#16A34A"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                    className="cursor-pointer"
                  >
                    {overheadAnalytics.months.map(entry => (
                      <Cell
                        key={`inc-${entry.key}`}
                        fill="#16A34A"
                        fillOpacity={!selectedOverheadMonthKey || selectedOverheadMonthKey === entry.key ? 0.95 : 0.35}
                      />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="overheadTotal"
                    name="Overhead Expenses"
                    fill="#DC2626"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                    className="cursor-pointer"
                  >
                    {overheadAnalytics.months.map(entry => (
                      <Cell
                        key={`ovh-${entry.key}`}
                        fill="#DC2626"
                        fillOpacity={!selectedOverheadMonthKey || selectedOverheadMonthKey === entry.key ? 0.92 : 0.35}
                      />
                    ))}
                  </Bar>
                  {selectedOverheadCategory && (
                    <Bar
                      dataKey="selectedCatAmount"
                      name={selectedOverheadCategory}
                      fill="#D97706"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={22}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Right: High-Spending Overhead Categories Breakdown (Recharts Horizontal BarChart + Ranked List) */}
          <div className="lg:col-span-5 bg-[var(--panel-raised)]/40 border border-[var(--steel-line)] rounded-xl p-3.5 flex flex-col justify-between min-w-0">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--text)] font-sans truncate">
                  {overheadAnalytics.activeMonthBucket
                    ? `Category Spend — ${overheadAnalytics.activeMonthBucket.monthLabel}`
                    : 'High-Spending Overhead Categories'}
                </div>
                <div className="text-[10px] font-mono text-[var(--text-dim)]">
                  Click any category to overlay monthly spend on left chart
                </div>
              </div>

              {overheadAnalytics.activeMonthBucket && (
                <button
                  type="button"
                  onClick={() => setSelectedOverheadMonthKey(null)}
                  className="px-2 py-0.5 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[10px] font-mono text-[var(--text)] flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <X size={10} />
                  <span>All Months</span>
                </button>
              )}
            </div>

            {overheadAnalytics.rankedCategories.length === 0 ? (
              <div className="flex-1 min-h-[240px] flex flex-col items-center justify-center text-center p-4 space-y-2.5 border border-dashed border-[var(--steel-line)] rounded-lg">
                <Receipt size={22} className="text-[var(--text-dim)]" />
                <div className="text-xs font-mono text-[var(--text-dim)]">
                  No overhead expenses recorded for{' '}
                  {overheadAnalytics.activeMonthBucket
                    ? overheadAnalytics.activeMonthBucket.monthLabel
                    : 'this time period'}.
                </div>
                <button
                  type="button"
                  onClick={() => setExpenseModalOpen(true)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black text-xs font-mono font-bold uppercase cursor-pointer"
                >
                  + Log Expense
                </button>
              </div>
            ) : (
              <div className="space-y-3 flex-1 flex flex-col justify-between">
                <div className="w-full min-h-[175px]">
                  <ResponsiveContainer
                    key={`cat-spend-chart-${overheadWindow}-${selectedOverheadMonthKey || 'all'}`}
                    width="100%"
                    height={Math.max(175, Math.min(240, overheadAnalytics.chartCategories.length * 34))}
                  >
                    <BarChart
                      layout="vertical"
                      data={overheadAnalytics.chartCategories}
                      margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--steel-line)" horizontal={false} opacity={0.3} />
                      <XAxis
                        type="number"
                        stroke="var(--steel-line)"
                        tick={{ fill: 'var(--text-dim)', fontSize: 10, fontFamily: 'monospace' }}
                        tickFormatter={(val: number) =>
                          val >= 1000 ? `${Math.round(val / 1000)}k` : `${val}`
                        }
                      />
                      <YAxis
                        type="category"
                        dataKey="shortName"
                        width={118}
                        stroke="var(--steel-line)"
                        tick={{ fill: 'var(--text)', fontSize: 10.5, fontFamily: 'monospace' }}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(244, 63, 94, 0.08)' }}
                        content={({ active, payload }: any) => {
                          if (!active || !payload || !payload.length) return null;
                          const item = payload[0].payload;
                          return (
                            <div className="bg-slate-950/95 text-white rounded-lg p-2.5 shadow-xl border border-slate-700 text-xs font-mono tabular-nums">
                              <div className="font-bold text-rose-300">{item.category}</div>
                              <div className="mt-1">
                                Spend: <strong>{fmt(item.amount)}</strong> ({item.shareOfOverheadPct}% of overhead)
                              </div>
                              <div className="text-[10px] text-slate-300">
                                {item.count} entries · {item.shareOfSalesPct}% of sales · Peak: {item.peakMonth}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="amount" name="Category Spend" radius={[0, 4, 4, 0]} maxBarSize={20}>
                        {overheadAnalytics.chartCategories.map((entry, idx) => {
                          const isSelected = selectedOverheadCategory === entry.category;
                          const fill = isSelected
                            ? '#D97706'
                            : idx === 0
                            ? '#DC2626'
                            : idx === 1
                            ? '#EA580C'
                            : idx === 2
                            ? '#F59E0B'
                            : '#64748B';
                          return (
                            <Cell
                              key={`cat-cell-${entry.category}`}
                              fill={fill}
                              fillOpacity={!selectedOverheadCategory || isSelected ? 0.95 : 0.35}
                              className="cursor-pointer"
                              onClick={() =>
                                setSelectedOverheadCategory(prev =>
                                  prev === entry.category ? null : entry.category
                                )
                              }
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Top Category Breakdown Compact List */}
                <div className="divide-y divide-[var(--steel-line)]/50 border-t border-[var(--steel-line)]/60 pt-1 text-[11px] font-mono tabular-nums max-h-36 overflow-y-auto">
                  {overheadAnalytics.rankedCategories.slice(0, 5).map(cat => {
                    const isSelected = selectedOverheadCategory === cat.category;
                    return (
                      <button
                        key={cat.category}
                        type="button"
                        onClick={() =>
                          setSelectedOverheadCategory(prev => (prev === cat.category ? null : cat.category))
                        }
                        className={`w-full py-1.5 px-2 flex items-center justify-between gap-2 text-left transition cursor-pointer rounded ${
                          isSelected
                            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold'
                            : 'hover:bg-[var(--panel)] text-[var(--text)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`text-[10px] font-bold w-4 shrink-0 ${
                              cat.rank === 1
                                ? 'text-rose-600 dark:text-rose-400'
                                : cat.rank === 2
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-[var(--text-dim)]'
                            }`}
                          >
                            #{cat.rank}
                          </span>
                          <span className="truncate">{cat.category}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] text-[var(--text-dim)]">
                            {cat.shareOfOverheadPct}%
                          </span>
                          <span className="font-bold">{fmt(cat.amount)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* NEW FEATURE: PRODUCTION & BATCH PROFIT PULSE WIDGET                       */}
      {/* ========================================================================= */}
      <div
        id="overview-batch-pulse"
        className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 shadow-xs space-y-3.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[var(--steel-line)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Layers size={16} />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  Production Batch Profit Pulse
                </h3>
                <span className="font-serif text-xs font-semibold text-amber-700 dark:text-amber-300">
                  پروڈکشن بیچ منافع
                </span>
              </div>
              <p className="text-[11px] font-mono text-[var(--text-dim)]">
                {batchProfitPulse.batchCount} tracked runs · Transaction Value − Raw Material − Overhead
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('batch_tracking')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black text-xs font-bold font-mono transition cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <span>Open Batch Dashboard</span>
            <ArrowRight size={13} />
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono tabular-nums">
          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">Batch Value</div>
            <div className="text-base font-black text-[var(--text)] mt-0.5">{fmt(batchProfitPulse.totalValue)}</div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">− Raw Material</div>
            <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
              {fmt(batchProfitPulse.totalRaw)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">− Prod. Overhead</div>
            <div className="text-base font-bold text-sky-600 dark:text-sky-400 mt-0.5">
              {fmt(batchProfitPulse.totalOverhead)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">= Realized Profit</div>
            <div
              className={`text-base font-black mt-0.5 ${
                batchProfitPulse.totalProfit >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {batchProfitPulse.totalProfit >= 0 ? '+' : '-'}
              {fmt(Math.abs(batchProfitPulse.totalProfit))}{' '}
              <span className="text-[11px] font-semibold text-[var(--text-dim)]">
                ({batchProfitPulse.avgMargin.toFixed(1)}%)
              </span>
            </div>
          </div>
        </div>

        {batchProfitPulse.topBatches.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono text-xs tabular-nums">
            {batchProfitPulse.topBatches.map(b => (
              <button
                key={b.batchId}
                type="button"
                onClick={() => onNavigate('batch_tracking')}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] transition text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[var(--yellow)] truncate">{b.batchId}</div>
                  <div className="text-[10.5px] text-[var(--text-dim)]">
                    {b.orderCount} orders · {b.totalUnits.toLocaleString()} pcs
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`font-bold ${
                      b.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {b.netProfit >= 0 ? '+' : '-'}
                    {fmt(Math.abs(b.netProfit))}
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)]">{b.marginPercent.toFixed(1)}% margin</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SECTION: PRIMARY BENTO KPI MODULES                                        */}
      {/* ========================================================================= */}
      <div id="overview-bento-ledgers" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Module 1: Cash Register */}
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden shadow-xs flex flex-col">
          <div className="p-4 border-b border-[var(--steel-line)] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-500 text-black flex items-center justify-center font-bold shrink-0">
                <Coins size={16} />
              </div>
              <div>
                <h3 className="font-semibold text-sm text-[var(--text)]">Cash Register</h3>
                <span className="font-serif text-[11px] text-emerald-700 dark:text-emerald-300 font-bold block -mt-0.5">
                  تجوری و نقد رقم
                </span>
              </div>
            </div>
            <span className="text-[10px] font-mono font-bold uppercase text-emerald-700 dark:text-emerald-400">
              Live Cash
            </span>
          </div>

          <div className="p-4 space-y-2.5 flex-1 font-mono text-xs tabular-nums">
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Total Cash Inflow', 'کل کیش آمد')}
              <span className="font-semibold text-[var(--green)] shrink-0">+{fmt(fin.cashInflow)}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Total Cash Outflow', 'کل کیش اخراجات')}
              <span className="font-semibold text-[var(--red)] shrink-0">-{fmt(fin.cashOutflow)}</span>
            </div>
            <div className="border-t border-[var(--steel-line)] pt-2 flex justify-between items-baseline gap-2">
              {renderBilingual('Cash In Hand', 'کل نقد (ہاتھ میں)', 'font-bold text-[var(--text)]')}
              <span
                className={`font-bold text-base shrink-0 ${
                  fin.cashInHand >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'
                }`}
              >
                {fmt(fin.cashInHand)}
              </span>
            </div>
            <div className="border-t border-[var(--steel-line)] pt-2 space-y-1.5 text-[11px]">
              <div className="flex justify-between items-baseline gap-2">
                {renderBilingual('Finished Stock Value', 'تیار راڈز مالیت')}
                <span className="text-[var(--yellow)] font-semibold shrink-0">{fmt(fin.finishedGoodsValue)}</span>
              </div>
              <div className="flex justify-between items-baseline gap-2">
                {renderBilingual('Raw Stock Value', 'خام مال مالیت')}
                <span className="text-[var(--text)] font-semibold shrink-0">{fmt(fin.rawStockValue)}</span>
              </div>
              <div className="flex justify-between items-baseline pt-1 border-t border-[var(--steel-line)]/50 gap-2">
                {renderBilingual('Net Workshop Assets', 'کارخانہ کے کل اثاثے', 'font-bold text-[var(--text-dim)]')}
                <span className="font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                  {fmt(fin.totalAssetValuation)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Module 2: Business Summary */}
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden shadow-xs flex flex-col">
          <div className="p-4 border-b border-[var(--steel-line)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[var(--yellow)] text-black flex items-center justify-center font-bold shrink-0">
                <TrendingUp size={16} />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-sm text-[var(--text)] truncate">Business Summary</h3>
                <span className="font-serif text-[11px] text-amber-700 dark:text-amber-300 font-bold block -mt-0.5">
                  کاروباری خلاصہ
                </span>
              </div>
            </div>
            <select
              value={summaryPeriod}
              onChange={e => setSummaryPeriod(e.target.value)}
              className="bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] font-mono rounded px-2 py-1 text-[var(--text)] shrink-0"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
              <option value="all">All Time</option>
            </select>
          </div>

          <div className="p-4 space-y-2 flex-1 font-mono text-xs tabular-nums">
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Period Sales', 'مدت کی سیلز')}
              <span className="font-bold text-[var(--yellow)] shrink-0">{fmt(fin.summarySalesTotal)}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Total Expenses', 'کل اخراجات')}
              <span className="font-bold text-[var(--red)] shrink-0">{fmt(fin.periodExpensesTotal)}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Raw Material Cost', 'خام مال لاگت')}
              <span className="font-semibold shrink-0">{fmt(fin.filteredMaterialPayments)}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Labour & Paint Cost', 'مزدوری و پینٹ')}
              <span className="font-semibold shrink-0">
                {fmt(fin.filteredLabourPayments + fin.filteredPainterPayments)}
              </span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Owner Withdrawals', 'ذاتی نکاسی')}
              <span className="font-semibold text-amber-600 dark:text-amber-500 shrink-0">
                {fmt(fin.periodWithdrawalsTotal)}
              </span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Investments & Paybacks', 'سرمایہ کاری کٹوتی')}
              <span className="font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                -{fmt(fin.periodInvestmentDeductions)}
              </span>
            </div>
            <div className="border-t border-[var(--steel-line)] pt-2 flex justify-between items-baseline gap-2">
              {renderBilingual('Net Profit', 'خالص منافع', 'font-bold text-[var(--text)]')}
              <span
                className={`font-bold text-sm shrink-0 ${
                  fin.periodNetProfit >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'
                }`}
              >
                {fmt(fin.periodNetProfit)}
              </span>
            </div>
            <div className="flex justify-between items-baseline text-[11px] pt-1 gap-2">
              {renderBilingual('Market Receivables', 'مارکیٹ وصولی')}
              <span className="text-[var(--green)] font-semibold shrink-0">{fmt(fin.totalReceivables)}</span>
            </div>
            <div className="flex justify-between items-baseline text-[11px] gap-2">
              {renderBilingual('Supplier Payables', 'سپلائر ادائیگی')}
              <span className="text-[var(--red)] font-semibold shrink-0">{fmt(fin.totalPayables)}</span>
            </div>
          </div>
        </div>

        {/* Module 3: Sales & Orders Module */}
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden shadow-xs flex flex-col">
          <div className="p-4 border-b border-[var(--steel-line)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-cyan-500 text-black flex items-center justify-center font-bold shrink-0">
                <CreditCard size={16} />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-sm text-[var(--text)] truncate">Sales &amp; Orders</h3>
                <span className="font-serif text-[11px] text-cyan-700 dark:text-cyan-300 font-bold block -mt-0.5">
                  سیلز و آرڈرز
                </span>
              </div>
            </div>
            <select
              value={salesPeriod}
              onChange={e => setSalesPeriod(e.target.value)}
              className="bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] font-mono rounded px-2 py-1 text-[var(--text)] shrink-0"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
              <option value="all">All Time</option>
            </select>
          </div>

          <div className="p-4 space-y-2.5 flex-1 font-mono text-xs tabular-nums">
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Period Turnover', 'سیلز ٹرن اوور')}
              <span className="font-bold text-sm text-[var(--yellow)] shrink-0">{fmt(fin.periodSalesTotal)}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Orders Completed', 'مکمل آرڈرز')}
              <span className="font-bold text-base text-[var(--text)] shrink-0">{fin.periodOrdersCount}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Total Rods Sold', 'فروخت شدہ راڈز')}
              <span className="font-bold text-base text-[var(--text)] shrink-0">{fin.periodItemsSold}</span>
            </div>
            <div className="flex justify-between items-baseline gap-2">
              {renderBilingual('Average Sale Value', 'اوسط آرڈر رقم')}
              <span className="font-bold text-sm text-[var(--yellow)] shrink-0">{fmt(fin.periodAvgSale)}</span>
            </div>
            <div className="border-t border-[var(--steel-line)] pt-3">
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="w-full py-2 rounded-lg bg-[var(--panel-raised)] hover:border-[var(--yellow)] border border-[var(--steel-line)] text-xs text-[var(--text)] transition text-center font-semibold cursor-pointer"
              >
                View Booked Orders →
              </button>
            </div>
          </div>
        </div>

        {/* Module 4: Industrial Ledgers Summary */}
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden shadow-xs flex flex-col">
          <div className="p-4 border-b border-[var(--steel-line)] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-purple-500 text-white flex items-center justify-center font-bold shrink-0">
                <Layers size={16} />
              </div>
              <div>
                <h3 className="font-semibold text-sm text-[var(--text)]">Industrial Ledgers</h3>
                <span className="font-serif text-[11px] text-purple-700 dark:text-purple-300 font-bold block -mt-0.5">
                  کارخانہ کھاتہ جات
                </span>
              </div>
            </div>
          </div>

          <div className="p-4 space-y-2 flex-1 font-mono text-xs tabular-nums">
            <button
              type="button"
              onClick={() => onNavigate('factories')}
              className="w-full flex justify-between items-baseline hover:text-[var(--yellow)] transition cursor-pointer"
            >
              {renderBilingual('Customers (Factories)', 'کسٹمرز (فیکٹریاں)')}
              <span className="font-semibold">{state.customerLedgers.length}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('raw_material')}
              className="w-full flex justify-between items-baseline hover:text-[var(--yellow)] transition cursor-pointer"
            >
              {renderBilingual('Raw Material Suppliers', 'خام مال سپلائرز')}
              <span className="font-semibold">{state.rawSuppliers.length}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('paint_ledger')}
              className="w-full flex justify-between items-baseline hover:text-[var(--yellow)] transition cursor-pointer"
            >
              {renderBilingual('Painters (Colouring)', 'پینٹرز (رنگ والے)')}
              <span className="font-semibold">{state.painters.length}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('labour_ledger')}
              className="w-full flex justify-between items-baseline hover:text-[var(--yellow)] transition cursor-pointer"
            >
              {renderBilingual('Labour Workers', 'مزدور و کاریگر')}
              <span className="font-semibold">{(state.workers || state.labourWorkers || []).length}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('scrapledger')}
              className="w-full flex justify-between items-baseline hover:text-[var(--yellow)] transition cursor-pointer"
            >
              {renderBilingual('Scrap Buyers (Kabaar)', 'سکریپ خریدار')}
              <span className="font-semibold">{state.scrapBuyers.length}</span>
            </button>
            <div className="border-t border-[var(--steel-line)] pt-3 space-y-2">
              <button
                type="button"
                onClick={() => onNavigate('stock')}
                className="w-full py-2 rounded-lg bg-[var(--panel-raised)] hover:border-[var(--yellow)] border border-[var(--steel-line)] text-xs text-[var(--text)] transition text-center font-semibold cursor-pointer"
              >
                Check Stock Levels →
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory_forecast')}
                className="w-full py-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/35 text-xs font-bold text-amber-700 dark:text-amber-300 transition text-center cursor-pointer"
              >
                Inventory Forecast &amp; Reorder →
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION: RETURNS SUMMARY                                                  */}
      {/* ========================================================================= */}
      <div id="returns-summary-widget-section">
        <ReturnsSummaryWidget
          returns={(state.productReturns && state.productReturns.length > 0 ? state.productReturns : state.returns) || []}
          products={state.products}
          factories={state.factories}
          transactions={state.transactions}
          scrapBuyers={state.scrapBuyers}
          language={language}
          onNavigate={onNavigate}
          onLogReturn={onLogReturn}
        />
      </div>

      {/* ========================================================================= */}
      {/* SECTION: CHEQUE MANAGEMENT WIDGET                                         */}
      {/* ========================================================================= */}
      <div id="cheque-management-widget-section">
        <ChequeManagementWidget
          state={state}
          language={language}
          onNavigate={onNavigate}
          onOpenCustomerLedger={onOpenCustomerLedger}
          onUpdateState={onUpdateState}
        />
      </div>

      {/* ========================================================================= */}
      {/* SECTION: TWO-COLUMN LOWER GRID: DEBTORS & RECENT ACTIVITY                 */}
      {/* ========================================================================= */}
      <div id="overview-debtors-activity" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Outstanding Receivables Leaderboard */}
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
            <div>
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  Who Owes The Most (Receivables)
                </h3>
                <span className="font-serif text-sm font-semibold text-rose-700 dark:text-rose-400">
                  واجب الوصول کسٹمرز
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-dim)] font-mono">
                {debtorAccounts.length} active outstanding customer &amp; job-work balances
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('factories')}
              className="text-xs text-amber-700 dark:text-[var(--yellow)] hover:underline font-mono font-bold cursor-pointer"
            >
              All Factories →
            </button>
          </div>

          <div className="space-y-2.5 max-h-[420px] overflow-y-auto ledger-scroll-container pr-0.5">
            {displayedDebtors.length === 0 ? (
              <p className="text-xs text-[var(--text-dim)] font-mono py-6 text-center">
                All customer accounts are settled! (تمام کسٹمر کھاتے کلیئر ہیں)
              </p>
            ) : (
              displayedDebtors.map(f => (
                <div
                  key={`${f.isCustom ? 'cust' : 'fac'}_${f.name}`}
                  onClick={() => (f.isCustom ? onNavigate('factories') : onOpenCustomerLedger(f.name))}
                  className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] cursor-pointer transition group"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm text-[var(--text)] group-hover:text-amber-700 dark:group-hover:text-amber-300 transition-colors truncate">
                      {f.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-dim)] font-mono mt-0.5 truncate">
                      {f.isCustom ? 'Job-Work Ledger' : 'Factory Account'} · {f.entryCount} entries
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right tabular-nums">
                      <div className="font-mono font-bold text-sm text-[var(--red)]">{fmt(f.balance)}</div>
                      <div className="text-[10px] uppercase font-mono tracking-wider text-[var(--text-dim)]">
                        Owed
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        openDebtorReminderSms(f);
                      }}
                      className="px-2 py-1.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-700 dark:text-sky-300 text-[11px] font-mono font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                      title={`Send SMS payment reminder to ${f.name}`}
                    >
                      <MessageSquare size={11} />
                      <span>SMS</span>
                    </button>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        openQuickCollectModal(f.name);
                      }}
                      className="px-2 py-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-bold transition cursor-pointer whitespace-nowrap"
                      title="Collect Payment"
                    >
                      + Pay
                    </button>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        if (f.isCustom) onNavigate('factories');
                        else onOpenCustomerLedger(f.name);
                      }}
                      className="px-2 py-1.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[11px] font-mono font-bold flex items-center gap-0.5 transition cursor-pointer whitespace-nowrap"
                    >
                      <span>Ledger</span>
                      <ArrowUpRight size={11} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {debtorAccounts.length > 4 && (
            <div className="pt-3 mt-2 border-t border-[var(--steel-line)] text-center">
              <button
                type="button"
                onClick={() => setShowAllDebtors(!showAllDebtors)}
                className="text-xs font-mono font-bold text-amber-700 dark:text-[var(--yellow)] hover:underline cursor-pointer"
              >
                {showAllDebtors ? 'Show Top 4 Debtors ↑' : `Show All ${debtorAccounts.length} Debtors ↓`}
              </button>
            </div>
          )}
        </div>

        {/* Chronological Filterable Recent Activity Log */}
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <div>
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className="font-serif font-bold text-base text-[var(--text)]">Recent Workshop Activity</h3>
                <span className="font-serif text-sm font-semibold text-amber-700 dark:text-amber-300">
                  حالیہ سرگرمیاں
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-dim)] font-mono">
                Sorted latest first · Tap any item to open
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg text-[10.5px] font-mono">
              {(['all', 'sale', 'payment', 'expense'] as const).map(f => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setActivityFilter(f)}
                  className={`px-2 py-1 rounded capitalize transition cursor-pointer ${
                    activityFilter === f
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 max-h-[420px] overflow-y-auto ledger-scroll-container pr-0.5">
            {recentActivities.length === 0 ? (
              <p className="text-xs text-[var(--text-dim)] font-mono py-6 text-center">
                No recent entries for this filter.
              </p>
            ) : (
              recentActivities.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.factoryName) onOpenCustomerLedger(item.factoryName);
                    else onNavigate(item.targetView);
                  }}
                  className="w-full text-left flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] font-mono text-xs transition cursor-pointer"
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="font-semibold text-[var(--text)] truncate flex items-center gap-1.5">
                      <span
                        className={
                          item.type === 'sale'
                            ? 'text-amber-600 dark:text-amber-400'
                            : item.type === 'payment'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {item.type === 'sale' ? '●' : item.type === 'payment' ? '▼' : '▲'}
                      </span>
                      <span className="truncate">{item.title}</span>
                    </div>
                    <div className="text-[10.5px] text-[var(--text-dim)] truncate mt-0.5">{item.sub}</div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div
                      className={`font-bold text-sm ${
                        item.positive ? 'text-[var(--green)]' : 'text-[var(--red)]'
                      }`}
                    >
                      {item.positive ? '+' : '-'} {fmt(item.amount)}
                    </div>
                    <div className="text-[10px] text-[var(--text-dim)]">{item.statusLabel}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* QUICK EXPENSE MODAL                                                       */}
      {/* ========================================================================= */}
      {expenseModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveQuickExpense}
            className="w-full max-w-md bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]">
              <div className="flex items-center gap-2">
                <Receipt size={16} className="text-rose-600 dark:text-rose-400" />
                <h3 className="font-bold text-sm text-[var(--text)]">Quick Log Workshop Expense</h3>
              </div>
              <button
                type="button"
                onClick={() => setExpenseModalOpen(false)}
                className="p-1 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs font-mono">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[var(--text-dim)] block mb-1">Date</span>
                  <input
                    type="date"
                    value={expDate}
                    onChange={e => setExpDate(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                    required
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--text-dim)] block mb-1">Payment Method</span>
                  <select
                    value={expMethod}
                    onChange={e => setExpMethod(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="Online">Online / JazzCash</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="text-[var(--text-dim)] block mb-1">Category</span>
                <select
                  value={expCategory}
                  onChange={e => setExpCategory(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                >
                  {EXPENSE_CATEGORIES.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[var(--text-dim)] block mb-1">Description</span>
                <input
                  type="text"
                  placeholder="e.g. WAPDA bill, welding wire, loader freight"
                  value={expDesc}
                  onChange={e => setExpDesc(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                  required
                />
              </label>

              <label className="block">
                <span className="text-[var(--text-dim)] block mb-1">Amount (PKR)</span>
                <input
                  type="number"
                  min="1"
                  step="any"
                  placeholder="0"
                  value={expAmount}
                  onChange={e => setExpAmount(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] font-bold text-sm focus:border-[var(--yellow)] focus:outline-none tabular-nums"
                  required
                />
              </label>
            </div>

            <div className="px-4 py-3 border-t border-[var(--steel-line)] bg-[var(--panel-raised)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setExpenseModalOpen(false);
                  onNavigate('expenses');
                }}
                className="text-xs font-mono text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                Full Expenses Tab →
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExpenseModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Check size={14} />
                  <span>Save Expense</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* QUICK COLLECT PAYMENT MODAL                                               */}
      {/* ========================================================================= */}
      {collectModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveQuickCollection}
            className="w-full max-w-md bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]">
              <div className="flex items-center gap-2">
                <Banknote size={16} className="text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-bold text-sm text-[var(--text)]">Quick Collect Customer Payment</h3>
              </div>
              <button
                type="button"
                onClick={() => setCollectModalOpen(false)}
                className="p-1 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs font-mono">
              <div className="flex items-center gap-1 p-1 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setCollectTargetType('order');
                    if (pendingOrders.length > 0 && !collectTxnId) {
                      setCollectTxnId(pendingOrders[0].txn.id);
                      setCollectAmount(String(Math.round(pendingOrders[0].remaining)));
                    }
                  }}
                  className={`flex-1 py-1.5 rounded-md font-bold transition cursor-pointer ${
                    collectTargetType === 'order' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)]'
                  }`}
                >
                  By Pending Order ({pendingOrders.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCollectTargetType('factory');
                    if (!collectFactoryName && debtorAccounts.length > 0) {
                      setCollectFactoryName(debtorAccounts[0].name);
                      setCollectAmount(String(Math.round(debtorAccounts[0].balance)));
                    }
                  }}
                  className={`flex-1 py-1.5 rounded-md font-bold transition cursor-pointer flex items-center justify-center gap-1 ${
                    collectTargetType === 'factory' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)]'
                  }`}
                >
                  <FactoryIcon size={12} />
                  <span>By Factory Khata</span>
                </button>
              </div>

              {collectTargetType === 'order' ? (
                <label className="block">
                  <span className="text-[var(--text-dim)] block mb-1">Pending Order</span>
                  <select
                    value={collectTxnId}
                    onChange={e => {
                      const val = e.target.value;
                      setCollectTxnId(val);
                      const found = pendingOrders.find(o => o.txn.id === val);
                      if (found) setCollectAmount(String(Math.round(found.remaining)));
                    }}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                    required
                  >
                    {pendingOrders.length === 0 && <option value="">No unpaid orders found</option>}
                    {pendingOrders.map(o => (
                      <option key={o.txn.id} value={o.txn.id}>
                        #{o.txn.id} · {o.txn.factory || 'Walk-in'} (Due {fmt(o.remaining)})
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="text-[var(--text-dim)] block mb-1">Customer / Factory Account</span>
                  <select
                    value={collectFactoryName}
                    onChange={e => {
                      const val = e.target.value;
                      setCollectFactoryName(val);
                      const found = debtorAccounts.find(d => d.name === val);
                      if (found) setCollectAmount(String(Math.round(found.balance)));
                    }}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                    required
                  >
                    {[
                      ...(state.customerLedgers || []).map(c => c.name),
                      ...(state.customLedgersList || []).map(c => c.name)
                    ].map(name => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[var(--text-dim)] block mb-1">Amount Received (PKR)</span>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={collectAmount}
                    onChange={e => setCollectAmount(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] font-bold text-sm focus:border-[var(--yellow)] focus:outline-none tabular-nums"
                    required
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--text-dim)] block mb-1">Method</span>
                  <select
                    value={collectMethod}
                    onChange={e => setCollectMethod(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="Online">Online / JazzCash</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="text-[var(--text-dim)] block mb-1">Note / Reference (Optional)</span>
                <input
                  type="text"
                  placeholder="Slip #, bank name, or receiver name"
                  value={collectDetail}
                  onChange={e => setCollectDetail(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                />
              </label>
            </div>

            <div className="px-4 py-3 border-t border-[var(--steel-line)] bg-[var(--panel-raised)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setCollectModalOpen(false);
                  onNavigate('transactions');
                }}
                className="text-xs font-mono text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                Full Transactions →
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCollectModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 text-black text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Check size={14} />
                  <span>Post Payment</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {overviewSmsModal && (
        <LedgerSmsQuickModal
          isOpen={true}
          title={overviewSmsModal.title}
          recipientName={overviewSmsModal.recipientName}
          initialPhone={overviewSmsModal.phone}
          ledgerCategory={overviewSmsModal.ledgerCategory}
          ledgerLabel={overviewSmsModal.ledgerLabel}
          initialMessage={overviewSmsModal.message}
          onClose={() => setOverviewSmsModal(null)}
        />
      )}
    </div>
  );
};
