import React, { useMemo, useState } from 'react';
import {
  CustomLedger,
  CustomLedgerEntry,
  AppLanguage,
  LedgerColumnConfig,
  ExportDocumentConfig
} from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, todayISO, downloadCSV, exportTablePDF } from '../utils/helpers';
import { exportTableJPG } from '../utils/exportManager';
import {
  buildLedgerExportTableData,
  getStoredLedgerColumnConfig,
  saveStoredLedgerColumnConfig
} from '../utils/ledgerExportHelper';
import {
  Trash2,
  Download,
  FileText,
  Sliders,
  Edit2,
  Image as ImageIcon,
  Plus,
  Minus,
  Scale,
  Wrench,
  Package,
  Layers,
  CheckCircle2,
  Calculator,
  X,
  Check,
  Search,
  AlertTriangle,
  ArrowDown
} from 'lucide-react';
import { EditLedgerEntryModal } from './EditLedgerEntryModal';
import { LedgerStudioModal, DEFAULT_LEDGER_COLUMNS } from './LedgerStudioModal';

const STANDARD_SIZES_WEIGHTS: Record<string, number> = {
  '6 inch': 0.45,
  '12 inch': 0.65,
  '18 inch': 0.85,
  '24 inch': 1.15,
  '30 inch': 1.45,
  '36 inch': 1.85,
  '48 inch': 2.45,
  '60 inch': 3.10
};

const JOB_WORK_OPERATIONS = [
  'Pipe Cutting',
  'Punching / Drilling',
  'Swaging & Threading',
  'Deburring & Edge Grinding',
  'Powder Coating',
  'Packing'
];

interface CustomLedgerDetailModalProps {
  customLedger: CustomLedger;
  language: AppLanguage;
  companyName: string;
  onClose: () => void;
  onAddEntry: (id: string, entry: Omit<CustomLedgerEntry, 'id'>) => void;
  onDeleteEntry: (ledgerId: string, entryId: string) => void;
  onUpdateEntry?: (ledgerId: string, entryId: string, updatedData: any) => void;
  onUpdateSelfWeightStock: (ledgerId: string, deltaKg: number) => void;
  onDeleteCustomLedger?: (ledgerId: string) => void;
}

type EntryFilterType = 'all' | 'job_work' | 'payments' | 'raw_steel';

