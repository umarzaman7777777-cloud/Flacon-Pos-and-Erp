import jsPDF from 'jspdf';
import { AppState, ExportDocumentConfig } from '../types';
import {
  fmt,
  csvEscape,
  amountInWordsEnglish,
  amountInWordsUrdu,
  generateId
} from './helpers';
import {
  exportTableJPG,
  recordExport
} from './exportManager';
import { drawJsPdfFalconLogo } from './logoData';
import {
  getSavedExportConfig,
  DEFAULT_SIGNATURE_PLACEMENT,
  DEFAULT_STAMP_PLACEMENT
} from './exportSettingsHelper';
import {
  getSavedSignatureAssets,
  getPdfReadySignatureAsset,
  drawJsPdfImageContained
} from './signatureStore';
import { drawQrOnJsPdf, getAppBaseOrigin } from './qrCodeHelper';
import { triggerUniversalDownload } from './universalDownloader';
import { buildOrderDetailsUrl } from './qrCodeHelper';

export type TaxBasisMode = 'inclusive' | 'exclusive';
export type InputTaxCreditMode = 'recorded_only' | 'expenses_and_raw_rate';

export interface TaxGstOptions {
  /** 'YYYY-MM' or 'ALL' */
  monthKey: string;
  /** Standard Output GST Rate % (default 18 in Pakistan) */
  outputGstRate: number;
  /** 'inclusive': POS invoice totals already include GST; 'exclusive': GST calculated on top */
  taxBasis: TaxBasisMode;
  /** Whether to apply input GST estimation or strictly use recorded taxAmt fields */
  inputCreditMode: InputTaxCreditMode;
  /** Input GST Rate % when inputCreditMode === 'expenses_and_raw_rate' */
  inputGstRate: number;
  /** Include manual/non-POS customer ledger debits in output tax */
  includeManualLedgerBills: boolean;
  /** Include scrap sales receipts in taxable turnover */
  includeScrapSales: boolean;
  /** Override NTN */
  ntn?: string;
  /** Override STRN / Sales Tax Reg */
  salesTaxReg?: string;
}

export interface TaxInvoiceRow {
  refId: string;
  date: string;
  source: 'POS Order' | 'Ledger Bill' | 'Scrap Sale';
  partyName: string;
  status: 'Paid' | 'Unpaid' | 'Settled' | 'Nil';
  method: string;
  grossAmount: number;
  taxableValue: number;
  gstRatePct: number;
  gstAmount: number;
  invoiceTotalWithTax: number;
  notes: string;
}

export interface TaxPartySummaryRow {
  partyName: string;
  invoiceCount: number;
  grossAmount: number;
  taxableValue: number;
  gstAmount: number;
  invoiceTotalWithTax: number;
  collectedAmount: number;
  receivableAmount: number;
}

export interface TaxInputRow {
  refId: string;
  date: string;
  source: 'Expense' | 'Raw Purchase';
  categoryOrSupplier: string;
  description: string;
  grossAmount: number;
  taxableBase: number;
  taxRatePct: number;
  inputGstAmount: number;
  isExplicitRecordedTax: boolean;
}

export interface MonthlyTaxGstReport {
  generatedAtIso: string;
  monthKey: string;
  monthLabel: string;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  ntn: string;
  salesTaxReg: string;
  options: TaxGstOptions;
  summary: {
    posOrdersCount: number;
    posGrossSales: number;
    posCollectedInPeriod: number;
    nilOrdersCount: number;
    manualLedgerBillsCount: number;
    manualLedgerGross: number;
    manualLedgerExplicitTax: number;
    scrapSalesCount: number;
    scrapSalesGross: number;
    totalTaxableTurnover: number;
    totalOutputGst: number;
    totalBilledWithTax: number;
    expensesCount: number;
    expensesGross: number;
    expensesRecordedTax: number;
    rawPurchasesCount: number;
    rawPurchasesGross: number;
    totalInputTaxCredit: number;
    netGstPayable: number; // Output GST - Input Tax Credit (negative = carry-forward credit)
    labourWagesPaid: number;
    painterWorkCost: number;
    customerPaymentsCollected: number;
  };
  outputInvoices: TaxInvoiceRow[];
  partySummary: TaxPartySummaryRow[];
  inputRecords: TaxInputRow[];
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

/**
 * Robustly extracts YYYY-MM from ISO ('2026-12-12'), DMY ('12/12/2026' or '12-12-2026'),
 * or parseable date strings.
 */
export function parseRecordMonthKey(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  if (!s) return null;

  // ISO YYYY-MM-DD or YYYY-MM
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const a = Number(dmyMatch[1]);
    const b = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    // Standard DMY (day <= 31, month <= 12); swap if b > 12 and a <= 12
    const month = b <= 12 ? b : a <= 12 ? a : 0;
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
  }

  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    const year = parsed.getFullYear();
    const month = parsed.getMonth() + 1;
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  return null;
}

