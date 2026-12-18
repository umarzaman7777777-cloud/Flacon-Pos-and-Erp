import { CustomerLedgerEntry, CustomerPayment, Factory, Product, Transaction } from '../types';
import { fmt } from './helpers';
import { openExternalUrl } from './openExternalUrl';
import { parseTransactionItems } from './transactionPdf';
import {
  computeOrderFinancialSummary,
  formatWhatsAppPhone,
  resolveOrderClientContact,
  WhatsAppShareVariant
} from './whatsappShare';

export interface FormatSmsOrderOptions {
  transaction: Transaction;
  customerPayments: CustomerPayment[];
  companyName?: string;
  variant?: WhatsAppShareVariant;
}

export interface ShareOrderSmsOptions extends FormatSmsOrderOptions {
  factories?: Factory[];
  phoneOverride?: string;
}

export interface ShareOrderSmsResult {
  message: string;
  phoneDigits: string;
  displayPhone: string;
  smsTarget: string;
  url: string;
}

export type CustomerAccountSmsMode = 'account' | 'pending_orders';

export interface FormatCustomerAccountSmsOptions {
  factoryName: string;
  totalDebits: number;
  totalCredits: number;
  netBalance: number;
  ledgerEntries?: CustomerLedgerEntry[];
  transactions?: Transaction[];
  customerPayments?: CustomerPayment[];
  companyName?: string;
  mode?: CustomerAccountSmsMode;
}

export interface FormatLedgerEntrySmsOptions {
  factoryName: string;
  entry: CustomerLedgerEntry & { runningBalance?: number };
  closingBalance: number;
  companyName?: string;
}

/**
 * Normalizes a contact number for cellular `sms:` URIs (E.164 `+` prefix when country code resolved).
 */
export function formatSmsRecipient(phoneDigits: string, rawContact?: string): string {
  if (phoneDigits && phoneDigits.length >= 7) {
    return phoneDigits.startsWith('+') ? phoneDigits : `+${phoneDigits}`;
  }
  const fallback = (rawContact || '').replace(/[^0-9+]/g, '').trim();
  return fallback.length >= 7 ? fallback : '';
}

/**
 * Resolves a factory/customer phone number by name or explicit override.
 */
export function resolveFactorySmsTarget(
  factoryName?: string,
  factories?: Factory[],
  phoneOverride?: string
): { rawContact: string; phoneDigits: string; smsTarget: string } {
  const overrideTrimmed = (phoneOverride || '').trim();
  if (overrideTrimmed) {
    const digits = formatWhatsAppPhone(overrideTrimmed);
    return {
      rawContact: overrideTrimmed,
      phoneDigits: digits,
      smsTarget: formatSmsRecipient(digits, overrideTrimmed)
    };
  }
  const nameLower = (factoryName || '').trim().toLowerCase();
  const matched =
    nameLower && factories?.length
      ? factories.find(f => f.name.trim().toLowerCase() === nameLower && f.contact && f.contact.trim())
      : undefined;
  const rawContact = matched?.contact?.trim() || '';
  const phoneDigits = formatWhatsAppPhone(rawContact);
  return {
    rawContact,
    phoneDigits,
    smsTarget: formatSmsRecipient(phoneDigits, rawContact)
  };
}

/**
 * Formats a short, plain-text cellular SMS summary showing items, total, paid, and remaining balance due.
 */
export function formatOrderSmsMessage({
  transaction,
  customerPayments,
  companyName,
  variant = 'order'
}: FormatSmsOrderOptions): string {
  const brand = (companyName || 'Falcon Rod Maker').trim();
  const docLabel = variant === 'invoice' ? `Invoice #${transaction.id}` : `Order #${transaction.id}`;
  const customerLabel = transaction.factory?.trim() || 'Walk-in';

  const items = parseTransactionItems(transaction);
  const totalPcs =
    items.reduce((sum, item) => sum + (item.qty || 1), 0) || transaction.itemCount || 1;

  const previewItems = items.slice(0, 3).map(item => {
    const cleanSize = item.size && item.size !== '-' && item.size !== '—' ? ` ${item.size}` : '';
    return `${item.qty}x ${item.name}${cleanSize}`;
  });
  const extraCount = items.length - previewItems.length;
  const itemsSummary =
    previewItems.join(', ') + (extraCount > 0 ? `, +${extraCount} more` : '');

  const { totalPaid, due, paymentStatusLabel } = computeOrderFinancialSummary(
    transaction,
    customerPayments
  );

  return [
    `${brand.toUpperCase()} - ${docLabel} (${transaction.date})`,
    `Customer: ${customerLabel}`,
    `Items (${totalPcs} pcs): ${itemsSummary}`,
    `Total: ${fmt(transaction.total)}`,
    `Paid: ${fmt(totalPaid)}`,
    `Remaining: ${fmt(due)} (${paymentStatusLabel})`
  ].join('\n');
}

