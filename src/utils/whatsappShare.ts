import { Capacitor } from '@capacitor/core';
import { CustomerPayment, Factory, Transaction } from '../types';
import { fmt, formatTime12 } from './helpers';
import { openExternalUrl } from './openExternalUrl';
import { parseTransactionItems } from './transactionPdf';

export type WhatsAppShareVariant = 'order' | 'invoice';

export interface FormatWhatsAppOrderOptions {
  transaction: Transaction;
  customerPayments: CustomerPayment[];
  companyName?: string;
  variant?: WhatsAppShareVariant;
}

export interface ShareOrderWhatsAppOptions extends FormatWhatsAppOrderOptions {
  factories?: Factory[];
  phoneOverride?: string;
}

export interface ShareOrderWhatsAppResult {
  message: string;
  phoneDigits: string;
  displayPhone: string;
  url: string;
  method: 'capacitor-native' | 'mobile-scheme' | 'desktop-link';
}

export function formatWhatsAppPhone(rawPhone?: string | null): string {
  if (!rawPhone) return '';
  let digits = String(rawPhone).replace(/[^0-9]/g, '');
  if (!digits || digits.length < 7) return '';

  // Normalize international 00 prefix (e.g. 00923001234567 -> 923001234567)
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Normalize Pakistani local mobile numbers (03XXXXXXXXX or 3XXXXXXXXX -> 923XXXXXXXXX)
  if (digits.startsWith('03') && digits.length >= 10) {
    digits = '92' + digits.slice(1);
  } else if (digits.startsWith('3') && digits.length === 10) {
    digits = '92' + digits;
  } else if (digits.startsWith('0') && digits.length === 10) {
    // Pakistani landline like 053-3512345 -> 92533512345
    digits = '92' + digits.slice(1);
  }

  return digits.length >= 7 ? digits : '';
}

export function resolveOrderClientContact(
  transaction: Transaction,
  factories?: Factory[],
  phoneOverride?: string
): { rawContact: string; phoneDigits: string } {
  if (phoneOverride && phoneOverride.trim()) {
    const cleanOverride = formatWhatsAppPhone(phoneOverride);
    if (cleanOverride) {
      return { rawContact: phoneOverride.trim(), phoneDigits: cleanOverride };
    }
  }

  const factoryName = (transaction.factory || '').trim().toLowerCase();
  if (!factoryName || !factories || factories.length === 0) {
    return { rawContact: '', phoneDigits: '' };
  }

  const exactMatch = factories.find(
    f => f.name.trim().toLowerCase() === factoryName && f.contact && f.contact.trim()
  );
  if (exactMatch) {
    const digits = formatWhatsAppPhone(exactMatch.contact);
    return { rawContact: exactMatch.contact.trim(), phoneDigits: digits };
  }

  return { rawContact: '', phoneDigits: '' };
}

export function computeOrderFinancialSummary(
  transaction: Transaction,
  customerPayments: CustomerPayment[]
) {
  const relevantPayments = customerPayments.filter(p => p.txnId === transaction.id);
  const recordedSum = relevantPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const totalPaid = transaction.paid
    ? Math.max(recordedSum, transaction.total)
    : Math.min(transaction.total, recordedSum);
  const due = Math.max(0, transaction.total - totalPaid);
  const isPaid = due <= 0;
  const isPartial = totalPaid > 0 && due > 0;
  const paymentStatusLabel = isPaid
    ? 'PAID IN FULL'
    : isPartial
    ? 'PARTIALLY PAID'
    : 'UNPAID';

  return {
    relevantPayments,
    totalPaid,
    due,
    isPaid,
    isPartial,
    paymentStatusLabel
  };
}