export const CustomLedgerDetailModal: React.FC<CustomLedgerDetailModalProps> = ({
  customLedger,
  language,
  companyName,
  onClose,
  onAddEntry,
  onDeleteEntry,
  onUpdateEntry,
  onUpdateSelfWeightStock,
  onDeleteCustomLedger
}) => {
  // Modal states
  const [isAddRawModalOpen, setIsAddRawModalOpen] = useState(false);
  const [isDeductRawModalOpen, setIsDeductRawModalOpen] = useState(false);
  const [showEstimatorDrawer, setShowEstimatorDrawer] = useState(false);
  const [confirmDeleteLedgerOpen, setConfirmDeleteLedgerOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Entry search & filter
  const [entrySearch, setEntrySearch] = useState('');
  const [entryFilter, setEntryFilter] = useState<EntryFilterType>('all');

  // Inward Raw Material Modal Form State
  const [rawMaterialType, setRawMaterialType] = useState('M.S. Steel Pipe (16 Gauge)');
  const [rawInwardKg, setRawInwardKg] = useState('');
  const [rawVehicleNo, setRawVehicleNo] = useState('');
  const [rawDriverName, setRawDriverName] = useState('');
  const [rawGateRef, setRawGateRef] = useState('');
  const [rawDate, setRawDate] = useState(todayISO());
  const [rawNotes, setRawNotes] = useState('');
  const [rawLogEntryInLedger, setRawLogEntryInLedger] = useState(true);

  // Deduct / Adjust Raw Material Modal Form State
  const [rawDeductKg, setRawDeductKg] = useState('');
  const [rawDeductReason, setRawDeductReason] = useState('Customer Pickup / Scrap Return');
  const [rawDeductDate, setRawDeductDate] = useState(todayISO());
  const [rawDeductNotes, setRawDeductNotes] = useState('');
  const [rawDeductLogLedger, setRawDeductLogLedger] = useState(true);

  // Composer mode
  const [entryCategory, setEntryCategory] = useState<'job_work' | 'general' | 'payment'>('job_work');
  const [entryDate, setEntryDate] = useState(todayISO());

  // Job-Work (Labour Only) Form State
  const [jwSize, setJwSize] = useState('18 inch');
  const [jwQty, setJwQty] = useState('100');
  const [jwWeightPerRod, setJwWeightPerRod] = useState(String(STANDARD_SIZES_WEIGHTS['18 inch'] || 0.85));
  const [jwLabourRate, setJwLabourRate] = useState('25');
  const [jwSelectedOps, setJwSelectedOps] = useState<string[]>([
    'Pipe Cutting',
    'Punching / Drilling',
    'Swaging & Threading'
  ]);
  const [jwAutoDeductStock, setJwAutoDeductStock] = useState(true);

  // General Debit / Payment Form State
  const [desc, setDesc] = useState('');
  const [size, setSize] = useState('18 inch');
  const [qty, setQty] = useState('');
  const [rate, setRate] = useState('');
  const [debit, setDebit] = useState('');
  const [credit, setCredit] = useState('');

  // Detailed payment & Studio states
  const [editingEntry, setEditingEntry] = useState<CustomLedgerEntry | null>(null);
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [colConfig, setColConfig] = useState<LedgerColumnConfig>(() =>
    getStoredLedgerColumnConfig('custom', DEFAULT_LEDGER_COLUMNS)
  );
  const [entryMethod, setEntryMethod] = useState('Cash');
  const [entryPaidBy, setEntryPaidBy] = useState('');
  const [entryPaidTo, setEntryPaidTo] = useState('');
  const [entryBankName, setEntryBankName] = useState('');
  const [entryAccountNumber, setEntryAccountNumber] = useState('');
  const [entryChequeNo, setEntryChequeNo] = useState('');

  const handleUpdateColConfig = (newCfg: LedgerColumnConfig) => {
    setColConfig(newCfg);
    saveStoredLedgerColumnConfig('custom', newCfg);
  };

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  // Cumulative running balance computed chronologically
  const entriesWithBalance = useMemo(() => {
    let running = 0;
    return customLedger.entries.map(e => {
      running += (e.debit || 0) - (e.credit || 0);
      return {
        ...e,
        runningBalance: running
      };
    });
  }, [customLedger.entries]);

  const filteredEntries = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    return entriesWithBalance.filter(e => {
      const isRaw =
        e.desc.startsWith('[RAW-INWARD]') ||
        e.desc.startsWith('[RAW-ADJUST]') ||
        ((e.debit || 0) === 0 && (e.credit || 0) === 0 && !!e.weight);
      const isJobWork = e.desc.startsWith('[JOB-WORK]');
      const isPayment = (e.credit || 0) > 0;

      if (entryFilter === 'job_work' && !isJobWork) return false;
      if (entryFilter === 'payments' && !isPayment) return false;
      if (entryFilter === 'raw_steel' && !isRaw) return false;

      if (!q) return true;
      return (
        e.desc.toLowerCase().includes(q) ||
        (e.detail || '').toLowerCase().includes(q) ||
        (e.size || '').toLowerCase().includes(q) ||
        (e.method || '').toLowerCase().includes(q) ||
        (e.paidBy || '').toLowerCase().includes(q) ||
        (e.paidTo || '').toLowerCase().includes(q) ||
        e.date.toLowerCase().includes(q)
      );
    });
  }, [entriesWithBalance, entryFilter, entrySearch]);

  const totalDebit = customLedger.entries.reduce((s, e) => s + (e.debit || 0), 0);
  const totalCredit = customLedger.entries.reduce((s, e) => s + (e.credit || 0), 0);
  const netBalance = totalDebit - totalCredit;
  const filteredDebit = filteredEntries.reduce((s, e) => s + (e.debit || 0), 0);
  const filteredCredit = filteredEntries.reduce((s, e) => s + (e.credit || 0), 0);
  const currentCustomerStock = customLedger.selfWeightStock || 0;

  // Real-time Job-Work Calculations
  const jwParsedQty = parseInt(jwQty, 10) || 0;
  const jwParsedWeightPerRod = parseFloat(jwWeightPerRod) || 0;
  const jwParsedLabourRate = parseFloat(jwLabourRate) || 0;

  const jwTotalSteelNeededKg = Number((jwParsedQty * jwParsedWeightPerRod).toFixed(2));
  const jwTotalLabourCostBilled = Math.round(jwParsedQty * jwParsedLabourRate);
  const jwRemainingCustomerStock = Number((currentCustomerStock - jwTotalSteelNeededKg).toFixed(2));
  const jwHasStockShortage = jwRemainingCustomerStock < 0;

  const handleJwSizeChange = (newSize: string) => {
    setJwSize(newSize);
    if (STANDARD_SIZES_WEIGHTS[newSize]) {
      setJwWeightPerRod(String(STANDARD_SIZES_WEIGHTS[newSize]));
    }
  };

  const toggleJwOperation = (op: string) => {
    setJwSelectedOps(prev =>
      prev.includes(op) ? prev.filter(o => o !== op) : [...prev, op]
    );
  };

  const handleJobWorkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (jwParsedQty <= 0 || jwParsedLabourRate <= 0) {
      setFormError('Enter a valid piece quantity and labour rate.');
      return;
    }

    const opsSummary = jwSelectedOps.length > 0 ? jwSelectedOps.join(', ') : 'Direct Fabrication';
    const entryDesc = `[JOB-WORK] ${jwParsedQty} pcs ${jwSize} Down Rods (${opsSummary}) · Labour @ Rs ${jwParsedLabourRate}/pc · Consumed ${jwTotalSteelNeededKg} kg Customer Steel`;

    onAddEntry(customLedger.id, {
      date: entryDate || todayISO(),
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      desc: entryDesc,
      size: jwSize,
      qty: jwParsedQty,
      rate: jwParsedLabourRate,
      debit: jwTotalLabourCostBilled,
      credit: 0,
      weight: String(jwTotalSteelNeededKg),
      weightPerItem: jwParsedWeightPerRod,
      selfWeightStock: jwAutoDeductStock ? jwRemainingCustomerStock : currentCustomerStock,
      material: 'Customer Steel Pipe',
      detail: `Customer provided raw steel. Billed for labour only (${opsSummary}).`
    });

    if (jwAutoDeductStock && jwTotalSteelNeededKg > 0) {
      onUpdateSelfWeightStock(customLedger.id, -jwTotalSteelNeededKg);
    }

    setJwQty('100');
  };

  const handleQtyRateChange = (newQty: string, newRate: string) => {
    setQty(newQty);
    setRate(newRate);
    const q = parseFloat(newQty) || 0;
    const r = parseFloat(newRate) || 0;
    if (q > 0 && r > 0) {
      setDebit((q * r).toString());
    }
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const dVal = entryCategory === 'payment' ? 0 : parseFloat(debit) || 0;
    const cVal = entryCategory === 'general' ? 0 : parseFloat(credit) || 0;

    if (dVal <= 0 && cVal <= 0) {
      setFormError(
        entryCategory === 'payment'
          ? 'Enter a payment amount greater than zero.'
          : 'Enter a debit / bill amount greater than zero.'
      );
      return;
    }

    onAddEntry(customLedger.id, {
      date: entryDate || todayISO(),
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      desc:
        desc.trim() ||
        (cVal > 0 ? `Payment Received (${entryMethod})` : 'Job-work / Misc debit'),
      size: entryCategory === 'general' ? size : undefined,
      qty: entryCategory === 'general' && qty ? parseInt(qty, 10) : undefined,
      rate: entryCategory === 'general' && rate ? parseFloat(rate) : undefined,
      debit: dVal,
      credit: cVal,
      method: cVal > 0 ? entryMethod : undefined,
      paidBy: cVal > 0 && entryPaidBy.trim() ? entryPaidBy.trim() : undefined,
      paidTo: cVal > 0 && entryPaidTo.trim() ? entryPaidTo.trim() : undefined,
      bankName: cVal > 0 && entryBankName.trim() ? entryBankName.trim() : undefined,
      accountNumber: cVal > 0 && entryAccountNumber.trim() ? entryAccountNumber.trim() : undefined,
      chequeNo: cVal > 0 && entryChequeNo.trim() ? entryChequeNo.trim() : undefined
    });

    setDesc('');
    setQty('');
    setRate('');
    setDebit('');
    setCredit('');
    setEntryPaidBy('');
    setEntryPaidTo('');
    setEntryBankName('');
    setEntryAccountNumber('');
    setEntryChequeNo('');
  };

  const handleSettleFullBalance = () => {
    if (netBalance <= 0) return;
    setFormError(null);
    setEntryCategory('payment');
    setCredit(String(Math.round(netBalance)));
    if (!desc.trim()) {
      setDesc(`Full balance settlement (${entryMethod})`);
    }
  };

  const handleConfirmAddRawMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    const weightVal = parseFloat(rawInwardKg) || 0;
    if (weightVal <= 0) return;

    onUpdateSelfWeightStock(customLedger.id, weightVal);

    if (rawLogEntryInLedger) {
      const detailsList = [
        rawVehicleNo ? `Vehicle: ${rawVehicleNo}` : '',
        rawDriverName ? `Driver: ${rawDriverName}` : '',
        rawGateRef ? `Gate: ${rawGateRef}` : '',
        rawNotes ? rawNotes : ''
      ]
        .filter(Boolean)
        .join(' · ');

      onAddEntry(customLedger.id, {
        date: rawDate || todayISO(),
        time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        desc: `[RAW-INWARD] Customer delivered +${weightVal.toFixed(1)} kg ${rawMaterialType}${
          detailsList ? ` (${detailsList})` : ''
        }`,
        debit: 0,
        credit: 0,
        weight: String(weightVal),
        material: rawMaterialType,
        selfWeightStock: currentCustomerStock + weightVal,
        detail: `Customer provided raw material. Allocated strictly to ${customLedger.name}.`
      });
    }

    setIsAddRawModalOpen(false);
    setRawInwardKg('');
    setRawVehicleNo('');
    setRawDriverName('');
    setRawGateRef('');
    setRawNotes('');
  };

  const handleConfirmDeductRawMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    const deductVal = parseFloat(rawDeductKg) || 0;
    if (deductVal <= 0) return;

    onUpdateSelfWeightStock(customLedger.id, -deductVal);

    if (rawDeductLogLedger) {
      onAddEntry(customLedger.id, {
        date: rawDeductDate || todayISO(),
        time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        desc: `[RAW-ADJUST] Deducted -${deductVal.toFixed(1)} kg customer raw steel (${rawDeductReason})${
          rawDeductNotes ? ` · Note: ${rawDeductNotes}` : ''
        }`,
        debit: 0,
        credit: 0,
        weight: String(-deductVal),
        selfWeightStock: Math.max(0, currentCustomerStock - deductVal)
      });
    }

    setIsDeductRawModalOpen(false);
    setRawDeductKg('');
    setRawDeductNotes('');
  };

  const handleExportCSV = (customCols?: LedgerColumnConfig) => {
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(entriesWithBalance, effectiveCols);
    downloadCSV(`${customLedger.name}_JobWork_Ledger`, headers, rows);
  };

  const handleExportPDF = (customCols?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(entriesWithBalance, effectiveCols);
    exportTablePDF(
      `${customLedger.name} — Job-Work & Ancillary Ledger`,
      headers,
      rows,
      `${customLedger.name.replace(/\s+/g, '_')}_JobWork_Ledger`,
      exportDocConfig?.orientation || 'landscape',
      companyName,
      exportDocConfig?.subtitle || 'Customer Raw Material & Direct Labour Ledger',
      exportDocConfig?.customNote ||
        `Net Financial Due: ${fmt(netBalance)} | Customer Steel Stock: ${currentCustomerStock.toFixed(1)} kg`,
      exportDocConfig
    );
  };

  const handleExportJPG = (customCols?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(entriesWithBalance, effectiveCols);
    exportTableJPG(
      `${customLedger.name} — Job-Work & Ancillary Ledger`,
      headers,
      rows,
      `${customLedger.name.replace(/\s+/g, '_')}_JobWork_Ledger`,
      companyName,
      exportDocConfig?.subtitle || 'Customer Raw Material & Direct Labour Ledger',
      exportDocConfig?.customNote ||
        `Net Financial Due: ${fmt(netBalance)} | Customer Steel Stock: ${currentCustomerStock.toFixed(1)} kg`,
      exportDocConfig
    );
  };

  const activeColCount =
    (colConfig.showDate ? 1 : 0) +
    (colConfig.showTime ? 1 : 0) +
    (colConfig.showDesc ? 1 : 0) +
    1 + // Spec/Qty column
    (colConfig.showDebit ? 1 : 0) +
    (colConfig.showCredit ? 1 : 0) +
    (colConfig.showBalance ? 1 : 0) +
    1; // Action column

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[2px] p-2 sm:p-4 font-sans overflow-y-auto">
      <div className="w-full max-w-5xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3 sm:p-5 shadow-2xl max-h-[94dvh] flex flex-col overflow-y-auto overflow-x-hidden overscroll-y-contain my-auto">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[var(--steel-line)] pb-3 flex-wrap gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="font-serif font-black text-lg sm:text-xl text-[var(--text)]">
                {customLedger.name}
              </h3>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-500 border-l-2 border-amber-500 pl-2">
                Job-Work & Customer Steel Ledger
              </span>
            </div>
            <p className="text-xs text-[var(--text-dim)] mt-0.5">
              Customer supplies raw pipe/steel · Billed strictly for direct labour & fabrication
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {netBalance > 0 && (
              <button
                type="button"
                onClick={handleSettleFullBalance}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/25 text-xs font-bold transition cursor-pointer"
                title="Prefill full balance in Payment Received form"
              >
                Settle {fmt(netBalance)}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowEstimatorDrawer(!showEstimatorDrawer)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer border ${
                showEstimatorDrawer
                  ? 'bg-amber-500 text-black border-amber-500'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)]'
              }`}
              title="Toggle Live Production Capacity & Labour Yield Estimator"
            >
              <Calculator size={13} />
              <span>Estimator</span>
            </button>
            <button
              type="button"
              onClick={() => setIsStudioOpen(true)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/35 text-[var(--yellow)] hover:bg-[var(--yellow)]/25 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              title="Open Ledger Studio to customize columns & export layout"
            >
              <Sliders size={12} />
              <span>Studio</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportPDF()}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--red)] text-xs font-semibold text-[var(--red)] transition cursor-pointer"
            >
              <FileText size={13} />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportJPG()}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--yellow)] transition cursor-pointer"
            >
              <ImageIcon size={13} />
              <span>JPG</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportCSV()}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
            >
              <Download size={13} />
              <span>CSV</span>
            </button>
            {onDeleteCustomLedger && (
              <button
                type="button"
                onClick={() => setConfirmDeleteLedgerOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 hover:border-red-500 text-xs font-semibold text-[var(--red)] transition cursor-pointer"
                title="Delete custom ledger"
              >
                <Trash2 size={13} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Live Estimator & Simulation Drawer */}
        {showEstimatorDrawer && (
          <div className="my-3 p-3.5 rounded-xl bg-[var(--panel-raised)] border border-amber-500/40 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-2">
              <div className="font-bold text-amber-500 flex items-center gap-1.5 uppercase tracking-wider">
                <Calculator size={14} />
                <span>Customer Raw Steel & Labour Estimator</span>
              </div>
              <span className="text-[11px] text-[var(--text-dim)]">
                Based on allocated customer raw steel
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-semibold">Current Steel Balance</div>
                <div className="text-lg font-bold text-[var(--yellow)] font-mono tabular-nums mt-0.5">
                  {currentCustomerStock.toFixed(1)} kg
                </div>
                <div className="text-[10px] text-[var(--text-dim)]">Separately allocated stock</div>
              </div>

              <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-semibold">Production Capacity (18" Rods)</div>
                <div className="text-lg font-bold text-[var(--green)] font-mono tabular-nums mt-0.5">
                  ~{Math.floor(Math.max(0, currentCustomerStock) / 0.85)} pcs
                </div>
                <div className="text-[10px] text-[var(--text-dim)]">At standard 0.85 kg per rod</div>
              </div>

              <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-semibold">Potential Labour Revenue</div>
                <div className="text-lg font-bold text-[var(--text)] font-mono tabular-nums mt-0.5">
                  {fmt(Math.floor(Math.max(0, currentCustomerStock) / 0.85) * (jwParsedLabourRate || 25))}
                </div>
                <div className="text-[10px] text-[var(--text-dim)]">
                  At Rs {jwParsedLabourRate || 25}/pc labour rate
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Balance & Customer Raw Stock KPI Banner */}
        <div className="my-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-semibold">
              Net Financial Balance
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                netBalance > 0
                  ? 'text-[var(--red)]'
                  : netBalance < 0
                  ? 'text-[var(--green)]'
                  : 'text-[var(--text)]'
              }`}
            >
              {fmt(Math.abs(netBalance))}
            </div>
            <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
              {netBalance > 0
                ? 'Receivable from customer'
                : netBalance < 0
                ? 'Advance credit held'
                : 'Account settled (Nil)'}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-semibold">
              <span>Billed vs Paid</span>
              <span className="font-mono tabular-nums">{customLedger.entries.length} entries</span>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-1.5 font-mono tabular-nums text-xs">
              <div>
                <div className="text-[10px] text-[var(--text-dim)]">Labour Billed</div>
                <div className="font-bold text-[var(--red)] text-sm">{fmt(totalDebit)}</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-dim)]">Received</div>
                <div className="font-bold text-[var(--green)] text-sm">{fmt(totalCredit)}</div>
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-between flex-wrap gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-semibold flex items-center gap-1.5">
                <Layers size={12} className="text-amber-500" />
                <span>Allocated Raw Steel</span>
              </div>
              <div className="text-xl font-bold text-[var(--yellow)] mt-1 font-mono tabular-nums">
                {currentCustomerStock.toFixed(1)} <span className="text-xs font-normal text-[var(--text-dim)]">kg</span>
              </div>
              <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
                ~{Math.floor(Math.max(0, currentCustomerStock) / 0.85)} pcs 18" capacity
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                id="btn-add-customer-raw-material"
                onClick={() => setIsAddRawModalOpen(true)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--yellow)] hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1 transition cursor-pointer shadow-sm"
                title="Record customer-supplied raw steel inward"
              >
                <Plus size={13} strokeWidth={2.5} />
                <span>Add Steel</span>
              </button>
              <button
                type="button"
                id="btn-adjust-customer-raw-material"
                onClick={() => setIsDeductRawModalOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-amber-500 text-[var(--text-dim)] hover:text-[var(--text)] text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                title="Deduct or adjust customer raw steel"
              >
                <Minus size={12} />
                <span>Adjust</span>
              </button>
            </div>
          </div>
        </div>

        {/* Search & Entry Filter Toolbar */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 mb-2.5">
          <div className="flex flex-wrap items-center gap-1 bg-[var(--panel-raised)] p-1 rounded-lg border border-[var(--steel-line)] text-xs w-full sm:w-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'job_work', label: 'Job-Work' },
                { id: 'payments', label: 'Payments' },
                { id: 'raw_steel', label: 'Raw Steel' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setEntryFilter(tab.id)}
                className={`flex-1 sm:flex-initial px-2.5 py-1 rounded-md font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  entryFilter === tab.id
                    ? 'bg-[var(--yellow)] text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto sm:flex-initial sm:min-w-[230px]">
            <div className="relative flex-1">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
              <input
                type="text"
                value={entrySearch}
                onChange={e => setEntrySearch(e.target.value)}
                placeholder="Search entries, method, date..."
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--text-dim)] outline-none focus:border-[var(--yellow)]"
              />
            </div>
            {(entrySearch || entryFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setEntrySearch('');
                  setEntryFilter('all');
                }}
                className="px-2 py-1.5 rounded-lg border border-[var(--steel-line)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap shrink-0"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => document.getElementById('custom-ledger-composer')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 text-[var(--yellow)] hover:bg-[var(--yellow)] hover:text-black text-[11px] font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowDown size={12} />
              <span>Log Entry</span>
            </button>
          </div>
        </div>

        {/* Entries Table (Mobile Cards + Desktop Table) */}
        <div className="min-h-[160px] max-h-[44vh] sm:flex-1 sm:max-h-[38vh] overflow-auto max-w-full shrink-0 border border-[var(--steel-line)] rounded-xl ledger-scroll-container ledger-card-shell">
          <table className="w-full text-left text-xs border-collapse sm:min-w-[820px] ledger-responsive-table">
            <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] uppercase text-[10px] border-b border-[var(--steel-line)] sticky top-0 z-10">
              <tr>
                {colConfig.showDate && <th className="p-2.5 whitespace-nowrap min-w-[92px]">Date</th>}
                {colConfig.showTime && <th className="p-2.5 whitespace-nowrap min-w-[68px]">Time</th>}
                {colConfig.showDesc && <th className="p-2.5 min-w-[240px]">Description & Work Details</th>}
                <th className="p-2.5 whitespace-nowrap min-w-[115px]">Size / Qty / Rate</th>
                {colConfig.showDebit && (
                  <th className="p-2.5 text-right whitespace-nowrap min-w-[105px]">Debit (Billed)</th>
                )}
                {colConfig.showCredit && (
                  <th className="p-2.5 text-right whitespace-nowrap min-w-[115px]">Credit (Paid)</th>
                )}
                {colConfig.showBalance && (
                  <th className="p-2.5 text-right whitespace-nowrap min-w-[125px]">Balance</th>
                )}
                <th className="p-2.5 text-center whitespace-nowrap min-w-[75px]">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--steel-line)]">
              {filteredEntries.length === 0 ? (
                <tr className="ledger-empty-row">
                  <td colSpan={activeColCount} className="text-center py-8 text-[var(--text-dim)]">
                    {customLedger.entries.length === 0
                      ? 'No entries logged yet. Click "Add Steel" or log a Job-Work entry below.'
                      : 'No entries match your current filter.'}
                  </td>
                </tr>
              ) : (
                filteredEntries.map(e => {
                  const isRawInward = e.desc.startsWith('[RAW-INWARD]');
                  const isRawAdjust = e.desc.startsWith('[RAW-ADJUST]');
                  const isJobWork = e.desc.startsWith('[JOB-WORK]');
                  const isPayment = (e.credit || 0) > 0;

                  const typeLabel = isRawInward
                    ? 'Raw Inward'
                    : isRawAdjust
                    ? 'Steel Adjust'
                    : isJobWork
                    ? 'Job-Work'
                    : isPayment
                    ? 'Payment'
                    : null;

                  const typeColorClass = isRawInward
                    ? 'text-sky-500'
                    : isRawAdjust
                    ? 'text-orange-500'
                    : isJobWork
                    ? 'text-amber-500'
                    : 'text-[var(--green)]';

                  return (
                    <tr key={e.id} className="hover:bg-[var(--panel-raised)]/60 transition-colors">
                      {colConfig.showDate && (
                        <td className="p-2.5 whitespace-nowrap text-[var(--text-dim)] font-mono tabular-nums" data-label="Date" data-card-role="header-row">
                          <span>{e.date}</span>
                        </td>
                      )}
                      {colConfig.showTime && (
                        <td className="p-2.5 whitespace-nowrap text-[var(--text-dim)] font-mono tabular-nums" data-label="Time" data-card-role="metric">
                          <span>{e.time || '—'}</span>
                        </td>
                      )}
                      {colConfig.showDesc && (
                        <td className="p-2.5" data-label="Description" data-card-role="detail">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            {typeLabel && (
                              <span className={`text-[10px] font-bold uppercase tracking-wider ${typeColorClass}`}>
                                {typeLabel}
                              </span>
                            )}
                            <span className="font-semibold text-[var(--text)]">{e.desc}</span>
                          </div>
                          {e.detail && <div className="text-[11px] text-[var(--text-dim)] mt-0.5">{e.detail}</div>}
                        </td>
                      )}
                      <td className="p-2.5 text-[var(--text-dim)] whitespace-nowrap font-mono tabular-nums" data-label="Size / Qty / Rate" data-card-role="metric">
                        <span>{[e.size, e.qty && `${e.qty} pcs`, e.rate && `@ ${fmt(e.rate)}`].filter(Boolean).join(' · ') || '—'}</span>
                      </td>
                      {colConfig.showDebit && (
                        <td className="p-2.5 text-right font-semibold text-[var(--red)] whitespace-nowrap font-mono tabular-nums" data-label="Debit (Billed)" data-card-role="metric">
                          <span>{e.debit ? fmt(e.debit) : '—'}</span>
                        </td>
                      )}
                      {colConfig.showCredit && (
                        <td className="p-2.5 text-right font-semibold text-[var(--green)] whitespace-nowrap font-mono tabular-nums" data-label="Credit (Paid)" data-card-role="metric">
                          {e.credit ? (
                            <div className="text-right">
                              <div>{fmt(e.credit)}</div>
                              {colConfig.showMethod && e.method && (
                                <div className="text-[10px] text-[var(--yellow)] font-sans font-semibold">
                                  {e.method}
                                </div>
                              )}
                              {(e.paidBy || e.paidTo) && (
                                <div className="text-[10px] text-[var(--text-dim)] font-sans">
                                  {e.paidBy && <span>By {e.paidBy}</span>}
                                  {e.paidBy && e.paidTo && ' · '}
                                  {e.paidTo && <span>To {e.paidTo}</span>}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span>—</span>
                          )}
                        </td>
                      )}
                      {colConfig.showBalance && (
                        <td
                          className={`p-2.5 text-right font-bold whitespace-nowrap font-mono tabular-nums ${
                            e.runningBalance > 0
                              ? 'text-[var(--red)]'
                              : e.runningBalance < 0
                              ? 'text-[var(--green)]'
                              : 'text-[var(--text-dim)]'
                          }`}
                          data-label="Running Balance"
                          data-card-role="metric"
                        >
                          <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                            <span>{fmt(Math.abs(e.runningBalance))}</span>
                            <span className="text-[10px] font-normal text-[var(--text-dim)]">
                              {e.runningBalance > 0 ? 'Dr' : e.runningBalance < 0 ? 'Cr' : ''}
                            </span>
                          </span>
                        </td>
                      )}
                      <td className="p-2.5 text-center whitespace-nowrap" data-label="Actions" data-card-role="actions">
                        <div className="flex items-center justify-end sm:justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingEntry(e)}
                            className="p-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer"
                            title="Edit entry"
                          >
                            <Edit2 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(customLedger.id, e.id)}
                            className="p-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--red)] text-[var(--text-dim)] hover:text-[var(--red)] transition cursor-pointer"
                            title="Delete entry"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Filtered Subtotal Bar */}
        {filteredEntries.length > 0 && (
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-dim)] px-1 flex-wrap gap-2 font-mono tabular-nums">
            <span>
              Showing {filteredEntries.length} of {customLedger.entries.length} entries
            </span>
            <div className="flex items-center gap-4">
              <span>
                Filtered Billed: <strong className="text-[var(--red)]">{fmt(filteredDebit)}</strong>
              </span>
              <span>
                Filtered Paid: <strong className="text-[var(--green)]">{fmt(filteredCredit)}</strong>
              </span>
            </div>
          </div>
        )}

        {/* Composer Section */}
        <div id="custom-ledger-composer" className="mt-3 pt-3 border-t border-[var(--steel-line)] space-y-2.5 text-xs shrink-0">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex flex-wrap items-center gap-1 bg-[var(--panel-raised)] p-1 rounded-xl border border-[var(--steel-line)]">
              <button
                type="button"
                onClick={() => {
                  setEntryCategory('job_work');
                  setFormError(null);
                }}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  entryCategory === 'job_work'
                    ? 'bg-[var(--yellow)] text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <Wrench size={13} />
                <span>1. Job-Work (Labour)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEntryCategory('general');
                  setFormError(null);
                }}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  entryCategory === 'general'
                    ? 'bg-[var(--yellow)] text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <Package size={13} />
                <span>2. General Debit</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEntryCategory('payment');
                  setFormError(null);
                }}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  entryCategory === 'payment'
                    ? 'bg-emerald-500 text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <CheckCircle2 size={13} />
                <span>3. Payment Received</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div className="flex items-center gap-1.5">
                <label className="text-[10px] uppercase font-semibold text-[var(--text-dim)] whitespace-nowrap">Entry Date:</label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={e => setEntryDate(e.target.value)}
                  className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-1 text-xs text-[var(--text)] font-mono outline-none focus:border-[var(--yellow)]"
                />
              </div>

              <button
                type="button"
                onClick={() => setIsAddRawModalOpen(true)}
                className="text-xs text-[var(--yellow)] hover:underline font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus size={12} />
                <span>Receive Steel (+kg)</span>
              </button>
            </div>
          </div>

          {formError && (
            <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/40 text-xs text-[var(--red)] font-medium">
              {formError}
            </div>
          )}

          {/* Form 1: Job-Work Mode */}
          {entryCategory === 'job_work' && (
            <form onSubmit={handleJobWorkSubmit} className="space-y-2.5 bg-[var(--panel-raised)] p-3.5 rounded-xl border border-[var(--steel-line)]">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Rod Length / Size</label>
                  <select
                    value={jwSize}
                    onChange={e => handleJwSizeChange(e.target.value)}
                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--yellow)]"
                  >
                    {Object.keys(STANDARD_SIZES_WEIGHTS).map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                    <option value="Custom Length">Custom Length...</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Quantity (pcs)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={jwQty}
                    onChange={e => setJwQty(e.target.value)}
                    placeholder="e.g. 200"
                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-bold outline-none font-mono tabular-nums focus:border-[var(--yellow)]"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Steel Weight / Rod (kg)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    min="0.1"
                    value={jwWeightPerRod}
                    onChange={e => setJwWeightPerRod(e.target.value)}
                    placeholder="e.g. 0.85"
                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none font-mono tabular-nums focus:border-[var(--yellow)]"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase text-amber-500 font-bold block mb-1">Labour Rate (Rs / pc)</label>
                  <input
                    type="number"
                    step="0.5"
                    required
                    min="1"
                    value={jwLabourRate}
                    onChange={e => setJwLabourRate(e.target.value)}
                    placeholder="e.g. 25"
                    className="w-full bg-[var(--panel)] border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-xs text-[var(--yellow)] font-bold outline-none font-mono tabular-nums focus:border-[var(--yellow)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block">Fabrication Operations:</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {JOB_WORK_OPERATIONS.map(op => {
                    const isSelected = jwSelectedOps.includes(op);
                    return (
                      <button
                        key={op}
                        type="button"
                        onClick={() => toggleJwOperation(op)}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium transition cursor-pointer border ${
                          isSelected
                            ? 'bg-amber-500/20 border-amber-500/50 text-[var(--yellow)]'
                            : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        {isSelected ? '✓ ' : '+ '}
                        {op}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Real-time Math Summary Card */}
              <div className="p-3 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="text-[10px] uppercase text-[var(--text-dim)] font-semibold">Customer Steel Consumed</div>
                  <div className="text-base font-bold text-[var(--yellow)] font-mono tabular-nums mt-0.5">
                    {jwTotalSteelNeededKg.toFixed(1)} kg
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)] font-mono tabular-nums">
                    {jwParsedQty} rods × {jwParsedWeightPerRod} kg/rod
                  </div>
                </div>

                <div>
                  <div className="text-[10px] uppercase text-[var(--text-dim)] font-semibold">Customer Stock Remaining</div>
                  <div
                    className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                      jwHasStockShortage ? 'text-[var(--red)]' : 'text-[var(--green)]'
                    }`}
                  >
                    {jwRemainingCustomerStock.toFixed(1)} kg
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)]">
                    {jwHasStockShortage ? (
                      <span className="text-[var(--red)] font-semibold">
                        Shortage of {Math.abs(jwRemainingCustomerStock).toFixed(1)} kg
                      </span>
                    ) : (
                      <span>Sufficient allocated stock</span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] uppercase text-[var(--text-dim)] font-semibold">Direct Labour Charges</div>
                  <div className="text-base font-bold text-[var(--text)] font-mono tabular-nums mt-0.5">
                    {fmt(jwTotalLabourCostBilled)}
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)]">Labour only (steel Rs 0)</div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                <label className="flex items-center gap-1.5 cursor-pointer text-xs text-[var(--text-dim)]">
                  <input
                    type="checkbox"
                    checked={jwAutoDeductStock}
                    onChange={e => setJwAutoDeductStock(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span>Auto-deduct {jwTotalSteelNeededKg.toFixed(1)} kg from customer raw stock</span>
                </label>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--yellow)] hover:bg-amber-400 text-black font-bold uppercase text-xs shadow-sm transition cursor-pointer flex items-center gap-1.5"
                >
                  <Check size={14} strokeWidth={2.5} />
                  <span>Save Job-Work ({fmt(jwTotalLabourCostBilled)})</span>
                </button>
              </div>
            </form>
          )}

          {/* Form 2: General Billed Entry */}
          {entryCategory === 'general' && (
            <form onSubmit={handleAddSubmit} className="space-y-2.5 bg-[var(--panel-raised)] p-3.5 rounded-xl border border-[var(--steel-line)]">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  required
                  value={desc}
                  onChange={e => setDesc(e.target.value)}
                  placeholder="Description (e.g. 500 rods made, special threading)"
                  className="sm:col-span-2 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--yellow)]"
                />
                <input
                  type="text"
                  value={size}
                  onChange={e => setSize(e.target.value)}
                  placeholder='Size (e.g. 18")'
                  className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--yellow)]"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    value={qty}
                    onChange={e => handleQtyRateChange(e.target.value, rate)}
                    placeholder="Qty (pcs)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs text-[var(--text)] font-mono outline-none focus:border-[var(--yellow)]"
                  />
                  <input
                    type="number"
                    value={rate}
                    onChange={e => handleQtyRateChange(qty, e.target.value)}
                    placeholder="Rate/pc"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs text-[var(--text)] font-mono outline-none focus:border-[var(--yellow)]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <input
                  type="number"
                  min="1"
                  required
                  value={debit}
                  onChange={e => setDebit(e.target.value)}
                  placeholder="Debit / Billed (Rs)"
                  className="w-full sm:w-56 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--red)] font-bold font-mono outline-none focus:border-[var(--yellow)]"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[var(--yellow)] hover:bg-amber-400 text-black font-bold uppercase text-xs shadow-sm transition cursor-pointer"
                >
                  Save Debit Entry
                </button>
              </div>
            </form>
          )}

          {/* Form 3: Payment Received */}
          {entryCategory === 'payment' && (
            <form onSubmit={handleAddSubmit} className="space-y-2.5 bg-[var(--panel-raised)] p-3.5 rounded-xl border border-[var(--steel-line)]">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">
                    Amount Received (Rs)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={credit}
                    onChange={e => setCredit(e.target.value)}
                    placeholder="e.g. 50000"
                    className="w-full bg-[var(--panel)] border border-emerald-500/50 rounded-lg px-2.5 py-1.5 text-xs text-[var(--green)] font-bold outline-none font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">
                    Payment Method
                  </label>
                  <select
                    value={entryMethod}
                    onChange={e => setEntryMethod(e.target.value)}
                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--yellow)]"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Online Transfer">Online Transfer</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="JazzCash / EasyPaisa">JazzCash / EasyPaisa</option>
                    <option value="Material / Product Contra">Material / Product Contra (Barter)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">
                    Paid By (Party / Person)
                  </label>
                  <input
                    type="text"
                    value={entryPaidBy}
                    onChange={e => setEntryPaidBy(e.target.value)}
                    placeholder="e.g. Haji Munir"
                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">
                    Received In (Account / Cashier)
                  </label>
                  <input
                    type="text"
                    value={entryPaidTo}
                    onChange={e => setEntryPaidTo(e.target.value)}
                    placeholder="e.g. Workshop Cashier"
                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={desc}
                  onChange={e => setDesc(e.target.value)}
                  placeholder="Optional note / slip ref..."
                  className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                />
                <input
                  type="text"
                  value={entryBankName}
                  onChange={e => setEntryBankName(e.target.value)}
                  placeholder="Bank name (optional)"
                  className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                />
                <input
                  type="text"
                  value={entryChequeNo}
                  onChange={e => setEntryChequeNo(e.target.value)}
                  placeholder="Cheque / Ref # (optional)"
                  className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none font-mono"
                />
              </div>

              <div className="flex items-center justify-between pt-1 flex-wrap gap-2">
                {netBalance > 0 ? (
                  <button
                    type="button"
                    onClick={handleSettleFullBalance}
                    className="text-xs font-semibold text-emerald-500 hover:underline cursor-pointer"
                  >
                    Fill full due balance ({fmt(netBalance)})
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold uppercase text-xs shadow-sm transition cursor-pointer"
                >
                  Record Payment ({fmt(parseFloat(credit) || 0)})
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Confirm Delete Custom Ledger Modal */}
      {confirmDeleteLedgerOpen && onDeleteCustomLedger && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/75 p-4 font-sans overflow-y-auto">
          <div className="w-full max-w-md bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-red-500/15 text-[var(--red)] border border-red-500/30">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h4 className="font-serif font-bold text-base text-[var(--text)]">
                  Delete Custom Ledger?
                </h4>
                <p className="text-xs text-[var(--text-dim)] mt-1">
                  This will remove <strong className="text-[var(--text)]">{customLedger.name}</strong> and its{' '}
                  {customLedger.entries.length} ledger records.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--steel-line)]">
              <button
                type="button"
                onClick={() => setConfirmDeleteLedgerOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--panel-raised)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteLedgerOpen(false);
                  onDeleteCustomLedger(customLedger.id);
                }}
                className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
              >
                Delete Ledger
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: Customer Raw Material Inward Window */}
      {isAddRawModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-3 sm:p-4 font-sans overflow-y-auto">
          <div className="w-full max-w-lg bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3.5 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-start justify-between border-b border-[var(--steel-line)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/15 text-[var(--yellow)] border border-amber-500/30">
                  <Scale size={20} />
                </div>
                <div>
                  <h4 className="font-serif font-black text-base text-[var(--text)]">
                    Receive Customer Raw Material
                  </h4>
                  <p className="text-xs text-[var(--text-dim)]">
                    Party: <strong className="text-[var(--text)]">{customLedger.name}</strong> · Allocated Inventory
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddRawModalOpen(false)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleConfirmAddRawMaterial} className="space-y-3 text-xs">
              <div>
                <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Material Specification</label>
                <select
                  value={rawMaterialType}
                  onChange={e => setRawMaterialType(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                >
                  <option value="M.S. Steel Pipe (16 Gauge)">M.S. Steel Pipe (16 Gauge)</option>
                  <option value="M.S. Steel Pipe (14 Gauge)">M.S. Steel Pipe (14 Gauge)</option>
                  <option value="Heavy Gauge Prime Pipe">Heavy Gauge Prime Pipe</option>
                  <option value="Steel Rod Coils">Steel Rod Coils</option>
                  <option value="Hardware / Earthing Bolt Sets">Hardware / Earthing Bolt Sets</option>
                  <option value="Customer Custom Pipe">Customer Custom Pipe</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] uppercase text-[var(--yellow)] font-bold block mb-1">
                  Inward Weight (kg)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    required
                    min="0.1"
                    value={rawInwardKg}
                    onChange={e => setRawInwardKg(e.target.value)}
                    placeholder="e.g. 500.0"
                    className="w-full bg-[var(--panel-raised)] border border-amber-500/60 focus:border-[var(--yellow)] rounded-xl pl-3 pr-10 py-2.5 text-sm font-bold text-[var(--yellow)] font-mono outline-none"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-dim)] font-bold">
                    kg
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Vehicle / Bilty No.</label>
                  <input
                    type="text"
                    value={rawVehicleNo}
                    onChange={e => setRawVehicleNo(e.target.value)}
                    placeholder="e.g. LES-1980"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Driver / Delivered By</label>
                  <input
                    type="text"
                    value={rawDriverName}
                    onChange={e => setRawDriverName(e.target.value)}
                    placeholder="e.g. M. Aslam"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Gate Pass / Slip Ref #</label>
                  <input
                    type="text"
                    value={rawGateRef}
                    onChange={e => setRawGateRef(e.target.value)}
                    placeholder="e.g. GP-CUST-042"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)] outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Receiving Date</label>
                  <input
                    type="date"
                    value={rawDate}
                    onChange={e => setRawDate(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Remarks / Quality Condition</label>
                <input
                  type="text"
                  value={rawNotes}
                  onChange={e => setRawNotes(e.target.value)}
                  placeholder="e.g. Customer provided 16G M.S. steel pipe for 18-inch down rods"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px] text-[var(--text-dim)]">
                <span>New Allocated Steel Balance: </span>
                <strong className="text-[var(--text)] font-mono tabular-nums">
                  {(currentCustomerStock + (parseFloat(rawInwardKg) || 0)).toFixed(1)} kg
                </strong>
                <span className="ml-1">
                  (~{Math.floor(Math.max(0, currentCustomerStock + (parseFloat(rawInwardKg) || 0)) / 0.85)} pcs 18" rods)
                </span>
              </div>

              <label className="flex items-center gap-1.5 cursor-pointer text-xs text-[var(--text)] pt-1">
                <input
                  type="checkbox"
                  checked={rawLogEntryInLedger}
                  onChange={e => setRawLogEntryInLedger(e.target.checked)}
                  className="rounded accent-amber-500"
                />
                <span>Also record Inward Slip in this customer ledger table</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => setIsAddRawModalOpen(false)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--yellow)] hover:bg-amber-400 text-black font-bold text-xs uppercase shadow-sm transition cursor-pointer flex items-center gap-1.5"
                >
                  <Plus size={14} strokeWidth={2.5} />
                  <span>Confirm Inward (+{parseFloat(rawInwardKg) || 0} kg)</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Customer Raw Material Deduction / Adjustment Window */}
      {isDeductRawModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-3 sm:p-4 font-sans overflow-y-auto">
          <div className="w-full max-w-lg bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3.5 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-start justify-between border-b border-[var(--steel-line)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-red-500/15 text-[var(--red)] border border-red-500/30">
                  <Minus size={20} />
                </div>
                <div>
                  <h4 className="font-serif font-black text-base text-[var(--text)]">
                    Deduct / Adjust Customer Steel
                  </h4>
                  <p className="text-xs text-[var(--text-dim)]">
                    Party: <strong className="text-[var(--text)]">{customLedger.name}</strong> · Current:{' '}
                    {currentCustomerStock.toFixed(1)} kg
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDeductRawModalOpen(false)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleConfirmDeductRawMaterial} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Adjustment Reason</label>
                  <select
                    value={rawDeductReason}
                    onChange={e => setRawDeductReason(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                  >
                    <option value="Customer Pickup / Scrap Return">Customer Pickup / Scrap Return</option>
                    <option value="Off-cut Scrap Write-off">Off-cut Scrap Write-off</option>
                    <option value="Physical Stock Count Correction">Physical Stock Count Correction</option>
                    <option value="Transferred to Other Production Order">Transferred to Other Production Order</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Adjustment Date</label>
                  <input
                    type="date"
                    value={rawDeductDate}
                    onChange={e => setRawDeductDate(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase text-[var(--red)] font-bold block mb-1">
                  Weight to Deduct (kg)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    required
                    min="0.1"
                    max={currentCustomerStock > 0 ? currentCustomerStock : undefined}
                    value={rawDeductKg}
                    onChange={e => setRawDeductKg(e.target.value)}
                    placeholder="e.g. 50.0"
                    className="w-full bg-[var(--panel-raised)] border border-red-500/60 rounded-xl pl-3 pr-10 py-2.5 text-sm font-bold text-[var(--red)] font-mono outline-none"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-dim)] font-bold">
                    kg
                  </span>
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase text-[var(--text-dim)] font-semibold block mb-1">Notes / Voucher Details</label>
                <input
                  type="text"
                  value={rawDeductNotes}
                  onChange={e => setRawDeductNotes(e.target.value)}
                  placeholder="e.g. Customer representative picked up off-cut scrap"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px] text-[var(--text-dim)]">
                <span>Remaining Steel Balance After Deduction: </span>
                <strong className="text-[var(--text)] font-mono tabular-nums">
                  {Math.max(0, currentCustomerStock - (parseFloat(rawDeductKg) || 0)).toFixed(1)} kg
                </strong>
              </div>

              <label className="flex items-center gap-1.5 cursor-pointer text-xs text-[var(--text)] pt-1">
                <input
                  type="checkbox"
                  checked={rawDeductLogLedger}
                  onChange={e => setRawDeductLogLedger(e.target.checked)}
                  className="rounded accent-amber-500"
                />
                <span>Log Adjustment entry in this customer ledger table</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => setIsDeductRawModalOpen(false)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs uppercase shadow-sm transition cursor-pointer flex items-center gap-1.5"
                >
                  <Minus size={14} />
                  <span>Confirm Deduction (-{parseFloat(rawDeductKg) || 0} kg)</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Custom Ledger Entry Modal */}
      {editingEntry && (
        <EditLedgerEntryModal
          isOpen={!!editingEntry}
          onClose={() => setEditingEntry(null)}
          title={`Edit Entry · ${customLedger.name}`}
          ledgerName={customLedger.name}
          entry={editingEntry}
          onSave={updated => {
            if (onUpdateEntry) {
              onUpdateEntry(customLedger.id, editingEntry.id, updated);
            }
          }}
        />
      )}

      {/* Ledger Column & Export Studio Modal */}
      {isStudioOpen && (
        <LedgerStudioModal
          isOpen={isStudioOpen}
          onClose={() => setIsStudioOpen(false)}
          ledgerName={customLedger.name}
          ledgerSubtitle="Customer Raw Material & Direct Labour Ledger"
          columnConfig={colConfig}
          onUpdateColumnConfig={handleUpdateColConfig}
          companyName={companyName}
          activeBalance={netBalance}
          sampleRows={entriesWithBalance}
          onExportCSV={cfg => handleExportCSV(cfg)}
          onExportPDF={(cfg, docCfg) => handleExportPDF(cfg, docCfg)}
          onExportJPG={(cfg, docCfg) => handleExportJPG(cfg, docCfg)}
        />
      )}
    </div>
  );
};