/**
 * Formats short Customer Khata account statistics or by-order pending breakdown for offline cellular SMS.
 */
export function formatCustomerAccountSmsMessage({
  factoryName,
  totalDebits,
  totalCredits,
  netBalance,
  ledgerEntries = [],
  transactions = [],
  customerPayments = [],
  companyName,
  mode = 'account'
}: FormatCustomerAccountSmsOptions): string {
  const brand = (companyName || 'Falcon Rod Maker').trim();
  const nameLower = factoryName.trim().toLowerCase();

  const balanceLabel =
    netBalance > 0
      ? `${fmt(netBalance)} (Pending Due)`
      : netBalance < 0
      ? `${fmt(Math.abs(netBalance))} (Credit Advance)`
      : `${fmt(0)} (Settled)`;

  // Find matching orders with unpaid/pending balance
  const customerOrders = transactions.filter(
    t => (t.factory || '').trim().toLowerCase() === nameLower
  );
  const pendingOrders = customerOrders
    .map(txn => {
      const fin = computeOrderFinancialSummary(txn, customerPayments);
      return { txn, ...fin };
    })
    .filter(item => item.due > 0);

  if (mode === 'pending_orders') {
    const header = [
      `${brand.toUpperCase()} - PENDING ORDERS SMS`,
      `Account: ${factoryName}`
    ];

    if (pendingOrders.length > 0) {
      const maxShown = 5;
      const lines = pendingOrders.slice(0, maxShown).map(({ txn, totalPaid, due }) => {
        return `#${txn.id} (${txn.date}): Total ${fmt(txn.total)} | Paid ${fmt(totalPaid)} | Due ${fmt(due)}`;
      });
      if (pendingOrders.length > maxShown) {
        const restDue = pendingOrders.slice(maxShown).reduce((s, o) => s + o.due, 0);
        lines.push(`+${pendingOrders.length - maxShown} more pending orders (${fmt(restDue)} due)`);
      }
      const totalOrdersDue = pendingOrders.reduce((s, o) => s + o.due, 0);
      return [
        ...header,
        `Pending Orders (${pendingOrders.length}):`,
        ...lines,
        `Orders Pending: ${fmt(totalOrdersDue)}`,
        `Closing Balance: ${balanceLabel}`
      ].join('\n');
    }

    // Fallback to recent billed/debit Khata entries when no order objects match
    const debitEntries = ledgerEntries.filter(e => (e.debit || 0) > 0);
    if (debitEntries.length > 0) {
      const recentDebits = debitEntries.slice(-4).map(e => {
        const shortDesc = (e.desc || 'Invoice').slice(0, 32);
        return `• ${e.date}: ${shortDesc} - ${fmt(e.debit)}`;
      });
      return [
        ...header,
        `Recent Billed Entries:`,
        ...recentDebits,
        `Total Invoiced: ${fmt(totalDebits)} | Paid: ${fmt(totalCredits)}`,
        `Closing Balance: ${balanceLabel}`
      ].join('\n');
    }

    return [
      ...header,
      `No pending unpaid orders found.`,
      `Total Invoiced: ${fmt(totalDebits)} | Paid: ${fmt(totalCredits)}`,
      `Closing Balance: ${balanceLabel}`
    ].join('\n');
  }

  // Default: compact Account Statistics summary
  const lines = [
    `${brand.toUpperCase()} - ACCOUNT SUMMARY`,
    `Account: ${factoryName}`,
    `Total Invoiced: ${fmt(totalDebits)}`,
    `Total Received: ${fmt(totalCredits)}`,
    `Closing Balance: ${balanceLabel}`
  ];

  if (pendingOrders.length > 0) {
    const topOrders = pendingOrders
      .slice(0, 3)
      .map(o => `#${o.txn.id} (${fmt(o.due)})`)
      .join(', ');
    const moreText = pendingOrders.length > 3 ? `, +${pendingOrders.length - 3} more` : '';
    lines.push(`Pending Orders (${pendingOrders.length}): ${topOrders}${moreText}`);
  } else if (ledgerEntries.length > 0) {
    const latest = ledgerEntries[ledgerEntries.length - 1];
    const amtText =
      latest.credit > 0
        ? `Paid ${fmt(latest.credit)}`
        : latest.debit > 0
        ? `Billed ${fmt(latest.debit)}`
        : '';
    if (amtText) {
      lines.push(`Last Entry (${latest.date}): ${amtText}`);
    }
  }

  return lines.join('\n');
}

/**
 * Formats a short cellular SMS summary for a single Khata ledger entry / order row.
 */
