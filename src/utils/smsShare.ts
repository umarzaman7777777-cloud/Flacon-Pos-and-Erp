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

export interface ProductSmsAvailabilityPreset {
  id: string;
  label: string;
  template: string;
  isCustom?: boolean;
}

export const DEFAULT_PRODUCT_SMS_PRESETS: ProductSmsAvailabilityPreset[] = [
  {
    id: 'live_stock',
    label: 'Auto Stock',
    template: ''
  },
  {
    id: 'ready_dispatch',
    label: 'Ready Dispatch',
    template: 'In Stock & Ready for Same-Day Dispatch'
  },
  {
    id: 'made_to_order',
    label: 'Made to Order',
    template: 'Made to Order — Ready in 2-3 Days'
  },
  {
    id: 'bulk_lot',
    label: 'Bulk Factory Lot',
    template: 'Bulk Factory Lot Available — Special Rate on 50+ pcs'
  },
  {
    id: 'limited_reserve',
    label: 'Limited Stock',
    template: 'Limited Stock Remaining — Confirm Order to Reserve'
  },
  {
    id: 'restocking',
    label: 'Next Batch',
    template: 'Restocking Soon — Pre-Book Next Production Batch'
  }
];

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
}: {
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
}): string {
  const brand = (companyName || 'Falcon Rod Maker').trim();
  const stockQty = typeof product.stock === 'number' ? product.stock : undefined;
  const autoStockStatus =
    stockQty === undefined
      ? 'Available (Ready / Made to Order)'
      : stockQty <= 0
      ? 'Out of Stock (Made to Order)'
      : product.reorderLevel && stockQty <= product.reorderLevel
      ? `Low Stock (${stockQty} pcs ready)`
      : `In Stock (${stockQty} pcs ready)`;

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