export function formatOrderWhatsAppMessage({
  transaction,
  customerPayments,
  companyName,
  variant = 'order'
}: FormatWhatsAppOrderOptions): string {
  const brand = (companyName || 'Falcon Rod Maker').trim();
  const docTitle =
    variant === 'invoice'
      ? `*INVOICE #${transaction.id}*`
      : `*ORDER SUMMARY #${transaction.id}*`;

  const timeFormatted = transaction.time ? formatTime12(transaction.time) : '';
  const dateLine = `Date: ${transaction.date}${timeFormatted ? ` · ${timeFormatted}` : ''}`;
  const customerLabel = transaction.factory?.trim() || 'Walk-in Customer';
  const dispatchStatus = transaction.receiptUrl
    ? transaction.gateSequenceNo || transaction.gatePass?.gateSequenceNo || 'Verified & Dispatched'
    : 'Awaiting Gate Pass';
  const orderStage = transaction.confirmed ? 'Confirmed in Sales' : 'Booked (Pending Confirmation)';

  const items = parseTransactionItems(transaction);
  const totalPcs = items.reduce((sum, item) => sum + (item.qty || 1), 0) || transaction.itemCount || 1;

  const itemLines = items.map((item, idx) => {
    const specs = [item.size, item.color].filter(s => s && s !== '-' && s !== '—').join(', ');
    const specSuffix = specs ? ` (${specs})` : '';
    return `${idx + 1}. *${item.name}*${specSuffix}\n   ${item.qty} pcs × ${fmt(item.rate)} = *${fmt(item.total)}*`;
  });

  const { totalPaid, due, paymentStatusLabel } = computeOrderFinancialSummary(
    transaction,
    customerPayments
  );

  const metaLines: string[] = [
    `*${brand.toUpperCase()}*`,
    docTitle,
    dateLine,
    `Customer: *${customerLabel}*`
  ];

  if (transaction.batchId) {
    metaLines.push(`Batch Lot: ${transaction.batchId}`);
  }
  metaLines.push(`Gate Pass: ${dispatchStatus}`);

  const totalsLines: string[] = [
    '*Totals & Payment Status:*',
    `• Order Total: *${fmt(transaction.total)}*`,
    `• Amount Paid: ${fmt(totalPaid)}`,
    `• Balance Due: *${fmt(due)}*`,
    `• Payment Status: *${paymentStatusLabel}*`
  ];

  if (transaction.method) {
    totalsLines.push(`• Payment Method: ${transaction.method}`);
  }
  totalsLines.push(`• Order Status: ${orderStage}`);

  const noteDetail = transaction.detailCash || transaction.detailBank || transaction.detailOnline;
  if (noteDetail && noteDetail.trim()) {
    totalsLines.push(`• Note: ${noteDetail.trim()}`);
  }

  return [
    metaLines.join('\n'),
    '',
    `*Items Breakdown (${totalPcs} pcs):*`,
    ...itemLines,
    '',
    ...totalsLines,
    '',
    `Thank you for choosing ${brand}!`
  ].join('\n');
}

export function buildWhatsAppShareUrl(message: string, phoneDigits?: string): string {
  const params = new URLSearchParams();
  if (phoneDigits) {
    params.set('phone', phoneDigits);
  }
  params.set('text', message);
  return `https://api.whatsapp.com/send?${params.toString()}`;
}

export async function shareOrderOnWhatsApp(
  options: ShareOrderWhatsAppOptions
): Promise<ShareOrderWhatsAppResult> {
  const message = formatOrderWhatsAppMessage(options);
  const { rawContact, phoneDigits } = resolveOrderClientContact(
    options.transaction,
    options.factories,
    options.phoneOverride
  );
  const url = buildWhatsAppShareUrl(message, phoneDigits);

  if (Capacitor.isNativePlatform()) {
    await openExternalUrl(url, 'whatsapp');
    return {
      message,
      phoneDigits,
      displayPhone: rawContact,
      url,
      method: 'capacitor-native'
    };
  }

  const isMobileBrowser =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

  if (isMobileBrowser) {
    await openExternalUrl(url, 'whatsapp');
    return {
      message,
      phoneDigits,
      displayPhone: rawContact,
      url,
      method: 'mobile-scheme'
    };
  }

  // Desktop browser / embedded preview: open WhatsApp Web / Desktop link via anchor click (no window.open)
  if (typeof document !== 'undefined') {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }

  return {
    message,
    phoneDigits,
    displayPhone: rawContact,
    url,
    method: 'desktop-link'
  };
}