export function formatLedgerEntrySmsMessage({
  factoryName,
  entry,
  closingBalance,
  companyName
}: FormatLedgerEntrySmsOptions): string {
  const brand = (companyName || 'Falcon Rod Maker').trim();
  const balLabel =
    closingBalance > 0
      ? `${fmt(closingBalance)} (Pending Due)`
      : closingBalance < 0
      ? `${fmt(Math.abs(closingBalance))} (Advance)`
      : `${fmt(0)} (Settled)`;

  const lines = [
    `${brand.toUpperCase()} - KHATA UPDATE`,
    `Account: ${factoryName}`,
    `Date: ${entry.date}${entry.time ? ` ${entry.time}` : ''}`,
    `Entry: ${(entry.desc || 'Ledger Entry').slice(0, 60)}`
  ];
  if (entry.debit > 0) lines.push(`Billed (Dr): ${fmt(entry.debit)}`);
  if (entry.credit > 0) {
    lines.push(`Paid (Cr): ${fmt(entry.credit)}${entry.method ? ` (${entry.method})` : ''}`);
  }
  lines.push(`Closing Balance: ${balLabel}`);
  return lines.join('\n');
}

/**
 * Formats a short cellular SMS summary for a filtered list of pending/unpaid orders.
 */
export function formatMultiplePendingOrdersSms({
  transactions,
  customerPayments,
  customerLabel,
  companyName
}: {
  transactions: Transaction[];
  customerPayments: CustomerPayment[];
  customerLabel?: string;
  companyName?: string;
}): string {
  const brand = (companyName || 'Falcon Rod Maker').trim();
  const pendingList = transactions
    .map(txn => ({ txn, ...computeOrderFinancialSummary(txn, customerPayments) }))
    .filter(item => item.due > 0 || !item.txn.confirmed);

  const sourceList =
    pendingList.length > 0
      ? pendingList
      : transactions.map(txn => ({ txn, ...computeOrderFinancialSummary(txn, customerPayments) }));

  const totalVal = sourceList.reduce((s, o) => s + o.txn.total, 0);
  const totalPaid = sourceList.reduce((s, o) => s + o.totalPaid, 0);
  const totalDue = sourceList.reduce((s, o) => s + o.due, 0);

  const previewLines = sourceList.slice(0, 4).map(({ txn, due }) => {
    const cust = !customerLabel && txn.factory ? ` ${txn.factory}` : '';
    return `#${txn.id}${cust}: Total ${fmt(txn.total)} | Due ${fmt(due)}`;
  });
  const extra =
    sourceList.length > 4 ? `+${sourceList.length - 4} more orders` : '';

  return [
    `${brand.toUpperCase()} - PENDING ORDERS SUMMARY`,
    ...(customerLabel ? [`Customer: ${customerLabel}`] : []),
    `Orders (${sourceList.length}):`,
    ...previewLines,
    ...(extra ? [extra] : []),
    `Total: ${fmt(totalVal)} | Paid: ${fmt(totalPaid)}`,
    `Total Pending Due: ${fmt(totalDue)}`
  ].join('\n');
}

/**
 * Synthesizes a compact plain-text SMS summary from any exported PDF/JPG/CSV document metadata.
 */
export function formatExportSummarySmsMessage(options: {
  fileName: string;
  companyName?: string;
  tableData?: {
    title?: string;
    headers?: string[];
    rows?: (string | number)[][];
    footer?: string;
    subtitle?: string;
    customNote?: string;
    companyName?: string;
  };
  rawContent?: string;
}): string {
  const brand = (options.tableData?.companyName || options.companyName || 'Falcon Rod Maker').trim();
  const title = (options.tableData?.title || options.fileName.replace(/\.(pdf|jpg|jpeg|csv)$/i, ''))
    .replace(/_/g, ' ')
    .trim();

  const lines: string[] = [`${brand.toUpperCase()} - ${title}`];

  if (options.tableData?.customNote) {
    lines.push(options.tableData.customNote.trim());
  }

  const rows = options.tableData?.rows || [];
  if (rows.length > 0) {
    lines.push(`Entries: ${rows.length}`);
    const lastRows = rows.slice(-3);
    lastRows.forEach(r => {
      const cells = r.map(c => String(c ?? '').trim()).filter(Boolean);
      if (cells.length > 0) {
        lines.push(`• ${cells.slice(0, 4).join(' | ').slice(0, 75)}`);
      }
    });
  }

  if (options.tableData?.footer) {
    const cleanFooter = options.tableData.footer.replace(/\s+/g, ' ').trim();
    if (cleanFooter) lines.push(cleanFooter.slice(0, 140));
  } else if (lines.length <= 2 && options.rawContent) {
    const contentLines = options.rawContent
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    if (contentLines.length > 1) {
      lines.push(`Records: ${Math.max(1, contentLines.length - 1)}`);
      lines.push(contentLines[contentLines.length - 1].slice(0, 120));
    }
  }

  return lines.join('\n');
}

export const SMS_CUSTOMER_TYPES = [
  'All Customers',
  'Factory / Wholesale',
  'Dealer / Distributor',
  'Retail / Shop',
  'VIP Account',
  'Walk-in'
] as const;