export function formatMonthKeyLabel(monthKey: string): string {
  if (monthKey === 'ALL') return 'All Months (Consolidated YTD)';
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const name = MONTH_NAMES[monthIdx] || m[2];
  return `${name} ${year}`;
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function getAvailableTaxMonths(state: AppState): string[] {
  const set = new Set<string>();
  set.add(getCurrentMonthKey());

  const collect = (dateStr?: string | null) => {
    const k = parseRecordMonthKey(dateStr);
    if (k) set.add(k);
  };

  (state.transactions || []).forEach(t => collect(t.date));
  (state.customerPayments || []).forEach(p => collect(p.date));
  (state.expenses || []).forEach(e => collect(e.date));
  (state.customerLedgers || []).forEach(cl => (cl.entries || []).forEach(e => collect(e.date)));
  (state.rawSuppliers || []).forEach(s => (s.entries || []).forEach(e => collect(e.date)));
  (state.scrapBuyers || []).forEach(b => (b.entries || []).forEach(e => collect(e.date)));
  (state.workers || state.labourWorkers || []).forEach(w => (w.entries || []).forEach(e => collect(e.date)));
  (state.painters || []).forEach(p => (p.entries || []).forEach(e => collect(e.date)));

  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

function splitTaxAmount(
  amount: number,
  ratePct: number,
  basis: TaxBasisMode
): { taxableValue: number; gstAmount: number; totalWithTax: number } {
  const cleanAmt = Math.max(0, Number(amount) || 0);
  const cleanRate = Math.max(0, Number(ratePct) || 0);
  if (cleanRate <= 0 || cleanAmt <= 0) {
    return { taxableValue: cleanAmt, gstAmount: 0, totalWithTax: cleanAmt };
  }
  if (basis === 'inclusive') {
    const taxable = cleanAmt / (1 + cleanRate / 100);
    const gst = cleanAmt - taxable;
    return {
      taxableValue: Math.round(taxable * 100) / 100,
      gstAmount: Math.round(gst * 100) / 100,
      totalWithTax: cleanAmt
    };
  }
  const gst = (cleanAmt * cleanRate) / 100;
  return {
    taxableValue: cleanAmt,
    gstAmount: Math.round(gst * 100) / 100,
    totalWithTax: Math.round((cleanAmt + gst) * 100) / 100
  };
}

function matchesMonth(dateStr: string | undefined, monthKey: string): boolean {
  if (monthKey === 'ALL') return true;
  return parseRecordMonthKey(dateStr) === monthKey;
}

export function computeMonthlyTaxGstReport(
  state: AppState,
  partialOptions?: Partial<TaxGstOptions>
): MonthlyTaxGstReport {
  const options: TaxGstOptions = {
    monthKey: partialOptions?.monthKey || getCurrentMonthKey(),
    outputGstRate:
      partialOptions?.outputGstRate !== undefined ? Math.max(0, partialOptions.outputGstRate) : 18,
    taxBasis: partialOptions?.taxBasis || 'inclusive',
    inputCreditMode: partialOptions?.inputCreditMode || 'recorded_only',
    inputGstRate:
      partialOptions?.inputGstRate !== undefined ? Math.max(0, partialOptions.inputGstRate) : 18,
    includeManualLedgerBills: partialOptions?.includeManualLedgerBills ?? true,
    includeScrapSales: partialOptions?.includeScrapSales ?? false,
    ntn: partialOptions?.ntn !== undefined ? partialOptions.ntn : state.ntn || '',
    salesTaxReg:
      partialOptions?.salesTaxReg !== undefined ? partialOptions.salesTaxReg : state.salesTaxReg || ''
  };

  const monthKey = options.monthKey;
  const outputInvoices: TaxInvoiceRow[] = [];
  const partyMap = new Map<
    string,
    TaxPartySummaryRow & { _collected: number }
  >();

  const ensureParty = (name: string) => {
    const key = (name || 'Walk-in Customer').trim() || 'Walk-in Customer';
    if (!partyMap.has(key)) {
      partyMap.set(key, {
        partyName: key,
        invoiceCount: 0,
        grossAmount: 0,
        taxableValue: 0,
        gstAmount: 0,
        invoiceTotalWithTax: 0,
        collectedAmount: 0,
        receivableAmount: 0,
        _collected: 0
      });
    }
    return partyMap.get(key)!;
  };

  // Index payments per transaction
  const paymentsByTxn = new Map<string, number>();
  let customerPaymentsCollected = 0;
  (state.customerPayments || []).forEach(p => {
    const amt = Number(p.amount) || 0;
    paymentsByTxn.set(p.txnId, (paymentsByTxn.get(p.txnId) || 0) + amt);
    if (matchesMonth(p.date, monthKey)) {
      customerPaymentsCollected += amt;
    }
  });

  // 1. POS Transactions in period
  const monthTxns = (state.transactions || []).filter(t => matchesMonth(t.date, monthKey));
  const includedTxnIds = new Set<string>();
  let posOrdersCount = 0;
  let posGrossSales = 0;
  let posCollectedInPeriod = 0;
  let nilOrdersCount = 0;

  monthTxns.forEach(t => {
    includedTxnIds.add(String(t.id));
    if (t.writtenOff) {
      nilOrdersCount += 1;
      return;
    }
    const gross = Number(t.total) || 0;
    posOrdersCount += 1;
    posGrossSales += gross;

    const paidFromReceipts = paymentsByTxn.get(t.id) || 0;
    const collectedForOrder = t.paid ? Math.max(gross, paidFromReceipts) : Math.min(gross, paidFromReceipts);
    if (t.paid && paidFromReceipts === 0) {
      posCollectedInPeriod += gross;
    }

    const split = splitTaxAmount(gross, options.outputGstRate, options.taxBasis);
    const partyName = t.factory || 'Walk-in Customer';

    outputInvoices.push({
      refId: `#${t.id}`,
      date: t.date,
      source: 'POS Order',
      partyName,
      status: t.paid ? 'Paid' : 'Unpaid',
      method: t.method || 'Cash',
      grossAmount: gross,
      taxableValue: split.taxableValue,
      gstRatePct: options.outputGstRate,
      gstAmount: split.gstAmount,
      invoiceTotalWithTax: split.totalWithTax,
      notes: t.itemsSummary || `${t.itemCount || 0} items`
    });

    const pRow = ensureParty(partyName);
    pRow.invoiceCount += 1;
    pRow.grossAmount += gross;
    pRow.taxableValue += split.taxableValue;
    pRow.gstAmount += split.gstAmount;
    pRow.invoiceTotalWithTax += split.totalWithTax;
    pRow._collected += collectedForOrder;
  });

  // Add collected payments for the period to POS collected summary
  posCollectedInPeriod += customerPaymentsCollected;

  // 2. Manual Customer Ledger Bills (Debits NOT linked to a POS Order in monthTxns)
  let manualLedgerBillsCount = 0;
  let manualLedgerGross = 0;
  let manualLedgerExplicitTax = 0;

  if (options.includeManualLedgerBills) {
    (state.customerLedgers || []).forEach(cl => {
      (cl.entries || []).forEach(entry => {
        if (!matchesMonth(entry.date, monthKey)) return;
        const debit = Number(entry.debit) || 0;
        if (debit <= 0) return;

        // Avoid double counting POS order entries synced to customer ledger
        const orderRefMatch = (entry.desc || '').match(/order\s*#\s*([a-zA-Z0-9_-]+)/i);
        if (orderRefMatch && includedTxnIds.has(orderRefMatch[1])) {
          return;
        }
        // Check if ANY transaction in month matches this order ref
        if (
          orderRefMatch &&
          (state.transactions || []).some(t => String(t.id) === orderRefMatch[1])
        ) {
          return;
        }

        manualLedgerBillsCount += 1;
        manualLedgerGross += debit;

        const hasExplicitTax = (Number(entry.taxAmt) || 0) > 0 || (Number(entry.taxPercent) || 0) > 0;
        let taxableValue = debit;
        let gstAmount = 0;
        let gstRatePct = 0;
        let totalWithTax = debit;

        if (hasExplicitTax) {
          const explicitTaxAmt = Number(entry.taxAmt) || 0;
          const explicitPct = Number(entry.taxPercent) || 0;
          if (explicitTaxAmt > 0) {
            // In FactoriesView: finalDebit = base + taxAmt
            gstAmount = explicitTaxAmt;
            taxableValue = Math.max(0, debit - explicitTaxAmt);
            gstRatePct =
              explicitPct > 0
                ? explicitPct
                : taxableValue > 0
                ? Math.round((explicitTaxAmt / taxableValue) * 1000) / 10
                : 0;
            totalWithTax = debit;
          } else {
            const split = splitTaxAmount(debit, explicitPct, 'inclusive');
            taxableValue = split.taxableValue;
            gstAmount = split.gstAmount;
            gstRatePct = explicitPct;
            totalWithTax = split.totalWithTax;
          }
          manualLedgerExplicitTax += gstAmount;
        } else {
          const split = splitTaxAmount(debit, options.outputGstRate, options.taxBasis);
          taxableValue = split.taxableValue;
          gstAmount = split.gstAmount;
          gstRatePct = options.outputGstRate;
          totalWithTax = split.totalWithTax;
        }

        outputInvoices.push({
          refId: entry.chequeNo || entry.txnId || entry.id.slice(-6).toUpperCase(),
          date: entry.date,
          source: 'Ledger Bill',
          partyName: cl.name,
          status: 'Settled',
          method: entry.method || 'Ledger',
          grossAmount: debit,
          taxableValue,
          gstRatePct,
          gstAmount,
          invoiceTotalWithTax: totalWithTax,
          notes: entry.desc || 'Direct ledger debit'
        });

        const pRow = ensureParty(cl.name);
        pRow.invoiceCount += 1;
        pRow.grossAmount += debit;
        pRow.taxableValue += taxableValue;
        pRow.gstAmount += gstAmount;
        pRow.invoiceTotalWithTax += totalWithTax;
      });
    });
  }

  // 3. Scrap Sales (Optional)
  let scrapSalesCount = 0;
  let scrapSalesGross = 0;
  (state.scrapBuyers || []).forEach(buyer => {
    (buyer.entries || []).forEach(entry => {
      if (!matchesMonth(entry.date, monthKey)) return;
      const amt = Number(entry.credit) || 0;
      if (amt <= 0) return;
      scrapSalesCount += 1;
      scrapSalesGross += amt;

      if (options.includeScrapSales) {
        const split = splitTaxAmount(amt, options.outputGstRate, options.taxBasis);
        outputInvoices.push({
          refId: entry.id.slice(-6).toUpperCase(),
          date: entry.date,
          source: 'Scrap Sale',
          partyName: buyer.name,
          status: 'Paid',
          method: entry.method || 'Cash',
          grossAmount: amt,
          taxableValue: split.taxableValue,
          gstRatePct: options.outputGstRate,
          gstAmount: split.gstAmount,
          invoiceTotalWithTax: split.totalWithTax,
          notes: entry.desc || 'Scrap sale'
        });
        const pRow = ensureParty(buyer.name);
        pRow.invoiceCount += 1;
        pRow.grossAmount += amt;
        pRow.taxableValue += split.taxableValue;
        pRow.gstAmount += split.gstAmount;
        pRow.invoiceTotalWithTax += split.totalWithTax;
        pRow._collected += amt;
      }
    });
  });

  // Sort outputInvoices chronologically
  outputInvoices.sort((a, b) => a.date.localeCompare(b.date));

  const partySummary: TaxPartySummaryRow[] = Array.from(partyMap.values())
    .map(p => ({
      partyName: p.partyName,
      invoiceCount: p.invoiceCount,
      grossAmount: Math.round(p.grossAmount),
      taxableValue: Math.round(p.taxableValue * 100) / 100,
      gstAmount: Math.round(p.gstAmount * 100) / 100,
      invoiceTotalWithTax: Math.round(p.invoiceTotalWithTax * 100) / 100,
      collectedAmount: Math.round(p._collected),
      receivableAmount: Math.max(0, Math.round(p.grossAmount - p._collected))
    }))
    .sort((a, b) => b.grossAmount - a.grossAmount);

  // 4. Input Tax & Expenses / Raw Material Purchases
  const inputRecords: TaxInputRow[] = [];
  let expensesCount = 0;
  let expensesGross = 0;
  let expensesRecordedTax = 0;

  (state.expenses || []).forEach(exp => {
    if (!matchesMonth(exp.date, monthKey)) return;
    const amt = Number(exp.amount) || 0;
    if (amt <= 0) return;

    expensesCount += 1;
    expensesGross += amt;

    const explicitAmt = Number(exp.taxAmt) || 0;
    const explicitPct = Number(exp.taxPercent) || 0;
    const hasExplicit = explicitAmt > 0 || explicitPct > 0;

    let inputGstAmount = 0;
    let taxableBase = amt;
    let taxRatePct = 0;

    if (hasExplicit) {
      if (explicitAmt > 0) {
        inputGstAmount = explicitAmt;
        taxableBase = Math.max(0, amt - explicitAmt);
        taxRatePct =
          explicitPct > 0
            ? explicitPct
            : taxableBase > 0
            ? Math.round((explicitAmt / taxableBase) * 1000) / 10
            : 0;
      } else {
        const split = splitTaxAmount(amt, explicitPct, 'inclusive');
        taxableBase = split.taxableValue;
        inputGstAmount = split.gstAmount;
        taxRatePct = explicitPct;
      }
      expensesRecordedTax += inputGstAmount;
    } else if (options.inputCreditMode === 'expenses_and_raw_rate' && options.inputGstRate > 0) {
      const split = splitTaxAmount(amt, options.inputGstRate, options.taxBasis);
      taxableBase = split.taxableValue;
      inputGstAmount = split.gstAmount;
      taxRatePct = options.inputGstRate;
    }

    inputRecords.push({
      refId: exp.chequeNo || exp.id.slice(-6).toUpperCase(),
      date: exp.date,
      source: 'Expense',
      categoryOrSupplier: exp.category || 'Expense',
      description: exp.desc || exp.category || 'Workshop Expense',
      grossAmount: amt,
      taxableBase,
      taxRatePct,
      inputGstAmount,
      isExplicitRecordedTax: hasExplicit
    });
  });

  // Raw Material Supplier Purchases (credit = purchase received)
  let rawPurchasesCount = 0;
  let rawPurchasesGross = 0;

  (state.rawSuppliers || []).forEach(sup => {
    (sup.entries || []).forEach(entry => {
      if (!matchesMonth(entry.date, monthKey)) return;
      const purchaseAmt = Number(entry.credit) || 0;
      if (purchaseAmt <= 0) return;

      rawPurchasesCount += 1;
      rawPurchasesGross += purchaseAmt;

      let inputGstAmount = 0;
      let taxableBase = purchaseAmt;
      let taxRatePct = 0;

      if (options.inputCreditMode === 'expenses_and_raw_rate' && options.inputGstRate > 0) {
        const split = splitTaxAmount(purchaseAmt, options.inputGstRate, options.taxBasis);
        taxableBase = split.taxableValue;
        inputGstAmount = split.gstAmount;
        taxRatePct = options.inputGstRate;
      }

      inputRecords.push({
        refId: entry.chequeNo || entry.gatePass?.gatePassNo || entry.id.slice(-6).toUpperCase(),
        date: entry.date,
        source: 'Raw Purchase',
        categoryOrSupplier: sup.name,
        description: entry.desc || 'Raw Material Purchase',
        grossAmount: purchaseAmt,
        taxableBase,
        taxRatePct,
        inputGstAmount,
        isExplicitRecordedTax: false
      });
    });
  });

  inputRecords.sort((a, b) => a.date.localeCompare(b.date));

  // Informational non-GST operational outflows
  let labourWagesPaid = 0;
  (state.workers || state.labourWorkers || []).forEach(w => {
    (w.entries || []).forEach(e => {
      if (matchesMonth(e.date, monthKey)) {
        labourWagesPaid += Number(e.debit) || 0;
      }
    });
  });

  let painterWorkCost = 0;
  (state.painters || []).forEach(p => {
    (p.entries || []).forEach(e => {
      if (matchesMonth(e.date, monthKey)) {
        painterWorkCost += Number(e.credit) || Number(e.debit) || 0;
      }
    });
  });

  const totalTaxableTurnover =
    Math.round(outputInvoices.reduce((s, r) => s + r.taxableValue, 0) * 100) / 100;
  const totalOutputGst =
    Math.round(outputInvoices.reduce((s, r) => s + r.gstAmount, 0) * 100) / 100;
  const totalBilledWithTax =
    Math.round(outputInvoices.reduce((s, r) => s + r.invoiceTotalWithTax, 0) * 100) / 100;
  const totalInputTaxCredit =
    Math.round(inputRecords.reduce((s, r) => s + r.inputGstAmount, 0) * 100) / 100;
  const netGstPayable = Math.round((totalOutputGst - totalInputTaxCredit) * 100) / 100;

  return {
    generatedAtIso: new Date().toISOString(),
    monthKey,
    monthLabel: formatMonthKeyLabel(monthKey),
    companyName: state.exportCompanyName || state.companyName || 'Falcon Rod Maker',
    companyAddress: state.exportCompanyAddress || 'Circular Road, Industrial Estate, Gujrat',
    companyPhone: state.exportCompanyPhone || '+92 300 6214589',
    companyEmail: state.exportCompanyEmail || '',
    ntn: options.ntn || '',
    salesTaxReg: options.salesTaxReg || '',
    options,
    summary: {
      posOrdersCount,
      posGrossSales,
      posCollectedInPeriod,
      nilOrdersCount,
      manualLedgerBillsCount,
      manualLedgerGross,
      manualLedgerExplicitTax,
      scrapSalesCount,
      scrapSalesGross,
      totalTaxableTurnover,
      totalOutputGst,
      totalBilledWithTax,
      expensesCount,
      expensesGross,
      expensesRecordedTax,
      rawPurchasesCount,
      rawPurchasesGross,
      totalInputTaxCredit,
      netGstPayable,
      labourWagesPaid,
      painterWorkCost,
      customerPaymentsCollected
    },
    outputInvoices,
    partySummary,
    inputRecords
  };
}

function formatMoney(n: number): string {
  return `Rs ${fmt(Math.round(n))}`;
}

/**
 * Generates and downloads a structured multi-section Accounting CSV for monthly Tax & GST filing.
 */
export function downloadMonthlyTaxGstCSV(report: MonthlyTaxGstReport): string {
  const lines: string[] = [];
  const pushRow = (cols: (string | number)[]) => {
    lines.push(cols.map(csvEscape).join(','));
  };

  pushRow(['MONTHLY TAX & GST ACCOUNTING SUMMARY REPORT']);
  pushRow(['Business Name', report.companyName, 'Reporting Period', `${report.monthLabel} (${report.monthKey})`]);
  pushRow(['NTN', report.ntn || 'Not Set', 'Sales Tax Reg (STRN)', report.salesTaxReg || 'Not Set']);
  pushRow(['Output GST Rate (%)', `${report.options.outputGstRate}%`, 'Calculation Basis', report.options.taxBasis === 'inclusive' ? 'Tax-Inclusive (Extracted from Gross)' : 'Tax-Exclusive (Added to Sales)']);
  pushRow(['Input Tax Mode', report.options.inputCreditMode === 'recorded_only' ? 'Explicitly Recorded Tax Only' : `Recorded + ${report.options.inputGstRate}% Standard Input Credit`, 'Generated On', new Date(report.generatedAtIso).toLocaleString('en-GB')]);
  pushRow([]);

  pushRow(['SECTION 1: TAX & GST EXECUTIVE SUMMARY', 'COUNT / BASIS', 'AMOUNT (PKR)']);
  pushRow(['POS Sales Invoices (Active)', report.summary.posOrdersCount, Math.round(report.summary.posGrossSales)]);
  pushRow(['Direct Customer Ledger Bills (Non-POS)', report.summary.manualLedgerBillsCount, Math.round(report.summary.manualLedgerGross)]);
  if (report.options.includeScrapSales || report.summary.scrapSalesGross > 0) {
    pushRow([`Scrap Sales Receipts (${report.options.includeScrapSales ? 'Included in Tax' : 'Informational Only'})`, report.summary.scrapSalesCount, Math.round(report.summary.scrapSalesGross)]);
  }
  pushRow(['Taxable Turnover (Excl. GST)', `${report.outputInvoices.length} invoices`, Math.round(report.summary.totalTaxableTurnover)]);
  pushRow(['Total Output GST', `${report.options.outputGstRate}%`, Math.round(report.summary.totalOutputGst)]);
  pushRow(['Total Billed Turnover (Incl. GST)', `${report.outputInvoices.length} invoices`, Math.round(report.summary.totalBilledWithTax)]);
  pushRow(['Overhead Expenses Recorded', report.summary.expensesCount, Math.round(report.summary.expensesGross)]);
  pushRow(['Raw Material Purchases (Credit)', report.summary.rawPurchasesCount, Math.round(report.summary.rawPurchasesGross)]);
  pushRow(['Total Input Tax Credit Claimable', report.options.inputCreditMode === 'recorded_only' ? 'Explicit Recorded' : `${report.options.inputGstRate}% Est.`, Math.round(report.summary.totalInputTaxCredit)]);
  pushRow(['NET GST PAYABLE / (CARRY-FORWARD CREDIT)', report.summary.netGstPayable >= 0 ? 'Payable' : 'Tax Credit', Math.round(report.summary.netGstPayable)]);
  pushRow(['Customer Cash/Bank Collections (Period)', 'Receipts', Math.round(report.summary.customerPaymentsCollected)]);
  pushRow(['Labour Wages Paid (Non-GST Ref)', 'Payroll', Math.round(report.summary.labourWagesPaid)]);
  pushRow(['Painter / Coating Work (Ref)', 'Job Work', Math.round(report.summary.painterWorkCost)]);
  pushRow([]);

  pushRow(['SECTION 2: CUSTOMER / PARTY-WISE TAX SUMMARY', 'INVOICES', 'GROSS (PKR)', 'TAXABLE VALUE (PKR)', 'OUTPUT GST (PKR)', 'TOTAL INCL. TAX (PKR)']);
  report.partySummary.forEach(p => {
    pushRow([
      p.partyName,
      p.invoiceCount,
      Math.round(p.grossAmount),
      Math.round(p.taxableValue),
      Math.round(p.gstAmount),
      Math.round(p.invoiceTotalWithTax)
    ]);
  });
  pushRow([]);

  pushRow(['SECTION 3: OUTPUT SALES & TAX INVOICE REGISTER', 'DATE', 'SOURCE', 'PARTY / CUSTOMER', 'METHOD', 'STATUS', 'GROSS (PKR)', 'TAXABLE BASE (PKR)', 'GST %', 'GST AMOUNT (PKR)', 'TOTAL WITH TAX (PKR)', 'DETAILS']);
  report.outputInvoices.forEach(inv => {
    pushRow([
      inv.refId,
      inv.date,
      inv.source,
      inv.partyName,
      inv.method,
      inv.status,
      Math.round(inv.grossAmount),
      Math.round(inv.taxableValue),
      `${inv.gstRatePct}%`,
      Math.round(inv.gstAmount),
      Math.round(inv.invoiceTotalWithTax),
      inv.notes
    ]);
  });
  pushRow([]);

  pushRow(['SECTION 4: INPUT EXPENSES & RAW MATERIAL PURCHASES SCHEDULE', 'DATE', 'SOURCE', 'CATEGORY / SUPPLIER', 'DESCRIPTION', 'GROSS AMOUNT (PKR)', 'TAXABLE BASE (PKR)', 'TAX %', 'INPUT GST CREDIT (PKR)', 'TAX RECORD TYPE']);
  report.inputRecords.forEach(inp => {
    pushRow([
      inp.refId,
      inp.date,
      inp.source,
      inp.categoryOrSupplier,
      inp.description,
      Math.round(inp.grossAmount),
      Math.round(inp.taxableBase),
      `${inp.taxRatePct}%`,
      Math.round(inp.inputGstAmount),
      inp.isExplicitRecordedTax ? 'Recorded Tax' : 'Estimated Rate'
    ]);
  });

  const csvContent = '\ufeff' + lines.join('\r\n');
  const fileName = `Tax_GST_Summary_${report.monthKey}.csv`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  let dataUrl: string;
  try {
    dataUrl = `data:text/csv;charset=utf-8;base64,${btoa(unescape(encodeURIComponent(csvContent)))}`;
  } catch {
    dataUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(csvContent)}`;
  }

  const summaryRows = report.partySummary.map(p => [
    p.partyName,
    p.invoiceCount,
    formatMoney(p.taxableValue),
    formatMoney(p.gstAmount),
    formatMoney(p.invoiceTotalWithTax)
  ]);

  triggerUniversalDownload({
    fileName,
    content: blob,
    dataUrl,
    mimeType: 'text/csv',
    format: 'csv',
    rawContent: csvContent,
    title: `Tax & GST Report (${report.monthLabel})`,
    tableData: {
      title: `Monthly Tax & GST Summary — ${report.monthLabel}`,
      headers: ['Customer / Party', 'Invoices', 'Taxable Value', 'Output GST', 'Total Incl. Tax'],
      rows: summaryRows,
      footer: `Output GST: ${formatMoney(report.summary.totalOutputGst)} | Input Credit: ${formatMoney(report.summary.totalInputTaxCredit)} | Net GST Payable: ${formatMoney(report.summary.netGstPayable)}`
    }
  });

  recordExport({
    title: `Tax & GST Accounting Report — ${report.monthLabel}`,
    category: 'report',
    format: 'csv',
    fileName,
    fileSize: `${Math.max(1, Math.round(csvContent.length / 1024))} KB`,
    dataUrl,
    description: `NTN: ${report.ntn || '—'} · Output GST: ${formatMoney(report.summary.totalOutputGst)} · Input Credit: ${formatMoney(report.summary.totalInputTaxCredit)} · Net Payable: ${formatMoney(report.summary.netGstPayable)}`,
    recordCount: report.outputInvoices.length + report.inputRecords.length,
    totalAmount: Math.round(report.summary.netGstPayable)
  });

  return fileName;
}

/**
 * Generates a dedicated certified multi-section PDF for Accountants / Tax Filing
 * (Executive KPI Summary + Party-wise GST Schedule + Sales Tax Register + Input Tax Schedule + Signatures/Stamp/QR).
 */
export function exportMonthlyTaxGstPDF(
  report: MonthlyTaxGstReport,
  customConfig?: Partial<ExportDocumentConfig>
) {
  const globalCfg = getSavedExportConfig();
  const cfg: ExportDocumentConfig = {
    ...globalCfg,
    ...customConfig,
    companyName: customConfig?.companyName || report.companyName || globalCfg.companyName || 'Falcon Rod Maker',
    subtitle:
      customConfig?.subtitle ||
      `${report.companyAddress}${report.ntn ? ` · NTN: ${report.ntn}` : ''}${report.salesTaxReg ? ` · STRN: ${report.salesTaxReg}` : ''}`
  };

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: cfg.paperSize === 'letter' ? 'letter' : cfg.paperSize === 'legal' ? 'legal' : 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const font = cfg.fontFamily === 'times' ? 'times' : cfg.fontFamily === 'courier' ? 'courier' : 'helvetica';

  const drawHeader = (isFirst: boolean) => {
    doc.setFillColor(245, 183, 0);
    doc.rect(0, 0, pageWidth, 3, 'F');

    doc.setFillColor(24, 27, 32);
    doc.rect(0, 3, pageWidth, isFirst ? 28 : 18, 'F');

    let textX = margin;
    if (isFirst && cfg.showLogo !== false) {
      if (drawJsPdfFalconLogo(doc, margin, 7, 16, 16)) {
        textX = margin + 20;
      }
    }

    const pdfCompanyName = cfg.companyName || report.companyName || 'Falcon Rod Maker';
    const pdfSubtitle = cfg.subtitle || report.companyAddress || 'Gujrat, Pakistan';

    doc.setFont(font, 'bold');
    doc.setFontSize(isFirst ? 13 : 10);
    doc.setTextColor(245, 183, 0);
    doc.text(pdfCompanyName.toUpperCase(), textX, isFirst ? 12 : 11);

    doc.setFont(font, 'normal');
    doc.setFontSize(isFirst ? 8 : 7);
    doc.setTextColor(203, 213, 225);
    if (isFirst) {
      doc.text(pdfSubtitle, textX, 18);
      doc.setFont(font, 'bold');
      doc.setTextColor(248, 250, 252);
      doc.text(
        `MONTHLY TAX & GST ACCOUNTING SUMMARY — ${report.monthLabel.toUpperCase()}`,
        textX,
        24.5
      );
    } else {
      doc.text(
        `Monthly Tax & GST Report · ${report.monthLabel} · NTN: ${report.ntn || '—'} · STRN: ${report.salesTaxReg || '—'}`,
        textX,
        16.5
      );
    }

    // Period Badge top-right
    doc.setFont(font, 'bold');
    doc.setFontSize(8);
    doc.setTextColor(245, 183, 0);
    doc.text(`PERIOD: ${report.monthKey}`, pageWidth - margin, isFirst ? 12 : 12, { align: 'right' });
    doc.setFont(font, 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(`Basis: ${report.options.taxBasis.toUpperCase()} (${report.options.outputGstRate}% GST)`, pageWidth - margin, isFirst ? 18 : 16.5, { align: 'right' });

    return isFirst ? 36 : 26;
  };

  let y = drawHeader(true);

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = drawHeader(false);
    }
  };

  // Tax Registration Strip
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentWidth, 12, 'FD');
  doc.setFont(font, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`NTN: ${report.ntn || 'Not Provided'}`, margin + 3, y + 5);
  doc.text(`STRN / Sales Tax Reg: ${report.salesTaxReg || 'Not Provided'}`, margin + 62, y + 5);
  doc.text(`Output GST: ${report.options.outputGstRate}% (${report.options.taxBasis})`, margin + 135, y + 5);
  doc.setFont(font, 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Generated: ${new Date(report.generatedAtIso).toLocaleDateString('en-GB')} · Input Tax Mode: ${report.options.inputCreditMode === 'recorded_only' ? 'Explicit Recorded Tax Only' : `Recorded + ${report.options.inputGstRate}% Est.`}`,
    margin + 3,
    y + 9.5
  );
  y += 16;

  // 4-Box KPI Summary Grid
  const boxW = (contentWidth - 9) / 4;
  const kpis = [
    {
      label: 'TAXABLE TURNOVER',
      val: formatMoney(report.summary.totalTaxableTurnover),
      sub: `${report.outputInvoices.length} taxable invoices`,
      r: 30, g: 41, b: 59
    },
    {
      label: `OUTPUT GST (${report.options.outputGstRate}%)`,
      val: formatMoney(report.summary.totalOutputGst),
      sub: `Gross: ${formatMoney(report.summary.totalBilledWithTax)}`,
      r: 180, g: 83, b: 9
    },
    {
      label: 'INPUT TAX CREDIT',
      val: formatMoney(report.summary.totalInputTaxCredit),
      sub: `${report.inputRecords.length} expense/raw rows`,
      r: 2, g: 132, b: 199
    },
    {
      label: report.summary.netGstPayable >= 0 ? 'NET GST PAYABLE' : 'NET GST CREDIT',
      val: formatMoney(Math.abs(report.summary.netGstPayable)),
      sub: report.summary.netGstPayable >= 0 ? 'Due to FBR / Tax Auth.' : 'Carry-forward credit',
      r: report.summary.netGstPayable >= 0 ? 185 : 5,
      g: report.summary.netGstPayable >= 0 ? 28 : 150,
      b: report.summary.netGstPayable >= 0 ? 28 : 105
    }
  ];

  kpis.forEach((k, idx) => {
    const x = margin + idx * (boxW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(x, y, boxW, 18, 'FD');
    doc.setFont(font, 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 2.5, y + 4.8);
    doc.setFontSize(9.5);
    doc.setTextColor(k.r, k.g, k.b);
    doc.text(k.val, x + 2.5, y + 11);
    doc.setFont(font, 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(k.sub.slice(0, 26), x + 2.5, y + 15.5);
  });
  y += 23;

  // Accounting Reconciliation Table
  const drawSimpleTable = (
    sectionTitle: string,
    headers: string[],
    colWidthsPct: number[],
    rows: (string | number)[][],
    rightAlignedCols: number[] = []
  ) => {
    ensureSpace(18);
    doc.setFont(font, 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(sectionTitle, margin, y);
    y += 3;

    const colWidths = colWidthsPct.map(p => (p / 100) * contentWidth);
    const colX: number[] = [];
    let cx = margin;
    colWidths.forEach(w => {
      colX.push(cx);
      cx += w;
    });

    const drawTblHdr = () => {
      doc.setFillColor(30, 41, 59);
      doc.rect(margin, y, contentWidth, 6.5, 'F');
      doc.setFont(font, 'bold');
      doc.setFontSize(7);
      doc.setTextColor(248, 250, 252);
      headers.forEach((h, i) => {
        if (rightAlignedCols.includes(i)) {
          doc.text(h, colX[i] + colWidths[i] - 2, y + 4.5, { align: 'right' });
        } else {
          doc.text(h, colX[i] + 2, y + 4.5);
        }
      });
      y += 6.5;
    };

    drawTblHdr();

    if (rows.length === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, 6.5, 'F');
      doc.setFont(font, 'italic');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text('No records in this period.', margin + 3, y + 4.5);
      y += 9;
      return;
    }

    rows.forEach((row, rIdx) => {
      if (y + 6 > pageHeight - 16) {
        doc.addPage();
        y = drawHeader(false);
        drawTblHdr();
      }
      if (rIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, 5.8, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 5.8, margin + contentWidth, y + 5.8);

      doc.setFont(font, 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(30, 41, 59);
      row.forEach((cell, i) => {
        const w = colWidths[i];
        let str = String(cell ?? '').replace(/\n/g, ' ').trim();
        const maxW = Math.max(4, w - 4);
        while (str.length > 1 && doc.getTextWidth(str) > maxW) {
          str = str.slice(0, -1);
        }
        if (str.length < String(cell ?? '').trim().length && str.length > 2) {
          str = str.slice(0, -1) + '…';
        }
        if (rightAlignedCols.includes(i)) {
          doc.text(str, colX[i] + w - 2, y + 4.1, { align: 'right' });
        } else {
          doc.text(str, colX[i] + 2, y + 4.1);
        }
      });
      y += 5.8;
    });
    y += 5;
  };

  drawSimpleTable(
    '1. TAX & TURNOVER RECONCILIATION SUMMARY',
    ['Particulars / Accounting Head', 'Records / Rate', 'Amount (PKR)'],
    [54, 24, 22],
    [
      ['POS Sales Turnover (Active Orders)', `${report.summary.posOrdersCount} orders`, formatMoney(report.summary.posGrossSales)],
      ['Direct Customer Ledger Invoices (Non-POS)', `${report.summary.manualLedgerBillsCount} entries`, formatMoney(report.summary.manualLedgerGross)],
      ['Taxable Sales Value (Excl. GST)', `${report.outputInvoices.length} taxable`, formatMoney(report.summary.totalTaxableTurnover)],
      ['Output GST Charged / Extracted', `${report.options.outputGstRate}%`, formatMoney(report.summary.totalOutputGst)],
      ['Workshop Overhead Expenses', `${report.summary.expensesCount} entries`, formatMoney(report.summary.expensesGross)],
      ['Raw Material Purchases (Suppliers Credit)', `${report.summary.rawPurchasesCount} bills`, formatMoney(report.summary.rawPurchasesGross)],
      ['Eligible Input Tax Credit', report.options.inputCreditMode === 'recorded_only' ? 'Recorded Tax' : `${report.options.inputGstRate}% Est.`, formatMoney(report.summary.totalInputTaxCredit)],
      ['Net GST Payable / (Credit Carry-Forward)', report.summary.netGstPayable >= 0 ? 'PAYABLE' : 'CREDIT', formatMoney(report.summary.netGstPayable)],
      ['Labour Wages Paid (Non-GST Ref)', 'Payroll', formatMoney(report.summary.labourWagesPaid)],
      ['Customer Payments Collected in Period', 'Cash / Bank', formatMoney(report.summary.customerPaymentsCollected)]
    ],
    [2]
  );

  drawSimpleTable(
    '2. CUSTOMER / PARTY-WISE GST BREAKDOWN',
    ['Customer / Factory', 'Inv', 'Gross (PKR)', 'Taxable Base', 'Output GST', 'Incl. Tax'],
    [34, 8, 14, 15, 14, 15],
    report.partySummary.map(p => [
      p.partyName,
      p.invoiceCount,
      formatMoney(p.grossAmount),
      formatMoney(p.taxableValue),
      formatMoney(p.gstAmount),
      formatMoney(p.invoiceTotalWithTax)
    ]),
    [1, 2, 3, 4, 5]
  );

  drawSimpleTable(
    '3. OUTPUT SALES & TAX INVOICE REGISTER',
    ['Ref #', 'Date', 'Source', 'Customer / Party', 'Taxable Base', 'GST', 'Total'],
    [13, 14, 13, 24, 13, 11, 12],
    report.outputInvoices.map(inv => [
      inv.refId,
      inv.date,
      inv.source,
      inv.partyName,
      formatMoney(inv.taxableValue),
      formatMoney(inv.gstAmount),
      formatMoney(inv.invoiceTotalWithTax)
    ]),
    [4, 5, 6]
  );

  drawSimpleTable(
    '4. INPUT EXPENSES & RAW MATERIAL PURCHASES SCHEDULE',
    ['Date', 'Source', 'Category / Supplier', 'Description', 'Gross', 'Taxable', 'Input GST'],
    [14, 14, 21, 22, 10, 10, 9],
    report.inputRecords.map(inp => [
      inp.date,
      inp.source,
      inp.categoryOrSupplier,
      inp.description,
      formatMoney(inp.grossAmount),
      formatMoney(inp.taxableBase),
      formatMoney(inp.inputGstAmount)
    ]),
    [4, 5, 6]
  );

  // Amount in Words + Official Certification / QR Footer
  ensureSpace(34);
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 12, 'F');
  doc.setFont(font, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  const netLabel =
    report.summary.netGstPayable >= 0 ? 'Net GST Payable in Words' : 'Net Input Tax Credit in Words';
  doc.text(
    `${netLabel}: ${amountInWordsEnglish(Math.abs(report.summary.netGstPayable))}`,
    margin + 3,
    y + 5
  );
  doc.setFont(font, 'normal');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Urdu: ${amountInWordsUrdu(Math.abs(report.summary.netGstPayable))}`,
    margin + 3,
    y + 9.5
  );
  y += 16;

  // QR + Signature & Stamp
  const savedAssets = getSavedSignatureAssets();
  const qrMm = 16;
  if (cfg.showQrCode !== false) {
    drawQrOnJsPdf(doc, getAppBaseOrigin(), margin, y, qrMm, 2);
    doc.setFont(font, 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    doc.text('VERIFIED TAX ACCOUNTING SUMMARY', margin + qrMm + 3, y + 6);
    doc.setFont(font, 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`${report.monthLabel} · NTN ${report.ntn || '—'}`, margin + qrMm + 3, y + 10.5);
  }

  const sigW = contentWidth * 0.44;
  const sigX = pageWidth - margin - sigW;
  const footerStageH = 22;
  doc.setDrawColor(148, 163, 184);
  doc.line(sigX, y + footerStageH * 0.72, pageWidth - margin, y + footerStageH * 0.72);
  doc.setFont(font, 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    (cfg.certificationLabel || 'Authorized Signature & Official Stamp').trim(),
    sigX + sigW / 2,
    y + footerStageH * 0.72 + 4,
    { align: 'center' }
  );

  const sigP = cfg.signaturePlacement || DEFAULT_SIGNATURE_PLACEMENT;
  const stampP = cfg.stampPlacement || DEFAULT_STAMP_PLACEMENT;
  const sigReady = cfg.showOfficialSignature !== false ? getPdfReadySignatureAsset(savedAssets.signatureUrl) : null;
  if (sigReady) {
    drawJsPdfImageContained(
      doc,
      sigReady.src,
      sigReady.fmt,
      margin + (sigP.xPct / 100) * contentWidth,
      y + (sigP.yPct / 100) * footerStageH,
      (sigP.wPct / 100) * contentWidth,
      (sigP.hPct / 100) * footerStageH
    );
  }
  const stampReady = cfg.showOfficialStamp !== false ? getPdfReadySignatureAsset(savedAssets.stampUrl) : null;
  if (stampReady) {
    drawJsPdfImageContained(
      doc,
      stampReady.src,
      stampReady.fmt,
      margin + (stampP.xPct / 100) * contentWidth,
      y + (stampP.yPct / 100) * footerStageH,
      (stampP.wPct / 100) * contentWidth,
      (stampP.hPct / 100) * footerStageH
    );
  }

  const fileName = `Tax_GST_Summary_${report.monthKey}.pdf`;
  const pdfBlob = doc.output('blob');
  const pdfDataUrl = doc.output('datauristring');

  triggerUniversalDownload({
    fileName,
    content: pdfBlob,
    dataUrl: pdfDataUrl,
    mimeType: 'application/pdf',
    format: 'pdf',
    title: `Monthly Tax & GST Report — ${report.monthLabel}`,
    tableData: {
      title: `Monthly Tax & GST Summary — ${report.monthLabel}`,
      headers: ['Customer / Party', 'Invoices', 'Taxable Value', 'Output GST', 'Total Incl. Tax'],
      rows: report.partySummary.map(p => [
        p.partyName,
        p.invoiceCount,
        formatMoney(p.taxableValue),
        formatMoney(p.gstAmount),
        formatMoney(p.invoiceTotalWithTax)
      ]),
      orientation: 'portrait',
      companyName: cfg.companyName,
      subtitle: cfg.subtitle,
      customNote: `Output GST: ${formatMoney(report.summary.totalOutputGst)} | Input Credit: ${formatMoney(report.summary.totalInputTaxCredit)} | Net GST Payable: ${formatMoney(report.summary.netGstPayable)}`
    }
  });

  recordExport({
    title: `Tax & GST Accounting PDF — ${report.monthLabel}`,
    category: 'report',
    format: 'pdf',
    fileName,
    fileSize: `${Math.max(40, Math.round(pdfBlob.size / 1024))} KB`,
    dataUrl: pdfDataUrl,
    description: `NTN: ${report.ntn || '—'} · Output GST: ${formatMoney(report.summary.totalOutputGst)} · Net GST Payable: ${formatMoney(report.summary.netGstPayable)}`,
    recordCount: report.outputInvoices.length + report.inputRecords.length,
    totalAmount: Math.round(report.summary.netGstPayable)
  });

  return { fileName, pdfBlob, pdfDataUrl };
}

/**
 * Builds an ExportTablePayload compatible with ExportCustomizerModal & exportTableJPG.
 */
export function buildMonthlyTaxGstExportPayload(report: MonthlyTaxGstReport) {
  const headers = [
    'Ref / Period',
    'Source / Party',
    'Entries',
    'Gross (PKR)',
    'Taxable Base',
    'GST Tax',
    'Total / Status'
  ];

  const rows: (string | number)[][] = [
    [
      report.monthKey,
      'TOTAL OUTPUT SALES (TAXABLE)',
      `${report.outputInvoices.length}`,
      formatMoney(report.summary.totalBilledWithTax),
      formatMoney(report.summary.totalTaxableTurnover),
      formatMoney(report.summary.totalOutputGst),
      `${report.options.outputGstRate}% ${report.options.taxBasis.toUpperCase()}`
    ],
    [
      report.monthKey,
      'TOTAL INPUT PURCHASES & EXPENSES',
      `${report.inputRecords.length}`,
      formatMoney(report.summary.expensesGross + report.summary.rawPurchasesGross),
      formatMoney(
        report.inputRecords.reduce((s, r) => s + r.taxableBase, 0)
      ),
      formatMoney(report.summary.totalInputTaxCredit),
      report.options.inputCreditMode === 'recorded_only' ? 'Explicit Tax' : `${report.options.inputGstRate}% Est.`
    ],
    [
      report.monthKey,
      'NET GST PAYABLE / (CREDIT)',
      '-',
      '-',
      '-',
      formatMoney(report.summary.netGstPayable),
      report.summary.netGstPayable >= 0 ? 'PAYABLE' : 'CARRY-FORWARD CREDIT'
    ],
    ...report.partySummary.map(p => [
      'Party Summary',
      p.partyName,
      p.invoiceCount,
      formatMoney(p.grossAmount),
      formatMoney(p.taxableValue),
      formatMoney(p.gstAmount),
      formatMoney(p.invoiceTotalWithTax)
    ])
  ];

  return {
    title: `Monthly Tax & GST Summary (${report.monthLabel})`,
    headers,
    rows,
    filename: `Tax_GST_Summary_${report.monthKey}`,
    companyName: report.companyName,
    subtitle: `NTN: ${report.ntn || 'Not Set'} · STRN: ${report.salesTaxReg || 'Not Set'} · Period: ${report.monthLabel}`,
    balanceFooterText: `Output GST: ${formatMoney(report.summary.totalOutputGst)} | Input Credit: ${formatMoney(report.summary.totalInputTaxCredit)} | Net GST Payable: ${formatMoney(report.summary.netGstPayable)} (${report.outputInvoices.length} output, ${report.inputRecords.length} input records)`,
    defaultFormat: 'pdf' as const,
    initialOrientation: 'landscape' as const,
    initialPaperSize: 'a4' as const
  };
}

export async function exportMonthlyTaxGstJPG(report: MonthlyTaxGstReport): Promise<string> {
  const payload = buildMonthlyTaxGstExportPayload(report);
  return exportTableJPG(
    payload.title,
    payload.headers,
    payload.rows,
    payload.filename,
    payload.companyName,
    payload.subtitle,
    payload.balanceFooterText
  );
}

// Keep unused imports clean if needed
export { buildOrderDetailsUrl, generateId };
