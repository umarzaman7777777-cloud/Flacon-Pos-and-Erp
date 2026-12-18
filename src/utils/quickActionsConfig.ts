import { OverviewQuickActionId, VisualSettings } from '../types';

export interface QuickActionDefinition {
  id: OverviewQuickActionId;
  label: string;
  urduLabel: string;
  description: string;
  targetLabel: string;
  category: 'Sales & Orders' | 'Finance & Reports' | 'Factory & Stock';
  accent: 'amber' | 'cyan' | 'emerald' | 'rose' | 'purple' | 'sky' | 'indigo';
  defaultVisible: boolean;
}

export const OVERVIEW_QUICK_ACTIONS: QuickActionDefinition[] = [
  {
    id: 'book_order',
    label: 'Book Order',
    urduLabel: 'نیا بل بنائیں',
    description: 'Start a new POS order and add items to cart.',
    targetLabel: 'New Sale / POS',
    category: 'Sales & Orders',
    accent: 'amber',
    defaultVisible: true
  },
  {
    id: 'add_product',
    label: 'Add Product',
    urduLabel: 'نیا پروڈکٹ شامل کریں',
    description: 'Open product catalog to add or update rod models and rates.',
    targetLabel: 'Products Catalog',
    category: 'Sales & Orders',
    accent: 'indigo',
    defaultVisible: true
  },
  {
    id: 'record_payment',
    label: 'Record Payment',
    urduLabel: 'ادائیگی وصول کریں',
    description: 'Jump directly to invoices and post customer cash or bank payments.',
    targetLabel: 'Transactions & Payments',
    category: 'Finance & Reports',
    accent: 'emerald',
    defaultVisible: true
  },
  {
    id: 'generate_report',
    label: 'Generate Report',
    urduLabel: 'مالیاتی رپورٹ بنائیں',
    description: 'Export a live PDF or JPG Business Overview summary report.',
    targetLabel: 'Instant Export Studio',
    category: 'Finance & Reports',
    accent: 'purple',
    defaultVisible: true
  },
  {
    id: 'gate_passes',
    label: 'Gate Passes',
    urduLabel: 'ڈسپیچ اور گیٹ پاس',
    description: 'Inspect dispatch gate passes and verification slips.',
    targetLabel: 'Dispatch Register',
    category: 'Sales & Orders',
    accent: 'cyan',
    defaultVisible: true
  },
  {
    id: 'inward_pipe',
    label: 'Inward Pipe',
    urduLabel: 'خام لوہا پائپ آمد',
    description: 'Log incoming steel pipe bundles, weight, and raw suppliers.',
    targetLabel: 'Raw Material Stock',
    category: 'Factory & Stock',
    accent: 'emerald',
    defaultVisible: true
  },
  {
    id: 'daily_expense',
    label: 'Daily Expense',
    urduLabel: 'ورکشاپ اخراجات',
    description: 'Record factory utility, fuel, and daily shop expenditures.',
    targetLabel: 'Expenses Tracker',
    category: 'Finance & Reports',
    accent: 'rose',
    defaultVisible: true
  },
  {
    id: 'customer_khata',
    label: 'Customer Khata',
    urduLabel: 'فیکٹری کھاتہ جات',
    description: 'View factory customer ledgers and outstanding receivables.',
    targetLabel: 'Factories & Khata',
    category: 'Finance & Reports',
    accent: 'purple',
    defaultVisible: true
  },
  {
    id: 'labour_wages',
    label: 'Labour Wages',
    urduLabel: 'مزدور حاضری و اجر',
    description: 'Track piece-rate rod makers, attendance, and payouts.',
    targetLabel: 'Labour Ledger',
    category: 'Factory & Stock',
    accent: 'sky',
    defaultVisible: true
  },
  {
    id: 'batch_tracking',
    label: 'Batch Tracking',
    urduLabel: 'بیچ منافع اور لاگت',
    description: 'Monitor production batch costs, utilization, and realized profit.',
    targetLabel: 'Batch Tracking',
    category: 'Factory & Stock',
    accent: 'amber',
    defaultVisible: true
  },
  {
    id: 'investments',
    label: 'Investments',
    urduLabel: 'سرمایہ کاری و ادائیگی',
    description: 'Manage investors, inflows, paybacks, profit deductions, photos & signatures.',
    targetLabel: 'Investments & Paybacks',
    category: 'Finance & Reports',
    accent: 'emerald',
    defaultVisible: true
  },
  {
    id: 'sms_hub',
    label: 'SMS & Contacts',
    urduLabel: 'ایس ایم ایس اور روابط',
    description: 'Open phone contacts and send SMS updates for any ledger.',
    targetLabel: 'SMS Management Hub',
    category: 'Finance & Reports',
    accent: 'sky',
    defaultVisible: true
  }
];

export function isQuickActionVisible(
  visualSettings: VisualSettings | undefined,
  actionId: OverviewQuickActionId
): boolean {
  const map = visualSettings?.overviewQuickActions;
  if (map && typeof map[actionId] === 'boolean') {
    return Boolean(map[actionId]);
  }
  const def = OVERVIEW_QUICK_ACTIONS.find(item => item.id === actionId);
  return def ? def.defaultVisible : true;
}

export function getResolvedQuickActionsMap(
  visualSettings?: VisualSettings
): Record<OverviewQuickActionId, boolean> {
  const result = {} as Record<OverviewQuickActionId, boolean>;
  for (const item of OVERVIEW_QUICK_ACTIONS) {
    result[item.id] = isQuickActionVisible(visualSettings, item.id);
  }
  return result;
}

export function getVisibleQuickActionCount(visualSettings?: VisualSettings): number {
  return OVERVIEW_QUICK_ACTIONS.filter(item => isQuickActionVisible(visualSettings, item.id)).length;
}