export interface ProductSmsAvailabilityPreset {
  id: string;
  label: string;
  template: string;
  customerType?: string;
  customBody?: string;
  isCustom?: boolean;
}

export interface ProductSpecSmsParams {
  product: Product;
  companyName?: string;
  lengthInches: number;
  diameterLabel: string;
  diameterMm: string;
  wallMm: number;
  gauge: string;
  colorName: string;
  unitWeightKg: number;
  ratePerKg: number;
  clampLabel: string;
  threadLabel: string;
  availabilityTemplate?: string;
}

export const DEFAULT_PRODUCT_SMS_PRESETS: ProductSmsAvailabilityPreset[] = [
  {
    id: 'live_stock',
    label: 'Auto Stock',
    customerType: 'All Customers',
    template: ''
  },
  {
    id: 'ready_dispatch',
    label: 'Ready Dispatch',
    customerType: 'All Customers',
    template: 'In Stock & Ready for Same-Day Dispatch'
  },
  {
    id: 'made_to_order',
    label: 'Made to Order',
    customerType: 'Factory / Wholesale',
    template: 'Made to Order — Ready in 2-3 Days'
  },
  {
    id: 'bulk_lot',
    label: 'Bulk Factory Lot',
    customerType: 'Factory / Wholesale',
    template: 'Bulk Factory Lot Available — Special Rate on 50+ pcs'
  },
  {
    id: 'limited_reserve',
    label: 'Limited Stock',
    customerType: 'Dealer / Distributor',
    template: 'Limited Stock Remaining — Confirm Order to Reserve'
  },
  {
    id: 'restocking',
    label: 'Next Batch',
    customerType: 'Retail / Shop',
    template: 'Restocking Soon — Pre-Book Next Production Batch'
  }
];

function resolveProductStockStatusText(product: Product): string {
  const stockQty = typeof product.stock === 'number' ? product.stock : undefined;
  return stockQty === undefined
    ? 'Available (Ready / Made to Order)'
    : stockQty <= 0
    ? 'Out of Stock (Made to Order)'
    : product.reorderLevel && stockQty <= product.reorderLevel
    ? `Low Stock (${stockQty} pcs ready)`
    : `In Stock (${stockQty} pcs ready)`;
}

/**
 * Formats product stock availability and full engineering specifications for instant cellular SMS dispatch.
 */
export function formatProductSpecSmsMessage({
  product,
  companyName,
  lengthInches,
  diameterLabel,
  diameterMm,
  wallMm,
  gauge,
  colorName,
  unitWeightKg,
  ratePerKg,
  clampLabel,
  threadLabel,
  availabilityTemplate
}: ProductSpecSmsParams): string {
  const brand = (companyName || 'Falcon Rod Maker').trim();
  const stockQty = typeof product.stock === 'number' ? product.stock : undefined;
  const autoStockStatus = resolveProductStockStatusText(product);

  const customAvail = (availabilityTemplate || '').trim();
  const stockLine = customAvail
    ? stockQty !== undefined && stockQty > 0
      ? `Stock: ${customAvail} (${stockQty} pcs)`
      : `Stock: ${customAvail}`
    : `Stock: ${autoStockStatus}`;

  return [
    `${brand.toUpperCase()} - PRODUCT SPEC & STOCK`,
    `Item: ${product.name} (${product.cat})`,
    `Size: ${lengthInches}" (${Math.round(lengthInches * 25.4)}mm) · OD ${diameterLabel} (${diameterMm}mm)`,
    `Gauge & Wall: ${gauge} (${wallMm.toFixed(2)}mm) · Finish: ${colorName}`,
    `Hardware: ${clampLabel} · ${threadLabel}`,
    `Weight & Rate: ${unitWeightKg.toFixed(2)} kg/pc · ${fmt(product.price)}/pc (${fmt(ratePerKg)}/kg)`,
    stockLine
  ].join('\n');
}

/**
 * Renders a saved custom SMS template (full body or availability line) with live product metrics.
 */
export function renderProductSmsPresetMessage(
  preset: ProductSmsAvailabilityPreset,
  params: ProductSpecSmsParams
): string {
  const body = (preset.customBody || '').trim();
  if (!body) {
    return formatProductSpecSmsMessage({
      ...params,
      availabilityTemplate: preset.template
    });
  }

  const brand = (params.companyName || 'Falcon Rod Maker').trim();
  const stockText = params.availabilityTemplate?.trim() || preset.template.trim() || resolveProductStockStatusText(params.product);
  const replacements: Record<string, string> = {
    '{brand}': brand.toUpperCase(),
    '{product}': params.product.name,
    '{cat}': params.product.cat,
    '{size}': `${params.lengthInches}" (${Math.round(params.lengthInches * 25.4)}mm)`,
    '{diameter}': `${params.diameterLabel} (${params.diameterMm}mm)`,
    '{gauge}': `${params.gauge} (${params.wallMm.toFixed(2)}mm)`,
    '{finish}': params.colorName,
    '{clamp}': params.clampLabel,
    '{thread}': params.threadLabel,
    '{weight}': `${params.unitWeightKg.toFixed(2)} kg`,
    '{price}': fmt(params.product.price),
    '{ratePerKg}': `${fmt(params.ratePerKg)}/kg`,
    '{stock}': stockText
  };

  let rendered = body;
  Object.entries(replacements).forEach(([token, val]) => {
    rendered = rendered.split(token).join(val);
  });
  return rendered;
}

