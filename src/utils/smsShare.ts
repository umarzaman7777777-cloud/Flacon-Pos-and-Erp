import { CustomerPayment, Factory, Transaction } from '../types';
import { fmt } from './helpers';
import { openExternalUrl } from './openExternalUrl';
import { parseTransactionItems } from './transactionPdf';
import {
  computeOrderFinancialSummary,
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
