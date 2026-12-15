import React, { useState, useMemo } from 'react';
import {
  X,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Sliders,
  Calculator,
  Calendar,
  Check,
  Building2,
  Receipt,
  TrendingUp,
  Scale,
  Loader2
} from 'lucide-react';
import { AppState } from '../types';
import { fmt } from '../utils/helpers';
import { openExportModal } from '../utils/exportSettingsHelper';
import {
  getAvailableTaxMonths,
  getCurrentMonthKey,
  formatMonthKeyLabel,
  computeMonthlyTaxGstReport,
  downloadMonthlyTaxGstCSV,
  exportMonthlyTaxGstPDF,
  exportMonthlyTaxGstJPG,
  buildMonthlyTaxGstExportPayload,
  TaxBasisMode,
  InputTaxCreditMode
} from '../utils/taxGstReport';
import { triggerHaptic } from '../utils/haptics';

interface MonthlyTaxGstExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: AppState;
  initialMonthKey?: string;
  onUpdateTaxRegistration?: (ntn: string, salesTaxReg: string) => void;
}

export const MonthlyTaxGstExportModal: React.FC<MonthlyTaxGstExportModalProps> = ({
  isOpen,
  onClose,
  state,
  initialMonthKey,
  onUpdateTaxRegistration
}) => {
  const availableMonths = useMemo(() => getAvailableTaxMonths(state), [state]);
  const [monthKey, setMonthKey] = useState<string>(
    () => initialMonthKey || availableMonths[0] || getCurrentMonthKey()
  );
  const [outputGstRate, setOutputGstRate] = useState<number>(18);
  const [taxBasis, setTaxBasis] = useState<TaxBasisMode>('inclusive');
  const [inputCreditMode, setInputCreditMode] = useState<InputTaxCreditMode>('recorded_only');
  const [inputGstRate, setInputGstRate] = useState<number>(18);
  const [includeManualLedgerBills, setIncludeManualLedgerBills] = useState<boolean>(true);
  const [includeScrapSales, setIncludeScrapSales] = useState<boolean>(false);
  const [ntn, setNtn] = useState<string>(() => state.ntn || '');
  const [salesTaxReg, setSalesTaxReg] = useState<string>(() => state.salesTaxReg || '');
  const [previewTab, setPreviewTab] = useState<'parties' | 'output' | 'input'>('parties');
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [isExportingJpg, setIsExportingJpg] = useState(false);

  const report = useMemo(
    () =>
      computeMonthlyTaxGstReport(state, {
        monthKey,
        outputGstRate,
        taxBasis,
        inputCreditMode,
        inputGstRate,
        includeManualLedgerBills,
        includeScrapSales,
        ntn: ntn.trim(),
        salesTaxReg: salesTaxReg.trim()
      }),
    [
      state,
      monthKey,
      outputGstRate,
      taxBasis,
      inputCreditMode,
      inputGstRate,
      includeManualLedgerBills,
      includeScrapSales,
      ntn,
      salesTaxReg
    ]
  );

  if (!isOpen) return null;

  const isTaxIdDirty =
    ntn.trim() !== (state.ntn || '').trim() ||
    salesTaxReg.trim() !== (state.salesTaxReg || '').trim();

  const flashNotice = (msg: string) => {
    setExportFeedback(msg);
    setTimeout(() => {
      setExportFeedback(prev => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleSaveTaxIds = () => {
    if (onUpdateTaxRegistration) {
      onUpdateTaxRegistration(ntn.trim(), salesTaxReg.trim());
      triggerHaptic('success');
      flashNotice('NTN & STRN saved to workshop profile');
    }
  };

  const handleDownloadCSV = () => {
    const file = downloadMonthlyTaxGstCSV(report);
    triggerHaptic('success');
    flashNotice(`CSV Exported: ${file}`);
  };

  const handleDownloadPDF = () => {
    const res = exportMonthlyTaxGstPDF(report);
    triggerHaptic('success');
    flashNotice(`PDF Exported: ${res.fileName}`);
  };

  const handleDownloadJPG = async () => {
    setIsExportingJpg(true);
    try {
      await exportMonthlyTaxGstJPG(report);
      triggerHaptic('success');
      flashNotice(`JPG Exported: Tax_GST_Summary_${report.monthKey}.jpg`);
    } finally {
      setIsExportingJpg(false);
    }
  };

  const handleOpenCustomizer = () => {
    const payload = buildMonthlyTaxGstExportPayload(report);
    onClose();
    openExportModal(payload);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-[var(--yellow)] shrink-0">
              <Calculator size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="font-serif font-black text-base sm:text-lg text-[var(--text)] truncate">
                Monthly Tax & GST Accounting Summary
              </h3>
              <p className="text-[11px] font-mono text-[var(--text-dim)] truncate">
                FBR / Accountant Ready Sales Tax Register, Input Credits & Net GST Liability
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] flex items-center justify-center text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer shrink-0"
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Configuration Controls Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3.5">
            {/* Period Selector */}
            <div>
              <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-dim)] flex items-center gap-1 mb-1.5">
                <Calendar size={11} className="text-[var(--yellow)]" />
                <span>Reporting Month</span>
              </label>
              <select
                value={monthKey}
                onChange={e => setMonthKey(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono font-semibold text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
              >
                {availableMonths.map(mk => (
                  <option key={mk} value={mk}>
                    {formatMonthKeyLabel(mk)} ({mk})
                  </option>
                ))}
                <option value="ALL">All Months (Consolidated YTD)</option>
              </select>
            </div>

            {/* Output GST Rate & Presets */}
            <div>
              <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-dim)] flex items-center justify-between gap-1 mb-1.5">
                <span>Output GST Rate (%)</span>
                <span className="flex items-center gap-1">
                  {[0, 17, 18].map(r => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setOutputGstRate(r)}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition cursor-pointer ${
                        outputGstRate === r
                          ? 'bg-[var(--yellow)] text-black'
                          : 'bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      {r}%
                    </button>
                  ))}
                </span>
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={outputGstRate}
                onChange={e => setOutputGstRate(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono font-semibold text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none tabular-nums"
              />
            </div>

            {/* Tax Calculation Basis */}
            <div>
              <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-dim)] block mb-1.5">
                Sales Invoice Basis
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] font-mono">
                <button
                  type="button"
                  onClick={() => setTaxBasis('inclusive')}
                  className={`py-1.5 px-2 rounded text-[11px] font-bold transition cursor-pointer ${
                    taxBasis === 'inclusive'
                      ? 'bg-[var(--yellow)] text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                  title="Extract GST out of billed invoice total"
                >
                  Tax-Inclusive
                </button>
                <button
                  type="button"
                  onClick={() => setTaxBasis('exclusive')}
                  className={`py-1.5 px-2 rounded text-[11px] font-bold transition cursor-pointer ${
                    taxBasis === 'exclusive'
                      ? 'bg-[var(--yellow)] text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                  title="Add GST on top of billed sales total"
                >
                  Tax-Exclusive
                </button>
              </div>
            </div>

            {/* Input Tax Credit Mode */}
            <div>
              <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-dim)] block mb-1.5">
                Input Tax Credit Source
              </label>
              <select
                value={inputCreditMode}
                onChange={e => setInputCreditMode(e.target.value as InputTaxCreditMode)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono font-semibold text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
              >
                <option value="recorded_only">Recorded Tax Fields Only</option>
                <option value="expenses_and_raw_rate">Expenses + Raw Purchases ({inputGstRate}%)</option>
              </select>
            </div>
          </div>

          {/* NTN / STRN & Scope Checkboxes */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end bg-[var(--panel-raised)]/60 border border-[var(--steel-line)] rounded-xl p-3.5">
            <div className="lg:col-span-3">
              <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-dim)] block mb-1">
                Business NTN #
              </label>
              <input
                type="text"
                value={ntn}
                onChange={e => setNtn(e.target.value)}
                placeholder="e.g. 4128956-8"
                className="w-full px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
              />
            </div>

            <div className="lg:col-span-3">
              <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-dim)] block mb-1">
                Sales Tax Reg (STRN)
              </label>
              <input
                type="text"
                value={salesTaxReg}
                onChange={e => setSalesTaxReg(e.target.value)}
                placeholder="e.g. 08-01-8412-911-28"
                className="w-full px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
              />
            </div>

            {inputCreditMode === 'expenses_and_raw_rate' && (
              <div className="lg:col-span-2">
                <label className="text-[10px] font-mono font-bold uppercase text-[var(--text-dim)] block mb-1">
                  Input GST %
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={inputGstRate}
                  onChange={e => setInputGstRate(Math.max(0, parseFloat(e.target.value) || 0))}
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none tabular-nums"
                />
              </div>
            )}

            <div className={`${inputCreditMode === 'expenses_and_raw_rate' ? 'lg:col-span-4' : 'lg:col-span-6'} flex flex-wrap items-center gap-3 justify-between`}>
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-[var(--text)]">
                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeManualLedgerBills}
                    onChange={e => setIncludeManualLedgerBills(e.target.checked)}
                    className="accent-[var(--yellow)] w-3.5 h-3.5"
                  />
                  <span>Direct Ledger Bills</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeScrapSales}
                    onChange={e => setIncludeScrapSales(e.target.checked)}
                    className="accent-[var(--yellow)] w-3.5 h-3.5"
                  />
                  <span>Scrap Sales</span>
                </label>
              </div>

              {onUpdateTaxRegistration && isTaxIdDirty && (
                <button
                  type="button"
                  onClick={handleSaveTaxIds}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-bold hover:bg-emerald-500 hover:text-black transition cursor-pointer whitespace-nowrap"
                >
                  Save NTN / STRN
                </button>
              )}
            </div>
          </div>

          {/* Live 4-Card Accounting Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono">
            <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
              <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
                <span>Taxable Turnover</span>
                <TrendingUp size={13} className="text-[var(--yellow)]" />
              </div>
              <div className="text-lg sm:text-xl font-black text-[var(--text)] mt-1 tabular-nums">
                {fmt(report.summary.totalTaxableTurnover)}
              </div>
              <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                {report.outputInvoices.length} invoice(s) · Excl. GST
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35">
              <div className="flex items-center justify-between text-[10px] uppercase text-amber-700 dark:text-amber-300 font-bold">
                <span>Output GST ({outputGstRate}%)</span>
                <Receipt size={13} className="text-amber-600 dark:text-amber-400" />
              </div>
              <div className="text-lg sm:text-xl font-black text-amber-700 dark:text-amber-300 mt-1 tabular-nums">
                {fmt(report.summary.totalOutputGst)}
              </div>
              <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                Billed Total: {fmt(report.summary.totalBilledWithTax)}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/35">
              <div className="flex items-center justify-between text-[10px] uppercase text-sky-700 dark:text-sky-300 font-bold">
                <span>Input Tax Credit</span>
                <Building2 size={13} className="text-sky-600 dark:text-sky-400" />
              </div>
              <div className="text-lg sm:text-xl font-black text-sky-700 dark:text-sky-300 mt-1 tabular-nums">
                {fmt(report.summary.totalInputTaxCredit)}
              </div>
              <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                Exp {fmt(report.summary.expensesGross)} · Raw {fmt(report.summary.rawPurchasesGross)}
              </div>
            </div>

            <div
              className={`p-3.5 rounded-xl border ${
                report.summary.netGstPayable >= 0
                  ? 'bg-rose-500/10 border-rose-500/35'
                  : 'bg-emerald-500/10 border-emerald-500/35'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] uppercase font-bold text-[var(--text-dim)]">
                <span>{report.summary.netGstPayable >= 0 ? 'Net GST Payable' : 'Net Tax Credit'}</span>
                <Scale
                  size={13}
                  className={
                    report.summary.netGstPayable >= 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }
                />
              </div>
              <div
                className={`text-lg sm:text-xl font-black mt-1 tabular-nums ${
                  report.summary.netGstPayable >= 0
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {fmt(Math.abs(report.summary.netGstPayable))}
              </div>
              <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
                {report.summary.netGstPayable >= 0
                  ? 'Output GST minus Input Credit'
                  : 'Carry-forward Input Tax Credit'}
              </div>
            </div>
          </div>

          {/* Preview Schedules Tabs */}
          <div className="border border-[var(--steel-line)] rounded-xl overflow-hidden bg-[var(--panel-raised)]/40">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[var(--panel-raised)] border-b border-[var(--steel-line)]">
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewTab('parties')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                    previewTab === 'parties'
                      ? 'bg-[var(--yellow)] text-black'
                      : 'bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Party-Wise ({report.partySummary.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('output')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                    previewTab === 'output'
                      ? 'bg-[var(--yellow)] text-black'
                      : 'bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Sales Tax Register ({report.outputInvoices.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('input')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                    previewTab === 'input'
                      ? 'bg-[var(--yellow)] text-black'
                      : 'bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Expenses & Raw Input ({report.inputRecords.length})
                </button>
              </div>
              <span className="text-[11px] font-mono text-[var(--text-dim)]">
                Period: {report.monthLabel}
              </span>
            </div>

            <div className="max-h-60 overflow-auto">
              {previewTab === 'parties' && (
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead className="sticky top-0 bg-[var(--panel-raised)] text-[10px] uppercase text-[var(--text-dim)] border-b border-[var(--steel-line)]">
                    <tr>
                      <th className="py-2 px-3">Customer / Factory</th>
                      <th className="py-2 px-3 text-right">Invoices</th>
                      <th className="py-2 px-3 text-right">Taxable Value</th>
                      <th className="py-2 px-3 text-right">Output GST</th>
                      <th className="py-2 px-3 text-right">Total Incl. Tax</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--steel-line)]/60">
                    {report.partySummary.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[var(--text-dim)]">
                          No taxable sales or ledger invoices recorded for {report.monthLabel}.
                        </td>
                      </tr>
                    ) : (
                      report.partySummary.map(p => (
                        <tr key={p.partyName} className="hover:bg-[var(--panel-raised)]/60">
                          <td className="py-2 px-3 font-sans font-semibold text-[var(--text)]">
                            {p.partyName}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[var(--text-dim)]">
                            {p.invoiceCount}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[var(--text)]">
                            {fmt(p.taxableValue)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-amber-600 dark:text-amber-400">
                            {fmt(p.gstAmount)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-[var(--text)]">
                            {fmt(p.invoiceTotalWithTax)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {previewTab === 'output' && (
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead className="sticky top-0 bg-[var(--panel-raised)] text-[10px] uppercase text-[var(--text-dim)] border-b border-[var(--steel-line)]">
                    <tr>
                      <th className="py-2 px-3">Ref</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Source</th>
                      <th className="py-2 px-3">Party</th>
                      <th className="py-2 px-3 text-right">Taxable Base</th>
                      <th className="py-2 px-3 text-right">GST</th>
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--steel-line)]/60">
                    {report.outputInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[var(--text-dim)]">
                          No sales invoices in {report.monthLabel}.
                        </td>
                      </tr>
                    ) : (
                      report.outputInvoices.map((inv, idx) => (
                        <tr key={`${inv.refId}-${idx}`} className="hover:bg-[var(--panel-raised)]/60">
                          <td className="py-2 px-3 font-bold text-[var(--yellow)]">{inv.refId}</td>
                          <td className="py-2 px-3 text-[var(--text-dim)]">{inv.date}</td>
                          <td className="py-2 px-3 text-[var(--text-dim)]">{inv.source}</td>
                          <td className="py-2 px-3 font-sans font-semibold text-[var(--text)]">
                            {inv.partyName}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{fmt(inv.taxableValue)}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-amber-600 dark:text-amber-400">
                            {fmt(inv.gstAmount)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold">
                            {fmt(inv.invoiceTotalWithTax)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {previewTab === 'input' && (
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead className="sticky top-0 bg-[var(--panel-raised)] text-[10px] uppercase text-[var(--text-dim)] border-b border-[var(--steel-line)]">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Source</th>
                      <th className="py-2 px-3">Category / Supplier</th>
                      <th className="py-2 px-3">Description</th>
                      <th className="py-2 px-3 text-right">Gross</th>
                      <th className="py-2 px-3 text-right">Input GST</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--steel-line)]/60">
                    {report.inputRecords.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[var(--text-dim)]">
                          No expenses or raw material purchases in {report.monthLabel}.
                        </td>
                      </tr>
                    ) : (
                      report.inputRecords.map((inp, idx) => (
                        <tr key={`${inp.refId}-${idx}`} className="hover:bg-[var(--panel-raised)]/60">
                          <td className="py-2 px-3 text-[var(--text-dim)]">{inp.date}</td>
                          <td className="py-2 px-3 text-[var(--text-dim)]">{inp.source}</td>
                          <td className="py-2 px-3 font-sans font-semibold text-[var(--text)]">
                            {inp.categoryOrSupplier}
                          </td>
                          <td className="py-2 px-3 font-sans text-[var(--text-dim)] max-w-[220px] truncate">
                            {inp.description}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{fmt(inp.grossAmount)}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-sky-600 dark:text-sky-400">
                            {fmt(inp.inputGstAmount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {exportFeedback && (
            <div className="px-3.5 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-bold flex items-center gap-2">
              <Check size={14} />
              <span>{exportFeedback}</span>
            </div>
          )}
        </div>

        {/* Footer Export Actions */}
        <div className="px-4 sm:px-6 py-3.5 bg-[var(--panel-raised)] border-t border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 shrink-0 font-mono">
          <button
            type="button"
            onClick={handleOpenCustomizer}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
            title="Open full Export Studio customizer for paper size, fonts, and stamp layout"
          >
            <Sliders size={14} />
            <span>Customize Studio</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCSV}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-black text-xs font-bold transition cursor-pointer"
            >
              <FileSpreadsheet size={14} />
              <span>Export Accounting CSV</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJPG}
              disabled={isExportingJpg}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              {isExportingJpg ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />}
              <span>Export JPG</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPDF}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--yellow)] text-black hover:brightness-110 text-xs font-bold transition cursor-pointer shadow-xs"
            >
              <FileText size={14} />
              <span>Generate Tax PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