/**
 * Builds an Android & iOS compatible `sms:` URI using percent-encoding (no `+` spaces).
 */
export function buildSmsShareUrl(message: string, smsTarget?: string): string {
  const target = (smsTarget || '').trim();
  const isIos =
    typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent || '');
  const separator = target && isIos ? '&' : '?';
  return `sms:${target}${separator}body=${encodeURIComponent(message)}`;
}

/**
 * Launches the device's cellular SMS app with custom summary text and optional recipient number.
 */
export async function shareCustomTextViaSms({
  message,
  smsTarget
}: {
  message: string;
  smsTarget?: string;
}): Promise<{ message: string; smsTarget: string; url: string }> {
  const cleanTarget = (smsTarget || '').trim();
  const url = buildSmsShareUrl(message, cleanTarget);
  await openExternalUrl(url, 'sms');
  return { message, smsTarget: cleanTarget, url };
}

/**
 * Opens the device's default cellular Messages / SMS app pre-filled with the short order & balance summary.
 */
export async function shareOrderViaSms(
  options: ShareOrderSmsOptions
): Promise<ShareOrderSmsResult> {
  const message = formatOrderSmsMessage(options);
  const { rawContact, phoneDigits } = resolveOrderClientContact(
    options.transaction,
    options.factories,
    options.phoneOverride
  );
  const smsTarget = formatSmsRecipient(phoneDigits, rawContact);
  const url = buildSmsShareUrl(message, smsTarget);

  await openExternalUrl(url, 'sms');

  return {
    message,
    phoneDigits,
    displayPhone: rawContact,
    smsTarget,
    url
  };
}

export type SmsLedgerCategory =
  | 'overview'
  | 'factories'
  | 'raw_material'
  | 'labour'
  | 'paint'
  | 'scrap'
  | 'custom_ledger'
  | 'withdrawal'
  | 'expenses'
  | 'cheques'
  | 'investors'
  | 'stock';

export interface LedgerSmsTemplate {
  id: string;
  label: string;
  category: SmsLedgerCategory | 'all';
  customerType: string;
  body: string;
  isCustom?: boolean;
}

export type SmsDeliveryStatus = 'sent' | 'delivered' | 'failed';

export interface SmsDispatchLogItem {
  id: string;
  timestamp: string;
  recipientName: string;
  recipientPhone: string;
  ledgerCategory: SmsLedgerCategory;
  ledgerLabel: string;
  message: string;
  deliveryStatus?: SmsDeliveryStatus;
}

export const LEDGER_SMS_TEMPLATES_KEY = 'falcon_ledger_sms_templates_v1';
export const SMS_DISPATCH_HISTORY_KEY = 'falcon_sms_dispatch_history_v1';

export const DEFAULT_LEDGER_SMS_TEMPLATES: LedgerSmsTemplate[] = [
  {
    id: 'std_account_reminder',
    label: 'Polite Payment Reminder',
    category: 'all',
    customerType: 'Factory / Wholesale',
    body: 'Assalam-o-Alaikum {party},\n{summary}\nKindly confirm & schedule balance settlement at your earliest convenience. — {brand}'
  },
  {
    id: 'std_dispatch_update',
    label: 'Stock / Dispatch Confirmation',
    category: 'all',
    customerType: 'Dealer / Distributor',
    body: '{brand} DISPATCH & LEDGER UPDATE\nAccount: {party}\n{summary}\nThank you for your business!'
  },
  {
    id: 'std_worker_salary',
    label: 'Worker Wage / Hazri Slip',
    category: 'labour',
    customerType: 'All Customers',
    body: '{brand} LABOUR WAGE SLIP\nWorker: {party}\n{summary}\nContact workshop supervisor for verification.'
  },
  {
    id: 'std_supplier_purchase',
    label: 'Raw Material Purchase Ack',
    category: 'raw_material',
    customerType: 'Factory / Wholesale',
    body: '{brand} RAW MATERIAL ACCOUNT\nSupplier: {party}\n{summary}\nVerified by Store & Gate Pass Desk.'
  },
  {
    id: 'std_painter_wip',
    label: 'Paint Booth WIP & Bill',
    category: 'paint',
    customerType: 'Factory / Wholesale',
    body: '{brand} PAINT LEDGER\nPainter: {party}\n{summary}'
  },
  {
    id: 'std_scrap_note',
    label: 'Scrap Sale & Balance',
    category: 'scrap',
    customerType: 'Dealer / Distributor',
    body: '{brand} SCRAP LEDGER\nBuyer: {party}\n{summary}'
  }
];

export function loadLedgerSmsTemplates(): LedgerSmsTemplate[] {
  try {
    const raw = localStorage.getItem(LEDGER_SMS_TEMPLATES_KEY);
    if (!raw) return DEFAULT_LEDGER_SMS_TEMPLATES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_LEDGER_SMS_TEMPLATES;
  } catch {
    return DEFAULT_LEDGER_SMS_TEMPLATES;
  }
}

export function saveLedgerSmsTemplates(templates: LedgerSmsTemplate[]): void {
  try {
    localStorage.setItem(LEDGER_SMS_TEMPLATES_KEY, JSON.stringify(templates));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSmsDispatchHistory(): SmsDispatchLogItem[] {
  try {
    const raw = localStorage.getItem(SMS_DISPATCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendSmsDispatchHistory(item: Omit<SmsDispatchLogItem, 'id' | 'timestamp'>): SmsDispatchLogItem[] {
  const existing = loadSmsDispatchHistory();
  const next: SmsDispatchLogItem[] = [
    {
      ...item,
      deliveryStatus: item.deliveryStatus || 'sent',
      id: `smslog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString()
    },
    ...existing
  ].slice(0, 60);
  try {
    localStorage.setItem(SMS_DISPATCH_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function updateSmsDispatchStatus(
  id: string,
  deliveryStatus: SmsDeliveryStatus
): SmsDispatchLogItem[] {
  const existing = loadSmsDispatchHistory();
  const next = existing.map(entry =>
    entry.id === id ? { ...entry, deliveryStatus } : entry
  );
  try {
    localStorage.setItem(SMS_DISPATCH_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function applyLedgerSmsTemplate(
  templateBody: string,
  context: {
    brand: string;
    party: string;
    ledgerTitle: string;
    summary: string;
    balance?: string;
    date?: string;
  }
): string {
  let out = templateBody;
  const tokens: Record<string, string> = {
    '{brand}': context.brand.toUpperCase(),
    '{party}': context.party || 'Valued Partner',
    '{ledger}': context.ledgerTitle,
    '{summary}': context.summary,
    '{balance}': context.balance || '',
    '{date}': context.date || new Date().toISOString().slice(0, 10)
  };
  Object.entries(tokens).forEach(([k, v]) => {
    out = out.split(k).join(v);
  });
  return out;
}

export function formatRawSupplierSmsMessage(params: {
  companyName?: string;
  supplierName: string;
  totalPurchased: number;
  totalPaid: number;
  netPayable: number;
  entries?: Array<{
    date: string;
    desc: string;
    stockName?: string;
    weightIn?: number;
    itemsIn?: number;
    debit: number;
    credit: number;
  }>;
  includeRecentEntries?: boolean;
}): string {
  const brand = (params.companyName || 'Falcon Rod Maker').trim();
  const entries = params.entries || [];
  const totalKg = entries.reduce((s, e) => s + (Number(e.weightIn) || 0), 0);
  const totalPcs = entries.reduce((s, e) => s + (Number(e.itemsIn) || 0), 0);
  const balLabel =
    params.netPayable > 0
      ? `${fmt(params.netPayable)} (Payable to Supplier)`
      : params.netPayable < 0
      ? `${fmt(Math.abs(params.netPayable))} (Advance Paid)`
      : `${fmt(0)} (Settled)`;

  const lines = [
    `${brand.toUpperCase()} - RAW MATERIAL LEDGER`,
    `Supplier: ${params.supplierName}`,
    `Total Material Received: ${fmt(params.totalPurchased)}`,
    `Total Paid: ${fmt(params.totalPaid)}`,
    `Net Balance: ${balLabel}`
  ];

  if (totalKg > 0 || totalPcs > 0) {
    const qtyParts: string[] = [];
    if (totalKg > 0) qtyParts.push(`${totalKg.toFixed(1)} kg`);
    if (totalPcs > 0) qtyParts.push(`${totalPcs} pcs`);
    lines.push(`Material Volume: ${qtyParts.join(' · ')}`);
  }

  if (params.includeRecentEntries !== false && entries.length > 0) {
    const recent = entries.slice(-3);
    lines.push('Recent Entries:');
    recent.forEach(e => {
      const label = (e.stockName || e.desc || 'Entry').slice(0, 28);
      const amt = e.credit > 0 ? `In ${fmt(e.credit)}` : `Paid ${fmt(e.debit)}`;
      lines.push(`• ${e.date}: ${label} (${amt})`);
    });
  }

  return lines.join('\n');
}

export function formatRawStockSmsMessage(params: {
  companyName?: string;
  rawStock: Array<{
    name: string;
    weight?: number;
    items?: number;
    quantity?: number;
    unit?: string;
    lowStockThreshold?: number;
    reorderLevel?: number;
  }>;
}): string {
  const brand = (params.companyName || 'Falcon Rod Maker').trim();
  const items = params.rawStock || [];
  if (items.length === 0) {
    return `${brand.toUpperCase()} - RAW MATERIAL STOCK\nNo raw material items recorded yet.`;
  }

  const lines = [`${brand.toUpperCase()} - RAW MATERIAL STOCK (${items.length} items)`];
  items.slice(0, 8).forEach(r => {
    const qtyVal = r.unit === 'kg' ? r.weight ?? 0 : r.quantity ?? r.items ?? r.weight ?? 0;
    const unitLabel = r.unit || (r.weight ? 'kg' : 'pcs');
    const thresh = r.lowStockThreshold || r.reorderLevel || 0;
    const lowTag = thresh > 0 && qtyVal <= thresh ? ' [LOW]' : '';
    lines.push(`• ${r.name}: ${qtyVal} ${unitLabel}${lowTag}`);
  });
  if (items.length > 8) {
    lines.push(`+${items.length - 8} more raw materials in store`);
  }
  return lines.join('\n');
}

export function formatWorkerLabourSmsMessage(params: {
  companyName?: string;
  workerName: string;
  workType?: string;
  rateType?: string;
  totalEarned: number;
  totalPaid: number;
  netPayable: number;
  presentDays?: number;
  halfDays?: number;
  totalItemPieces?: number;
  recentEntries?: Array<{ date: string; desc?: string; note?: string; debit: number; credit: number }>;
  includeRecentEntries?: boolean;
}): string {
  const brand = (params.companyName || 'Falcon Rod Maker').trim();
  const balLabel =
    params.netPayable > 0
      ? `${fmt(params.netPayable)} (Payable Wage)`
      : params.netPayable < 0
      ? `${fmt(Math.abs(params.netPayable))} (Advance Taken)`
      : `${fmt(0)} (Settled)`;

  const lines = [
    `${brand.toUpperCase()} - LABOUR LEDGER`,
    `Worker: ${params.workerName}${params.workType ? ` (${params.workType})` : ''}`,
    `Earned Wages: ${fmt(params.totalEarned)}`,
    `Paid / Advance: ${fmt(params.totalPaid)}`,
    `Net Balance: ${balLabel}`
  ];

  const metrics: string[] = [];
  if (params.presentDays) metrics.push(`${params.presentDays} Full Days`);
  if (params.halfDays) metrics.push(`${params.halfDays} Half Days`);
  if (params.totalItemPieces) metrics.push(`${params.totalItemPieces} pcs output`);
  if (metrics.length > 0) lines.push(`Attendance & Output: ${metrics.join(' · ')}`);

  if (params.includeRecentEntries !== false && params.recentEntries && params.recentEntries.length > 0) {
    lines.push('Recent Logs:');
    params.recentEntries.slice(-3).forEach(e => {
      const label = (e.note || e.desc || 'Log').slice(0, 28);
      const val = e.credit > 0 ? `+${fmt(e.credit)}` : `-${fmt(e.debit)}`;
      lines.push(`• ${e.date}: ${label} (${val})`);
    });
  }

  return lines.join('\n');
}

export function formatPainterSmsMessage(params: {
  companyName?: string;
  painterName: string;
  totalWork: number;
  totalPaid: number;
  netPayable: number;
  dispatchedPcs?: number;
  receivedPcs?: number;
  activeWipPcs?: number;
  rejectedPcs?: number;
  recentEntries?: Array<{ date: string; desc: string; debit: number; credit: number }>;
  includeRecentEntries?: boolean;
}): string {
  const brand = (params.companyName || 'Falcon Rod Maker').trim();
  const balLabel =
    params.netPayable > 0
      ? `${fmt(params.netPayable)} (Owed to Painter)`
      : params.netPayable < 0
      ? `${fmt(Math.abs(params.netPayable))} (Advance Paid)`
      : `${fmt(0)} (Settled)`;

  const lines = [
    `${brand.toUpperCase()} - PAINT LEDGER`,
    `Painter: ${params.painterName}`,
    `Total Paint Work: ${fmt(params.totalWork)}`,
    `Total Paid: ${fmt(params.totalPaid)}`,
    `Net Balance: ${balLabel}`
  ];

  if ((params.dispatchedPcs || 0) > 0 || (params.receivedPcs || 0) > 0) {
    lines.push(
      `WIP Booth: Out ${params.dispatchedPcs || 0} pcs · In ${params.receivedPcs || 0} pcs · Pending ${params.activeWipPcs || 0} pcs${
        params.rejectedPcs ? ` · Rej ${params.rejectedPcs}` : ''
      }`
    );
  }

  if (params.includeRecentEntries !== false && params.recentEntries && params.recentEntries.length > 0) {
    lines.push('Recent Logs:');
    params.recentEntries.slice(-3).forEach(e => {
      const val = e.credit > 0 ? `Bill ${fmt(e.credit)}` : `Paid ${fmt(e.debit)}`;
      lines.push(`• ${e.date}: ${e.desc.slice(0, 26)} (${val})`);
    });
  }

  return lines.join('\n');
}

export function formatScrapBuyerSmsMessage(params: {
  companyName?: string;
  buyerName: string;
  totalBilled: number;
  totalCollected: number;
  netBalance: number;
  totalWeightKg?: number;
  recentEntries?: Array<{ date: string; desc: string; weight?: number; debit: number; credit: number }>;
  includeRecentEntries?: boolean;
}): string {
  const brand = (params.companyName || 'Falcon Rod Maker').trim();
  const balLabel =
    params.netBalance > 0
      ? `${fmt(params.netBalance)} (Receivable Due)`
      : params.netBalance < 0
      ? `${fmt(Math.abs(params.netBalance))} (Advance Received)`
      : `${fmt(0)} (Settled)`;

  const lines = [
    `${brand.toUpperCase()} - SCRAP LEDGER`,
    `Buyer: ${params.buyerName}`,
    `Total Scrap Sold: ${fmt(params.totalBilled)}`,
    `Total Collected: ${fmt(params.totalCollected)}`,
    `Net Balance: ${balLabel}`
  ];

  if (params.totalWeightKg && params.totalWeightKg > 0) {
    lines.push(`Total Weight Sold: ${params.totalWeightKg.toFixed(1)} kg`);
  }

  if (params.includeRecentEntries !== false && params.recentEntries && params.recentEntries.length > 0) {
    lines.push('Recent Entries:');
    params.recentEntries.slice(-3).forEach(e => {
      const val = e.debit > 0 ? `Sold ${fmt(e.debit)}` : `Paid ${fmt(e.credit)}`;
      lines.push(`• ${e.date}: ${e.desc.slice(0, 26)} (${val})`);
    });
  }

  return lines.join('\n');
}

export function formatCustomLedgerSmsMessage(params: {
  companyName?: string;
  ledgerName: string;
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
  selfWeightStock?: number;
  recentEntries?: Array<{ date: string; desc: string; debit: number; credit: number }>;
  includeRecentEntries?: boolean;
}): string {
  const brand = (params.companyName || 'Falcon Rod Maker').trim();
  const balLabel =
    params.netBalance > 0
      ? `${fmt(params.netBalance)} (Dr Balance)`
      : params.netBalance < 0
      ? `${fmt(Math.abs(params.netBalance))} (Cr Balance)`
      : `${fmt(0)} (Settled)`;

  const lines = [
    `${brand.toUpperCase()} - ${params.ledgerName.toUpperCase()}`,
    `Total Debit: ${fmt(params.totalDebit)}`,
    `Total Credit: ${fmt(params.totalCredit)}`,
    `Net Balance: ${balLabel}`
  ];

  if (params.selfWeightStock !== undefined && params.selfWeightStock > 0) {
    lines.push(`Remaining Self-Weight Stock: ${params.selfWeightStock.toFixed(2)} kg`);
  }

  if (params.includeRecentEntries !== false && params.recentEntries && params.recentEntries.length > 0) {
    lines.push('Recent Entries:');
    params.recentEntries.slice(-3).forEach(e => {
      const val = e.debit > 0 ? `Dr ${fmt(e.debit)}` : `Cr ${fmt(e.credit)}`;
      lines.push(`• ${e.date}: ${e.desc.slice(0, 26)} (${val})`);
    });
  }

  return lines.join('\n');
}

export function formatDailyOwnerDigestSmsMessage(params: {
  companyName?: string;
  date: string;
  todayRevenue: number;
  todayOrders: number;
  totalReceivables: number;
  debtorCount: number;
  chequeIssueCount: number;
  chequeIssueAmount: number;
  pendingGatePasses: number;
  topDebtors?: Array<{ name: string; balance: number }>;
}): string {
  const brand = (params.companyName || 'Falcon Rod Maker').trim();
  const lines = [
    `${brand.toUpperCase()} - DAILY OWNER DIGEST (${params.date})`,
    `Today's Orders: ${params.todayOrders} · Revenue: ${fmt(params.todayRevenue)}`,
    `Receivables Due: ${fmt(params.totalReceivables)} (${params.debtorCount} accounts)`,
    `Cheque Issues (Overdue/Bounced): ${params.chequeIssueCount} (${fmt(params.chequeIssueAmount)})`,
    `Pending Gate Passes: ${params.pendingGatePasses}`
  ];

  if (params.topDebtors && params.topDebtors.length > 0) {
    lines.push('Top Due Accounts:');
    params.topDebtors.slice(0, 3).forEach(d => {
      lines.push(`• ${d.name}: ${fmt(d.balance)}`);
    });
  }

  return lines.join('\n');
}


