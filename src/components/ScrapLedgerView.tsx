import React, { useState, useMemo } from 'react';
import {
  Recycle,
  Plus,
  Trash2,
  Edit2,
  Image as ImageIcon,
  Sliders,
  Scale,
  Info,
  Search,
  X,
  RotateCcw,
  Banknote,
  Wallet,
  AlertTriangle,
  Flame,
  ArrowDown,
  MessageSquare
} from 'lucide-react';
import {
  ScrapBuyer,
  ScrapEntry,
  AppLanguage,
  LedgerColumnConfig,
  ExportDocumentConfig,
  RawStockItem,
  Transaction,
  ProductReturn
} from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, todayISO, downloadCSV, exportTablePDF } from '../utils/helpers';
import { exportTableJPG } from '../utils/exportManager';
import { computeScrapBuyerLedgerDetails } from '../utils/mathEngine';
import { computeAllReturnsNetLossGain } from '../utils/returnScrapMath';
import {
  buildLedgerExportTableData,
  getStoredLedgerColumnConfig,
  saveStoredLedgerColumnConfig
} from '../utils/ledgerExportHelper';
import { EditLedgerEntryModal } from './EditLedgerEntryModal';
import { LedgerStudioModal, DEFAULT_LEDGER_COLUMNS } from './LedgerStudioModal';
import { LedgerSmsQuickModal } from './LedgerSmsQuickModal';
import { formatScrapBuyerSmsMessage } from '../utils/smsShare';

interface ScrapLedgerViewProps {
  buyers: ScrapBuyer[];
  rawStock?: RawStockItem[];
  transactions?: Transaction[];
  productReturns?: ProductReturn[];
  language: AppLanguage;
  companyName: string;
  onSaveBuyer: (buyer: ScrapBuyer, oldName?: string) => void;
  onDeleteBuyer: (name: string) => void;
  onAddScrapEntry: (buyerName: string, entry: Omit<ScrapEntry, 'id'>) => void;
  onDeleteScrapEntry: (buyerName: string, entryId: string) => void;
  onUpdateScrapEntry?: (buyerName: string, entryId: string, updatedData: any) => void;
}

type BuyerBalanceFilter = 'all' | 'due' | 'settled_or_advance';
type BuyerSortMode = 'due_desc' | 'weight_desc' | 'name_asc';
type ScrapEntryMode = 'sale' | 'payment';
type LedgerEntryTypeFilter = 'all' | 'sales' | 'payments';
type LedgerDateWindow = 'all' | 'today' | '7d' | '30d';

const SCRAP_GRADE_PRESETS = [
  'MS Lathe Boring (Shavings)',
  'Pipe Cutting Off-Cuts',
  'Defective / Rejected Rods',
  'Press Punching Slugs',
  'Steel Wire Scrap',
  'Mixed Iron & Steel'
];

export const ScrapLedgerView: React.FC<ScrapLedgerViewProps> = ({
  buyers,
  rawStock = [],
  transactions = [],
  productReturns = [],
  language,
  companyName,
  onSaveBuyer,
  onDeleteBuyer,
  onAddScrapEntry,
  onDeleteScrapEntry,
  onUpdateScrapEntry
}) => {
  const [selectedBuyerName, setSelectedBuyerName] = useState<string | null>(null);
  const [smsModalOpen, setSmsModalOpen] = useState(false);
  const [buyerModalMode, setBuyerModalMode] = useState<'add' | 'edit' | null>(null);
  const [editingBuyerOldName, setEditingBuyerOldName] = useState<string | undefined>(undefined);
  const [confirmDeleteBuyer, setConfirmDeleteBuyer] = useState<string | null>(null);

  // Add / Edit Buyer Form
  const [buyerNameInput, setBuyerNameInput] = useState('');
  const [buyerPhoneInput, setBuyerPhoneInput] = useState('');
  const [buyerGradeInput, setBuyerGradeInput] = useState(SCRAP_GRADE_PRESETS[0]);
  const [buyerRateInput, setBuyerRateInput] = useState('');
  const [buyerFormError, setBuyerFormError] = useState('');

  // Quick Entry Modal (from Buyer Card)
  const [quickModalBuyer, setQuickModalBuyer] = useState<ScrapBuyer | null>(null);

  // Directory Search, Filter & Sort
  const [searchQuery, setSearchQuery] = useState('');
  const [balanceFilter, setBalanceFilter] = useState<BuyerBalanceFilter>('all');
  const [sortMode, setSortMode] = useState<BuyerSortMode>('due_desc');

  // Inside Buyer Ledger Filters
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<LedgerEntryTypeFilter>('all');
  const [ledgerDateWindow, setLedgerDateWindow] = useState<LedgerDateWindow>('all');

  // Log Entry Form State (shared cleanly for Buyer Ledger & Quick Modal)
  const [entryMode, setEntryMode] = useState<ScrapEntryMode>('sale');
  const [desc, setDesc] = useState('');
  const [itemName, setItemName] = useState('MS Lathe Boring (Shavings)');
  const [weight, setWeight] = useState('');
  const [rate, setRate] = useState('');
  const [debit, setDebit] = useState('');
  const [credit, setCredit] = useState('');
  const [date, setDate] = useState(todayISO());

  // Detailed payment & Studio states
  const [editingEntry, setEditingEntry] = useState<ScrapEntry | null>(null);
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [colConfig, setColConfig] = useState<LedgerColumnConfig>(() =>
    getStoredLedgerColumnConfig('scrap', DEFAULT_LEDGER_COLUMNS)
  );
  const [showExtendedPaymentFields, setShowExtendedPaymentFields] = useState(false);
  const [entryMethod, setEntryMethod] = useState('Cash');
  const [entryPaidBy, setEntryPaidBy] = useState('');
  const [entryPaidTo, setEntryPaidTo] = useState('');
  const [entryBankName, setEntryBankName] = useState('');
  const [entryAccountNumber, setEntryAccountNumber] = useState('');
  const [entryChequeNo, setEntryChequeNo] = useState('');
  const [linkedReturnId, setLinkedReturnId] = useState('');

  const handleUpdateColConfig = (newCfg: LedgerColumnConfig) => {
    setColConfig(newCfg);
    saveStoredLedgerColumnConfig('scrap', newCfg);
  };

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;
  const today = todayISO();

  const currentBuyer = useMemo(
    () => (selectedBuyerName ? buyers.find(b => b.name === selectedBuyerName) || null : null),
    [buyers, selectedBuyerName]
  );

  // Per-Buyer Metrics Map
  const buyerStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        totalBilled: number;
        totalCollected: number;
        netBalance: number;
        totalWeightKg: number;
        avgRatePerKg: number;
        lastDate: string;
      }
    >();
    for (const b of buyers) {
      let totalBilled = 0;
      let totalCollected = 0;
      let totalWeightKg = 0;
      let lastDate = '';
      for (const e of b.entries) {
        totalBilled += Number(e.debit) || 0;
        totalCollected += Number(e.credit) || 0;
        totalWeightKg += Number(e.weight) || 0;
        if (e.date && e.date > lastDate) lastDate = e.date;
      }
      const netBalance = totalBilled - totalCollected;
      const avgRatePerKg = totalWeightKg > 0 ? totalBilled / totalWeightKg : 0;
      map.set(b.name, { totalBilled, totalCollected, netBalance, totalWeightKg, avgRatePerKg, lastDate });
    }
    return map;
  }, [buyers]);

  // Global Scrap & Metal Loss Analytics + Grade Breakdown
  const scrapAnalytics = useMemo(() => {
    let totalWeightKg = 0;
    let totalBilled = 0;
    let totalCollected = 0;
    let buyersWithDue = 0;

    const gradeTotals = new Map<string, { kg: number; revenue: number; count: number }>();

    for (const b of buyers) {
      const bs = buyerStatsMap.get(b.name);
      if (bs && bs.netBalance > 0) buyersWithDue++;

      for (const e of b.entries) {
        const w = Number(e.weight) || 0;
        const d = Number(e.debit) || 0;
        const c = Number(e.credit) || 0;
        totalWeightKg += w;
        totalBilled += d;
        totalCollected += c;

        if (w > 0 || d > 0) {
          const gradeKey = (e.itemName || b.defaultGrade || 'Steel Wire Scrap').trim();
          const prev = gradeTotals.get(gradeKey) || { kg: 0, revenue: 0, count: 0 };
          prev.kg += w;
          prev.revenue += d;
          prev.count += 1;
          gradeTotals.set(gradeKey, prev);
        }
      }
    }

    const gradeBreakdown = Array.from(gradeTotals.entries())
      .map(([grade, info]) => ({
        grade,
        kg: info.kg,
        revenue: info.revenue,
        count: info.count,
        avgRate: info.kg > 0 ? info.revenue / info.kg : 0,
        sharePct: totalWeightKg > 0 ? Math.round((info.kg / totalWeightKg) * 100) : 0
      }))
      .sort((a, b) => b.kg - a.kg || b.revenue - a.revenue);

    const netReceivable = totalBilled - totalCollected;
    const avgRealizedRate = totalWeightKg > 0 ? totalBilled / totalWeightKg : 0;

    return {
      totalWeightKg,
      totalBilled,
      totalCollected,
      netReceivable,
      buyersWithDue,
      avgRealizedRate,
      gradeBreakdown
    };
  }, [buyers, buyerStatsMap]);

  const estimatedSteelFabricatedKg = useMemo(() => {
    let steelKg = 0;
    transactions.forEach(tx => {
      const counts = (tx.itemCounts || '').split(',').map(s => parseFloat(s.trim()) || 0);
      const sizes = (tx.sizes || '').split(',').map(s => s.trim().toLowerCase());
      counts.forEach((qty, idx) => {
        const s = sizes[idx] || '';
        let unitWt = 0.85;
        if (s.includes('12')) unitWt = 0.55;
        else if (s.includes('18')) unitWt = 0.75;
        else if (s.includes('24')) unitWt = 1.0;
        else if (s.includes('36')) unitWt = 1.5;
        else if (s.includes('48')) unitWt = 2.0;
        else if (s.includes('60')) unitWt = 2.5;
        steelKg += qty * unitWt;
      });
    });
    const rawKg = rawStock.reduce((s, r) => s + Math.max(0, Number(r.weight) || 0), 0);
    return Math.max(steelKg, rawKg, 1200);
  }, [transactions, rawStock]);

  const scrapRecoveryRate =
    scrapAnalytics.totalWeightKg + estimatedSteelFabricatedKg > 0
      ? (scrapAnalytics.totalWeightKg / (estimatedSteelFabricatedKg + scrapAnalytics.totalWeightKg)) * 100
      : 0;

  const scrapDisposalImpact = useMemo(() => {
    const summary = computeAllReturnsNetLossGain(productReturns, buyers);
    const scrappedItems = summary.items.filter(
      i => i.status === 'resolved' && i.resolution === 'scrapped'
    );
    const scrappedPcs = scrappedItems.reduce((s, i) => s + i.qty, 0);
    const totalProcessingCost = summary.totals.scrappedOnlyProcessingCost;
    const totalRecovered = summary.totals.scrappedOnlyRecoveredScrapValue;
    const netImpact = summary.totals.scrappedOnlyNetDifference;
    const unrecoveredGap = Math.max(0, totalProcessingCost - totalRecovered);
    const recoveryRatioPct =
      totalProcessingCost > 0
        ? Math.round((totalRecovered / totalProcessingCost) * 100)
        : totalRecovered > 0
        ? 100
        : 0;

    return {
      scrappedItems,
      scrappedPcs,
      totalProcessingCost,
      totalRecovered,
      netImpact,
      unrecoveredGap,
      recoveryRatioPct
    };
  }, [productReturns, buyers]);

  // Filtered & Sorted Buyers
  const filteredBuyers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = buyers.filter(b => {
      const st = buyerStatsMap.get(b.name);
      const bal = st?.netBalance || 0;
      if (balanceFilter === 'due' && bal <= 0) return false;
      if (balanceFilter === 'settled_or_advance' && bal > 0) return false;
      if (q) {
        const hay = `${b.name} ${b.phone || ''} ${b.defaultGrade || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const sa = buyerStatsMap.get(a.name);
      const sb = buyerStatsMap.get(b.name);
      if (sortMode === 'due_desc') {
        return (sb?.netBalance || 0) - (sa?.netBalance || 0) || a.name.localeCompare(b.name);
      }
      if (sortMode === 'weight_desc') {
        return (sb?.totalWeightKg || 0) - (sa?.totalWeightKg || 0) || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });
  }, [buyers, buyerStatsMap, searchQuery, balanceFilter, sortMode]);

  const hasActiveFilters =
    searchQuery.trim() !== '' || balanceFilter !== 'all' || sortMode !== 'due_desc';

  const resetFilters = () => {
    setSearchQuery('');
    setBalanceFilter('all');
    setSortMode('due_desc');
  };

  // Buyer Add / Edit Helpers
  const openAddBuyerModal = () => {
    setBuyerModalMode('add');
    setEditingBuyerOldName(undefined);
    setBuyerNameInput('');
    setBuyerPhoneInput('');
    setBuyerGradeInput(SCRAP_GRADE_PRESETS[0]);
    setBuyerRateInput('');
    setBuyerFormError('');
  };

  const openEditBuyerModal = (b: ScrapBuyer) => {
    setBuyerModalMode('edit');
    setEditingBuyerOldName(b.name);
    setBuyerNameInput(b.name);
    setBuyerPhoneInput(b.phone || '');
    setBuyerGradeInput(b.defaultGrade || SCRAP_GRADE_PRESETS[0]);
    setBuyerRateInput(b.defaultRate ? String(b.defaultRate) : '');
    setBuyerFormError('');
  };

  const handleSaveBuyerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = buyerNameInput.trim();
    if (!trimmed) {
      setBuyerFormError('Scrap buyer name is required.');
      return;
    }
    const duplicate = buyers.some(
      b => b.name.toLowerCase() === trimmed.toLowerCase() && b.name !== editingBuyerOldName
    );
    if (duplicate) {
      setBuyerFormError('A scrap buyer with this name already exists.');
      return;
    }
    const existing = editingBuyerOldName
      ? buyers.find(b => b.name === editingBuyerOldName)
      : undefined;

    const rateNum = parseFloat(buyerRateInput) || 0;
    onSaveBuyer(
      {
        ...(existing || { entries: [] }),
        name: trimmed,
        phone: buyerPhoneInput.trim() || undefined,
        defaultGrade: buyerGradeInput.trim() || undefined,
        defaultRate: rateNum > 0 ? rateNum : undefined,
        entries: existing?.entries || []
      },
      editingBuyerOldName
    );
    if (selectedBuyerName && editingBuyerOldName && selectedBuyerName === editingBuyerOldName) {
      setSelectedBuyerName(trimmed);
    }
    setBuyerModalMode(null);
    setEditingBuyerOldName(undefined);
    setBuyerFormError('');
  };

  // Reset & initialize entry form for a target buyer
  const prepareEntryFormForBuyer = (b: ScrapBuyer, mode: ScrapEntryMode) => {
    setEntryMode(mode);
    setDate(todayISO());
    setDesc('');
    setItemName(b.defaultGrade || SCRAP_GRADE_PRESETS[0]);
    setWeight('');
    setRate(b.defaultRate ? String(b.defaultRate) : '');
    setDebit('');
    setCredit('');
    setEntryMethod('Cash');
    setEntryPaidBy(mode === 'payment' ? b.name : '');
    setEntryPaidTo('');
    setEntryBankName('');
    setEntryAccountNumber('');
    setEntryChequeNo('');
    setLinkedReturnId('');
  };

  const openBuyerLedger = (b: ScrapBuyer) => {
    setSelectedBuyerName(b.name);
    setLedgerSearch('');
    setLedgerTypeFilter('all');
    setLedgerDateWindow('all');
    prepareEntryFormForBuyer(b, 'sale');
  };

  const openQuickModal = (b: ScrapBuyer, mode: ScrapEntryMode = 'sale') => {
    setQuickModalBuyer(b);
    prepareEntryFormForBuyer(b, mode);
    if (mode === 'payment') {
      const bal = buyerStatsMap.get(b.name)?.netBalance || 0;
      if (bal > 0) setCredit(String(Math.round(bal)));
    }
  };

  const openQuickModalForReturn = (returnId: string) => {
    if (buyers.length === 0) {
      openAddBuyerModal();
      return;
    }
    const targetBuyer = buyers[0];
    setQuickModalBuyer(targetBuyer);
    prepareEntryFormForBuyer(targetBuyer, 'sale');
    setLinkedReturnId(returnId);
    setItemName('Defective / Rejected Rods');
  };

  // Live Weight × Rate calculation (always updates debit cleanly in Sale mode)
  const handleWeightChange = (val: string) => {
    setWeight(val);
    const w = parseFloat(val) || 0;
    const r = parseFloat(rate) || 0;
    if (w > 0 && r > 0) {
      setDebit(String(Math.round(w * r)));
    } else if (!val || w <= 0) {
      setDebit('');
    }
  };

  const handleRateChange = (val: string) => {
    setRate(val);
    const w = parseFloat(weight) || 0;
    const r = parseFloat(val) || 0;
    if (w > 0 && r > 0) {
      setDebit(String(Math.round(w * r)));
    }
  };

  const submitScrapEntryForBuyer = (targetBuyer: ScrapBuyer, e: React.FormEvent, closeQuickAfter = false) => {
    e.preventDefault();
    const wVal = parseFloat(weight) || 0;
    const rVal = parseFloat(rate) || 0;
    const dVal = entryMode === 'sale' ? parseFloat(debit) || Math.round(wVal * rVal) : 0;
    const cVal = entryMode === 'payment' ? parseFloat(credit) || 0 : 0;

    if (dVal <= 0 && cVal <= 0) return;

    const linkedRet = linkedReturnId ? productReturns.find(r => r.id === linkedReturnId) : undefined;
    const linkedProdName = linkedRet ? (linkedRet.productName || linkedRet.product || '').trim() : '';

    const autoDesc =
      entryMode === 'sale'
        ? `${linkedProdName ? `Scrapped Return: ${linkedProdName}` : itemName || 'Scrap Sale'}${
            wVal > 0 ? ` (${wVal} kg${rVal > 0 ? ` @ ${fmt(rVal)}/kg` : ''})` : ''
          }`
        : `Payment Received (${entryMethod})`;

    onAddScrapEntry(targetBuyer.name, {
      date,
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      desc: desc.trim() || autoDesc,
      itemName: entryMode === 'sale' ? (linkedProdName || itemName) : undefined,
      weight: entryMode === 'sale' && wVal > 0 ? wVal : undefined,
      rate: entryMode === 'sale' && rVal > 0 ? rVal : undefined,
      debit: dVal,
      credit: cVal,
      returnId: entryMode === 'sale' && linkedReturnId ? linkedReturnId : undefined,
      method: cVal > 0 ? entryMethod : undefined,
      paidBy: entryPaidBy.trim() || (cVal > 0 ? targetBuyer.name : undefined),
      paidTo: entryPaidTo.trim() || undefined,
      bankName: entryBankName.trim() || undefined,
      accountNumber: entryAccountNumber.trim() || undefined,
      chequeNo: entryChequeNo.trim() || undefined
    });

    setDesc('');
    setWeight('');
    setDebit('');
    setCredit('');
    setEntryPaidBy('');
    setEntryPaidTo('');
    setEntryBankName('');
    setEntryAccountNumber('');
    setEntryChequeNo('');
    setLinkedReturnId('');
    if (closeQuickAfter) setQuickModalBuyer(null);
  };

  // Current Buyer Ledger Details & Filtered Entries
  const currentBuyerDetails = useMemo(
    () => (currentBuyer ? computeScrapBuyerLedgerDetails(currentBuyer.entries) : null),
    [currentBuyer]
  );

  const currentBalance = currentBuyerDetails ? currentBuyerDetails.netBalance : 0;

  const filteredBuyerEntries = useMemo(() => {
    if (!currentBuyerDetails) return [];
    const q = ledgerSearch.trim().toLowerCase();
    const todayMs = new Date(`${today}T00:00:00`).getTime();

    return currentBuyerDetails.entriesWithBalance.filter(e => {
      if (ledgerTypeFilter === 'sales' && !(e.debit > 0)) return false;
      if (ledgerTypeFilter === 'payments' && !(e.credit > 0)) return false;

      if (ledgerDateWindow !== 'all') {
        if (!e.date) return false;
        if (ledgerDateWindow === 'today' && e.date !== today) return false;
        if (ledgerDateWindow === '7d' || ledgerDateWindow === '30d') {
          const ms = Date.parse(`${e.date}T00:00:00`);
          const maxMs = (ledgerDateWindow === '7d' ? 7 : 30) * 24 * 60 * 60 * 1000;
          if (isNaN(ms) || todayMs - ms > maxMs || ms > todayMs + 86400000) return false;
        }
      }

      if (q) {
        const hay = [
          e.date,
          e.desc,
          e.itemName,
          e.method,
          e.paidBy,
          e.paidTo,
          e.bankName,
          e.chequeNo
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [currentBuyerDetails, ledgerSearch, ledgerTypeFilter, ledgerDateWindow, today]);

  // Consolidated All-Buyers Exports
  const handleExportAllBuyersCSV = () => {
    const headers = [
      'Buyer Name',
      'Phone',
      'Preferred Scrap Grade',
      'Total Weight Sold (kg)',
      'Avg Rate (Rs/kg)',
      'Total Billed (Rs)',
      'Total Collected (Rs)',
      'Net Receivable (Rs)',
      'Status'
    ];
    const rows = filteredBuyers.map(b => {
      const s = buyerStatsMap.get(b.name);
      const bal = s?.netBalance || 0;
      return [
        b.name,
        b.phone || '—',
        b.defaultGrade || 'Mixed Scrap',
        s?.totalWeightKg || 0,
        s?.avgRatePerKg ? Math.round(s.avgRatePerKg) : 0,
        s?.totalBilled || 0,
        s?.totalCollected || 0,
        Math.abs(bal),
        bal > 0 ? 'Buyer Owes' : bal < 0 ? 'Advance Credit' : 'Settled'
      ];
    });
    downloadCSV('Scrap_Buyers_Summary', headers, rows);
  };

  const handleExportAllBuyersPDF = () => {
    const headers = ['Buyer', 'Grade', 'Weight (kg)', 'Avg/kg', 'Billed', 'Collected', 'Balance Due'];
    const rows = filteredBuyers.map(b => {
      const s = buyerStatsMap.get(b.name);
      const bal = s?.netBalance || 0;
      return [
        b.name,
        b.defaultGrade || 'Mixed',
        `${(s?.totalWeightKg || 0).toLocaleString()} kg`,
        s?.avgRatePerKg ? fmt(s.avgRatePerKg) : '—',
        fmt(s?.totalBilled || 0),
        fmt(s?.totalCollected || 0),
        `${fmt(Math.abs(bal))} ${bal > 0 ? '(Due)' : bal < 0 ? '(Adv)' : ''}`
      ];
    });
    exportTablePDF(
      'Scrap Buyers & Metal Recovery Summary',
      headers,
      rows,
      'Scrap_Buyers_Summary',
      'landscape',
      companyName,
      `${filteredBuyers.length} Scrap Buyers · Total Sold: ${scrapAnalytics.totalWeightKg.toLocaleString()} kg`,
      `Total Billed: ${fmt(scrapAnalytics.totalBilled)} · Outstanding Receivable: ${fmt(Math.abs(scrapAnalytics.netReceivable))}`
    );
  };

  // Single Buyer Exports
  const handleExportCSV = (customCols?: LedgerColumnConfig) => {
    if (!currentBuyer || !currentBuyerDetails) return;
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(currentBuyerDetails.entriesWithBalance, effectiveCols);
    downloadCSV(`${currentBuyer.name}_Scrap_Ledger`, headers, rows);
  };

  const handleExportPDF = (customCols?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    if (!currentBuyer || !currentBuyerDetails) return;
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(currentBuyerDetails.entriesWithBalance, effectiveCols);
    exportTablePDF(
      `${currentBuyer.name} — Scrap Ledger`,
      headers,
      rows,
      `${currentBuyer.name}_Scrap_Ledger`,
      exportDocConfig?.orientation || 'landscape',
      companyName,
      exportDocConfig?.subtitle || 'Industrial Scrap & Metal Offcut Sales',
      exportDocConfig?.customNote || `Net Balance: ${fmt(currentBalance)}`,
      exportDocConfig
    );
  };

  const handleExportJPG = (customCols?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    if (!currentBuyer || !currentBuyerDetails) return;
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(currentBuyerDetails.entriesWithBalance, effectiveCols);
    exportTableJPG(
      `${currentBuyer.name} — Scrap Ledger`,
      headers,
      rows,
      `${currentBuyer.name}_Scrap_Ledger`,
      companyName,
      exportDocConfig?.subtitle || 'Industrial Scrap & Metal Offcut Sales',
      exportDocConfig?.customNote || `Net Balance: ${fmt(currentBalance)}`,
      exportDocConfig
    );
  };

  return (
    <div className="space-y-5 max-w-full overflow-x-hidden break-words">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3">
        <div>
          <h2 className="font-serif font-black text-xl text-[var(--text)]">{t('scrapledger_title')}</h2>
          <p className="text-xs text-[var(--text-dim)]">{t('scrapledger_sub')}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap font-mono">
          <button
            type="button"
            onClick={handleExportAllBuyersCSV}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            Summary CSV
          </button>
          <button
            type="button"
            onClick={handleExportAllBuyersPDF}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            Summary PDF
          </button>
          <button
            type="button"
            onClick={openAddBuyerModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase shadow hover:bg-amber-400 transition active:scale-95 font-sans cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={14} />
            <span>Add Scrap Buyer</span>
          </button>
        </div>
      </div>

      {/* Workshop Metal Loss, Yield & Scrap Grade Breakdown Card */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 shadow-sm space-y-3 font-mono">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-700 dark:text-amber-400 shrink-0">
              <Scale size={16} />
            </div>
            <div>
              <h3 className="font-serif font-black text-sm text-[var(--text)] font-sans">
                Workshop Metal Loss &amp; Scrap Recovery Yield
              </h3>
              <p className="text-[11px] text-[var(--text-dim)]">
                Lathe Turning Boring + Pipe Cutting Off-Cut Efficiency &amp; Recovery Tracking
              </p>
            </div>
          </div>

          <div
            className={`text-xs font-bold ${
              scrapRecoveryRate <= 4.5
                ? 'text-emerald-700 dark:text-emerald-400'
                : scrapRecoveryRate <= 7.0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {scrapRecoveryRate <= 4.5
              ? 'High Cutting Efficiency (Under 4.5% Loss)'
              : scrapRecoveryRate <= 7.0
              ? 'Standard Cluster Yield (Normal Off-cuts)'
              : 'High Waste Alert (>7% Loss)'}
          </div>
        </div>

        {/* 5 KPI Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-2 border-t border-[var(--steel-line)]/60">
          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">Total Scrap Sold</span>
            <div className="text-base font-bold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
              {scrapAnalytics.totalWeightKg.toLocaleString()} kg
            </div>
            <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
              Avg {scrapAnalytics.avgRealizedRate > 0 ? `${fmt(scrapAnalytics.avgRealizedRate)}/kg` : '—'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">Scrap Billed</span>
            <div className="text-base font-bold text-[var(--text)] mt-0.5 tabular-nums">
              {fmt(scrapAnalytics.totalBilled)}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
              Collected: {fmt(scrapAnalytics.totalCollected)}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setBalanceFilter(balanceFilter === 'due' ? 'all' : 'due')}
            className={`text-left p-3 rounded-lg border transition cursor-pointer ${
              balanceFilter === 'due'
                ? 'bg-red-500/10 border-red-500/60'
                : 'bg-[var(--panel-raised)] border-[var(--steel-line)] hover:border-red-500/40'
            }`}
          >
            <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold flex items-center justify-between">
              <span>Receivable Due</span>
              <Wallet size={11} className="text-red-700 dark:text-red-400" />
            </span>
            <div
              className={`text-base font-bold mt-0.5 tabular-nums ${
                scrapAnalytics.netReceivable > 0
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {fmt(Math.abs(scrapAnalytics.netReceivable))}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
              {scrapAnalytics.netReceivable > 0
                ? `${scrapAnalytics.buyersWithDue} buyers owe`
                : 'All buyers settled'}
            </div>
          </button>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">Est. Steel Processed</span>
            <div className="text-base font-bold text-sky-700 dark:text-sky-400 mt-0.5 tabular-nums">
              ~{Math.round(estimatedSteelFabricatedKg).toLocaleString()} kg
            </div>
            <div className="text-[10px] text-[var(--text-dim)]">Production &amp; raw stock</div>
          </div>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] col-span-2 sm:col-span-1">
            <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">Metal Loss Ratio</span>
            <div className="text-base font-bold text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">
              {scrapRecoveryRate.toFixed(1)}%
            </div>
            <div className="text-[10px] text-[var(--text-dim)]">Target benchmark: 3.5–5.5%</div>
          </div>
        </div>

        {/* Scrap Grade Breakdown */}
        {scrapAnalytics.gradeBreakdown.length > 0 && (
          <div className="pt-2 border-t border-[var(--steel-line)]/50 space-y-1.5">
            <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">
              Scrap Volume &amp; Recovery by Material Grade
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {scrapAnalytics.gradeBreakdown.slice(0, 6).map(g => (
                <div
                  key={g.grade}
                  className="px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-sans font-semibold text-[var(--text)] truncate" title={g.grade}>
                      {g.grade}
                    </span>
                    <span className="font-bold text-amber-700 dark:text-amber-400 tabular-nums shrink-0">
                      {g.kg.toLocaleString()} kg
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded bg-[var(--panel)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--yellow)] rounded"
                      style={{ width: `${Math.max(4, g.sharePct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)] tabular-nums">
                    <span>{fmt(g.revenue)}</span>
                    <span>{g.avgRate > 0 ? `Avg ${fmt(g.avgRate)}/kg` : `${g.count} tx`}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="text-[11px] text-[var(--text-dim)] bg-[var(--panel-raised)] border border-[var(--steel-line)] p-2.5 rounded-lg flex items-start gap-2 font-sans">
          <Info size={13} className="text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>
            Ceiling fan down rod turning boring (shavings) and 240-inch standard pipe cut-offs typically yield between 3.5% and 5.5% metal scrap recovery. Tracking recovery by grade helps optimize lathe cutting feeds and buyer rates.
          </span>
        </div>
      </div>

      {/* Scrap Disposal Impact (Scrapped Returns Processing Cost Recovery) */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 shadow-sm space-y-3 font-mono">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-red-500/15 border border-red-500/35 flex items-center justify-center text-red-700 dark:text-red-400 shrink-0">
              <Flame size={16} />
            </div>
            <div>
              <h3 className="font-serif font-black text-sm text-[var(--text)] font-sans">
                Scrap Disposal Impact
              </h3>
              <p className="text-[11px] text-[var(--text-dim)]">
                Tracks how much of returned &lsquo;scrapped&rsquo; items&rsquo; processing cost was recovered via scrap sales
              </p>
            </div>
          </div>

          <div
            className={`text-xs font-bold tabular-nums ${
              scrapDisposalImpact.recoveryRatioPct >= 75
                ? 'text-emerald-700 dark:text-emerald-400'
                : scrapDisposalImpact.recoveryRatioPct >= 35
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {scrapDisposalImpact.scrappedItems.length > 0
              ? `${scrapDisposalImpact.recoveryRatioPct}% Processing Cost Recovered`
              : 'No Scrapped Returns Recorded'}
          </div>
        </div>

        {/* 4 Impact Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-[var(--steel-line)]/60">
          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">
              Scrapped Proc. Cost
            </span>
            <div className="text-base font-bold text-amber-700 dark:text-[var(--yellow)] mt-0.5 tabular-nums">
              {fmt(scrapDisposalImpact.totalProcessingCost)}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
              {scrapDisposalImpact.scrappedItems.length}{' '}
              {scrapDisposalImpact.scrappedItems.length === 1 ? 'batch' : 'batches'} ·{' '}
              {scrapDisposalImpact.scrappedPcs.toLocaleString()} pcs
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">
              Scrap Value Recovered
            </span>
            <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
              {fmt(scrapDisposalImpact.totalRecovered)}
            </div>
            <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
              Offset from Scrap Ledger sales
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
            <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
              <span>Recovery Ratio</span>
              <span className="tabular-nums text-[var(--text)]">{scrapDisposalImpact.recoveryRatioPct}%</span>
            </div>
            <div className="w-full h-2 rounded bg-[var(--panel)] border border-[var(--steel-line)]/70 overflow-hidden mt-1">
              <div
                className={`h-full rounded transition-all ${
                  scrapDisposalImpact.recoveryRatioPct >= 75
                    ? 'bg-emerald-500'
                    : scrapDisposalImpact.recoveryRatioPct >= 35
                    ? 'bg-[var(--yellow)]'
                    : 'bg-red-500'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, scrapDisposalImpact.recoveryRatioPct))}%` }}
              />
            </div>
            <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
              Unrecovered gap: {fmt(scrapDisposalImpact.unrecoveredGap)}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <span className="text-[10px] uppercase text-[var(--text-dim)] font-bold block">
              Net Disposal Impact
            </span>
            <div
              className={`text-base font-bold mt-0.5 tabular-nums ${
                scrapDisposalImpact.netImpact > 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : scrapDisposalImpact.netImpact < 0
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-[var(--text)]'
              }`}
            >
              {scrapDisposalImpact.netImpact > 0
                ? `+${fmt(scrapDisposalImpact.netImpact)}`
                : scrapDisposalImpact.netImpact < 0
                ? `-${fmt(Math.abs(scrapDisposalImpact.netImpact))}`
                : fmt(0)}
            </div>
            <div className="text-[10px] text-[var(--text-dim)]">
              {scrapDisposalImpact.netImpact >= 0 ? 'Net surplus recovered' : 'Net cost write-off'}
            </div>
          </div>
        </div>

        {/* Scrapped Item Breakdown Table */}
        {scrapDisposalImpact.scrappedItems.length === 0 ? (
          <div className="text-xs text-[var(--text-dim)] py-4 text-center border border-dashed border-[var(--steel-line)] rounded-lg bg-[var(--panel-raised)]/40 font-sans">
            No returned items resolved as &ldquo;Scrapped&rdquo; yet. Once defective returns are written off as scrapped, their processing cost recovery appears here.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[var(--steel-line)] rounded-lg ledger-card-shell">
            <table className="w-full text-left text-xs border-collapse sm:min-w-[680px] ledger-responsive-table">
              <thead className="bg-[var(--panel-raised)] text-[10px] uppercase text-[var(--text-dim)] border-b border-[var(--steel-line)]">
                <tr>
                  <th className="py-2 px-3">Scrapped Returned Item</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Proc. Cost</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Scrap Recovered</th>
                  <th className="py-2 px-3 whitespace-nowrap">Cost Recovery Ratio</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Net Impact</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]">
                {scrapDisposalImpact.scrappedItems.map(item => (
                  <tr key={item.returnId} className="hover:bg-[var(--panel-raised)]/50">
                    <td className="py-2 px-3 font-sans" data-card-role="primary" data-label="Item">
                      <div className="font-semibold text-[var(--text)]">{item.productName}</div>
                      <div className="text-[10px] text-[var(--text-dim)] font-mono tabular-nums mt-0.5">
                        {item.qty} pcs · {item.factory} · {item.date}
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-right text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap" data-label="Proc. Cost" data-card-role="metric">
                      <span>{fmt(item.estimatedProcessingCost)}</span>
                    </td>
                    <td className="py-2 px-2.5 text-right text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums whitespace-nowrap" data-label="Scrap Recovered" data-card-role="metric">
                      <span>{fmt(item.recoveredScrapValue)}</span>
                    </td>
                    <td className="py-2 px-3" data-label="Recovery Ratio" data-card-role="metric">
                      <div className="flex items-center gap-2 min-w-[130px] flex-1 sm:flex-initial max-w-[190px] sm:max-w-none">
                        <div className="flex-1 h-1.5 rounded bg-[var(--panel-raised)] overflow-hidden">
                          <div
                            className={`h-full rounded ${
                              item.recoveryPct >= 75
                                ? 'bg-emerald-500'
                                : item.recoveryPct >= 35
                                ? 'bg-[var(--yellow)]'
                                : 'bg-red-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, item.recoveryPct))}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-bold text-[var(--text)] tabular-nums w-9 text-right shrink-0">
                          {item.recoveryPct}%
                        </span>
                      </div>
                    </td>
                    <td
                      className={`py-2 px-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                        item.outcome === 'gain'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : item.outcome === 'loss'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-[var(--text-dim)]'
                      }`}
                      data-label="Net Impact"
                      data-card-role="metric"
                    >
                      <span>
                        {item.netDifference > 0
                          ? `+${fmt(item.netDifference)}`
                          : item.netDifference < 0
                          ? `-${fmt(Math.abs(item.netDifference))}`
                          : fmt(0)}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap" data-label="Disposal Link" data-card-role="actions">
                      {item.matchedEntries.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => openQuickModalForReturn(item.returnId)}
                          className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-800 dark:text-[var(--yellow)] text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap"
                        >
                          + Record Scrap
                        </button>
                      ) : (
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          {item.matchedEntries.length} {item.matchedEntries.length === 1 ? 'sale' : 'sales'} linked
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Search, Balance Filter & Sort Toolbar */}
      <div className="p-3 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] flex flex-wrap items-center gap-2 font-mono">
        <div className="relative flex-1 min-w-0 w-full sm:min-w-[200px]">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search scrap buyer name, phone, or grade..."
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

        <select
          value={balanceFilter}
          onChange={e => setBalanceFilter(e.target.value as BuyerBalanceFilter)}
          aria-label="Filter buyers by balance"
          className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
        >
          <option value="all">All Buyers ({buyers.length})</option>
          <option value="due">Receivable Due ({scrapAnalytics.buyersWithDue})</option>
          <option value="settled_or_advance">Settled / Advance</option>
        </select>

        <select
          value={sortMode}
          onChange={e => setSortMode(e.target.value as BuyerSortMode)}
          aria-label="Sort scrap buyers"
          className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
        >
          <option value="due_desc">Highest Due First</option>
          <option value="weight_desc">Most Weight Sold</option>
          <option value="name_asc">Name (A–Z)</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] text-[11px] font-semibold text-amber-700 dark:text-[var(--yellow)] hover:bg-[var(--panel-raised)] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw size={11} />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Buyers Grid */}
      {filteredBuyers.length === 0 ? (
        <div className="text-center py-12 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl text-xs text-[var(--text-dim)] space-y-2.5 font-mono">
          <div>
            {buyers.length === 0
              ? 'No scrap buyers recorded yet. Add your first scrap buyer to track offcuts and receipts.'
              : 'No scrap buyers match the active search or filters.'}
          </div>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="px-3.5 py-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer text-xs"
            >
              Clear Filters
            </button>
          ) : (
            <button
              type="button"
              onClick={openAddBuyerModal}
              className="px-4 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase cursor-pointer"
            >
              + Add Scrap Buyer
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredBuyers.map(b => {
            const st = buyerStatsMap.get(b.name);
            const bal = st?.netBalance || 0;
            const totalWeightKg = st?.totalWeightKg || 0;
            const avgRate = st?.avgRatePerKg || 0;

            return (
              <div
                key={b.name}
                className="bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)]/70 rounded-xl p-4 flex flex-col justify-between gap-3 shadow-sm transition group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center text-amber-700 dark:text-[var(--yellow)] shrink-0">
                      <Recycle size={16} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold text-sm text-[var(--text)] truncate" title={b.name}>
                        {b.name}
                      </h4>
                      <div className="text-[11px] text-[var(--text-dim)] font-mono truncate">
                        {b.defaultGrade || 'Mixed Metal Scrap'}
                        {b.phone ? ` · ${b.phone}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditBuyerModal(b)}
                      className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
                      title="Edit Buyer"
                      aria-label={`Edit ${b.name}`}
                    >
                      <Edit2 size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteBuyer(b.name)}
                      className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-red-600 dark:hover:text-red-400 transition cursor-pointer"
                      title="Delete Buyer"
                      aria-label={`Delete ${b.name}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {/* Clean Unboxed Buyer Summary */}
                <div className="text-[11px] font-mono text-[var(--text-dim)] space-y-1 tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                      {totalWeightKg.toLocaleString()} kg sold
                    </span>
                    {avgRate > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Avg {fmt(avgRate)}/kg</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{b.entries.length} entries</span>
                  </div>
                  {st?.lastDate && <div>Last activity: {st.lastDate}</div>}
                </div>

                <div className="pt-2.5 border-t border-[var(--steel-line)] flex items-center justify-between gap-2 font-mono">
                  <div className="text-xs tabular-nums min-w-0">
                    <span
                      className={`font-bold ${
                        bal > 0
                          ? 'text-red-700 dark:text-red-400'
                          : bal < 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-[var(--text-dim)]'
                      }`}
                    >
                      {fmt(Math.abs(bal))}
                    </span>{' '}
                    <span className="text-[10px] text-[var(--text-dim)]">
                      ({bal > 0 ? t('owed') : bal < 0 ? t('advance') : 'Settled'})
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openQuickModal(b, 'sale')}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-800 dark:text-[var(--yellow)] text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      + Sale
                    </button>
                    <button
                      type="button"
                      onClick={() => openBuyerLedger(b)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] hover:bg-[var(--yellow)] hover:text-black border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Ledger
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Scrap Buyer Modal */}
      {buyerModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-sm max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                {buyerModalMode === 'edit' ? `Edit Scrap Buyer · ${editingBuyerOldName}` : 'Add Scrap Buyer'}
              </h3>
              <button
                type="button"
                onClick={() => setBuyerModalMode(null)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveBuyerSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">
                  Buyer Name <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={buyerNameInput}
                  onChange={e => {
                    setBuyerNameInput(e.target.value);
                    if (buyerFormError) setBuyerFormError('');
                  }}
                  placeholder="e.g. Bismillah Scrap Merchant"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
                {buyerFormError && (
                  <div className="text-[11px] text-red-700 dark:text-red-400 mt-1 font-sans">
                    {buyerFormError}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">Phone (Optional)</label>
                <input
                  type="text"
                  value={buyerPhoneInput}
                  onChange={e => setBuyerPhoneInput(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">Default Grade</label>
                  <select
                    value={buyerGradeInput}
                    onChange={e => setBuyerGradeInput(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-2 text-xs text-[var(--text)]"
                  >
                    {SCRAP_GRADE_PRESETS.map(g => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">Default Rs/kg</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={buyerRateInput}
                    onChange={e => setBuyerRateInput(e.target.value)}
                    placeholder="e.g. 165"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] tabular-nums focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBuyerModalMode(null)}
                  className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer whitespace-nowrap"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                >
                  {buyerModalMode === 'edit' ? 'Save Changes' : t('add')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Log Scrap Sale / Payment Modal (Direct from Card) */}
      {quickModalBuyer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-md bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl space-y-3 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  Quick Scrap Entry · {quickModalBuyer.name}
                </h3>
                <p className="text-[11px] text-[var(--text-dim)] tabular-nums">
                  Current Due:{' '}
                  <strong className="text-red-700 dark:text-red-400">
                    {fmt(Math.max(0, buyerStatsMap.get(quickModalBuyer.name)?.netBalance || 0))}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickModalBuyer(null)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs">
              <button
                type="button"
                onClick={() => prepareEntryFormForBuyer(quickModalBuyer, 'sale')}
                className={`py-1.5 rounded-md font-bold cursor-pointer transition ${
                  entryMode === 'sale'
                    ? 'bg-[var(--yellow)] text-black'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Scrap Sale (Debit)
              </button>
              <button
                type="button"
                onClick={() => {
                  prepareEntryFormForBuyer(quickModalBuyer, 'payment');
                  const bal = buyerStatsMap.get(quickModalBuyer.name)?.netBalance || 0;
                  if (bal > 0) setCredit(String(Math.round(bal)));
                }}
                className={`py-1.5 rounded-md font-bold cursor-pointer transition ${
                  entryMode === 'payment'
                    ? 'bg-emerald-600 text-white'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Payment Received
              </button>
            </div>

            <form onSubmit={e => submitScrapEntryForBuyer(quickModalBuyer, e, true)} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Date</label>
                  <input
                    type="date"
                    value={date}
                    onChange={e => setDate(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)]"
                  />
                </div>
                {entryMode === 'sale' ? (
                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Scrap Grade</label>
                    <select
                      value={itemName}
                      onChange={e => setItemName(e.target.value)}
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-2 text-xs text-[var(--text)]"
                    >
                      {SCRAP_GRADE_PRESETS.map(g => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Method</label>
                    <select
                      value={entryMethod}
                      onChange={e => setEntryMethod(e.target.value)}
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-2 text-xs text-[var(--text)]"
                    >
                      <option value="Cash">Cash</option>
                      <option value="Online Transfer">Online Transfer</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cheque">Cheque</option>
                      <option value="JazzCash / EasyPaisa">JazzCash / EasyPaisa</option>
                    </select>
                  </div>
                )}
              </div>

              {entryMode === 'sale' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Weight (kg) *</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={weight}
                        onChange={e => handleWeightChange(e.target.value)}
                        placeholder="e.g. 120"
                        className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs font-bold text-[var(--text)] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Rate (Rs/kg) *</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={rate}
                        onChange={e => handleRateChange(e.target.value)}
                        placeholder="e.g. 165"
                        className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs font-bold text-[var(--text)] tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                      Billed Total — Buyer Owes (Rs) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      value={debit}
                      onChange={e => setDebit(e.target.value)}
                      placeholder="Auto-calculated or manual Rs"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm font-bold text-red-700 dark:text-red-400 tabular-nums"
                    />
                  </div>
                  {productReturns.length > 0 && (
                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                        Link Returned Item (Optional — for Net Loss/Gain)
                      </label>
                      <select
                        value={linkedReturnId}
                        onChange={e => {
                          const rid = e.target.value;
                          setLinkedReturnId(rid);
                          if (rid) {
                            setItemName('Defective / Rejected Rods');
                          }
                        }}
                        className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)]"
                      >
                        <option value="">General Workshop Scrap (Unlinked)</option>
                        {productReturns.map(r => (
                          <option key={r.id} value={r.id}>
                            {(r.productName || r.product || 'Product').trim()} ({r.qty ?? r.quantity ?? 1} pcs ·{' '}
                            {r.resolution === 'scrapped' ? 'Scrapped' : r.status} · {r.date})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase">
                      Amount Received (Rs) *
                    </label>
                    {(buyerStatsMap.get(quickModalBuyer.name)?.netBalance || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setCredit(String(Math.round(buyerStatsMap.get(quickModalBuyer.name)?.netBalance || 0)))
                        }
                        className="text-[10px] font-bold text-amber-700 dark:text-[var(--yellow)] hover:underline cursor-pointer"
                      >
                        Settle Full Due ({fmt(buyerStatsMap.get(quickModalBuyer.name)?.netBalance || 0)})
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={credit}
                    onChange={e => setCredit(e.target.value)}
                    placeholder="Amount received (Rs)"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
                  />
                </div>
              )}

              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Note / Reference (Optional)</label>
                <input
                  type="text"
                  value={desc}
                  onChange={e => setDesc(e.target.value)}
                  placeholder={entryMode === 'sale' ? 'Gate weight slip #, vehicle #' : 'Receipt # or transfer ref'}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)]"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setQuickModalBuyer(null)}
                  className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase text-xs shadow hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                >
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Buyer Ledger Detail Modal */}
      {currentBuyer && currentBuyerDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-4xl max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3 sm:p-6 shadow-2xl max-h-[92dvh] flex flex-col overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-3 flex-wrap gap-2">
              <div>
                <h3 className="font-serif font-black text-lg sm:text-xl text-[var(--text)] font-sans">
                  {currentBuyer.name}
                </h3>
                <span className="text-xs text-[var(--text-dim)]">
                  Scrap Sales Account Ledger
                  {currentBuyer.defaultGrade ? ` · ${currentBuyer.defaultGrade}` : ''}
                  {currentBuyer.phone ? ` · ${currentBuyer.phone}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSmsModalOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white text-xs font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                  title="Send scrap ledger balance via Cellular SMS or WhatsApp"
                >
                  <MessageSquare size={12} />
                  <span>SMS</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsStudioOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-[var(--yellow)] hover:bg-amber-500/25 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                  title="Open Ledger Studio to select export columns & visual layout"
                >
                  <Sliders size={12} />
                  <span>Ledger Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCSV()}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap shrink-0"
                >
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExportPDF()}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap shrink-0"
                >
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleExportJPG()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500 hover:text-black text-xs font-semibold text-amber-800 dark:text-amber-400 transition cursor-pointer whitespace-nowrap shrink-0"
                  title="Export High-Resolution JPG Image"
                >
                  <ImageIcon size={12} />
                  <span>JPG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBuyerName(null)}
                  className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="Close ledger"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* 4 Buyer Ledger Summary Cards */}
            <div className="my-3 grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Total Weight Sold</div>
                <div className="text-base font-bold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
                  {(buyerStatsMap.get(currentBuyer.name)?.totalWeightKg || 0).toLocaleString()} kg
                </div>
                <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                  Avg {buyerStatsMap.get(currentBuyer.name)?.avgRatePerKg ? `${fmt(buyerStatsMap.get(currentBuyer.name)?.avgRatePerKg)}/kg` : '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Total Scrap Billed (Dr)</div>
                <div className="text-base font-bold text-red-700 dark:text-red-400 mt-0.5 tabular-nums">
                  {fmt(currentBuyerDetails.totalDebits)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Total Received (Cr)</div>
                <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                  {fmt(currentBuyerDetails.totalCredits)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Net Balance Due</div>
                <div
                  className={`text-base font-bold mt-0.5 tabular-nums ${
                    currentBuyerDetails.netBalance > 0
                      ? 'text-red-700 dark:text-red-400'
                      : currentBuyerDetails.netBalance < 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-[var(--text-dim)]'
                  }`}
                >
                  {fmt(Math.abs(currentBuyerDetails.netBalance))}
                </div>
                <div className="text-[10px] text-[var(--text-dim)]">
                  {currentBuyerDetails.netBalance > 0
                    ? 'Buyer Owes'
                    : currentBuyerDetails.netBalance < 0
                    ? 'Advance Credit'
                    : 'Settled'}
                </div>
              </div>
            </div>

            {/* In-Ledger Search & Filters */}
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              <div className="relative w-full sm:flex-1 sm:min-w-[180px]">
                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={e => setLedgerSearch(e.target.value)}
                  placeholder="Search description, grade, payment method, ref..."
                  className="w-full pl-7 pr-7 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
                {ledgerSearch && (
                  <button
                    type="button"
                    onClick={() => setLedgerSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              <select
                value={ledgerTypeFilter}
                onChange={e => setLedgerTypeFilter(e.target.value as LedgerEntryTypeFilter)}
                className="flex-1 sm:flex-initial min-w-[125px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                <option value="all">All Entries ({currentBuyerDetails.entriesWithBalance.length})</option>
                <option value="sales">Scrap Sales Only</option>
                <option value="payments">Payments Only</option>
              </select>
              <select
                value={ledgerDateWindow}
                onChange={e => setLedgerDateWindow(e.target.value as LedgerDateWindow)}
                className="flex-1 sm:flex-initial min-w-[120px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                <option value="all">All Dates</option>
                <option value="today">Today</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
              <button
                type="button"
                onClick={() => document.getElementById('scrap-buyer-entry-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 text-amber-700 dark:text-[var(--yellow)] hover:bg-[var(--yellow)] hover:text-black text-[11px] font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowDown size={12} />
                <span>Log Entry</span>
              </button>
            </div>

            {/* Entries Table */}
            <div className="flex-1 overflow-auto max-w-full min-h-[140px] max-h-[45vh] sm:max-h-[40vh] shrink-0 border border-[var(--steel-line)] rounded-lg ledger-scroll-container ledger-card-shell">
              <table className="w-full text-left text-xs border-collapse sm:min-w-[920px] ledger-responsive-table">
                <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] uppercase text-[10px] border-b border-[var(--steel-line)] sticky top-0 z-10">
                  <tr>
                    <th className="p-2.5 whitespace-nowrap min-w-[90px]">Date</th>
                    <th className="p-2.5 min-w-[220px]">Description / Scrap Grade</th>
                    <th className="p-2.5 text-right whitespace-nowrap min-w-[95px]">Weight (kg)</th>
                    <th className="p-2.5 text-right whitespace-nowrap min-w-[110px]">Debit (Owed)</th>
                    <th className="p-2.5 text-right whitespace-nowrap min-w-[115px]">Credit (Paid)</th>
                    <th className="p-2.5 text-right whitespace-nowrap min-w-[130px]">Running Balance</th>
                    <th className="p-2.5 text-center whitespace-nowrap min-w-[75px]">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--steel-line)]">
                  {filteredBuyerEntries.length === 0 ? (
                    <tr className="ledger-empty-row">
                      <td colSpan={7} className="text-center py-8 text-[var(--text-dim)]">
                        {currentBuyer.entries.length === 0
                          ? 'No scrap sales or payment entries recorded yet.'
                          : 'No entries match the active search or filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredBuyerEntries.map(e => (
                      <tr key={e.id} className="hover:bg-[var(--panel-raised)]/50">
                        <td className="p-2.5 whitespace-nowrap tabular-nums font-semibold" data-label="Date" data-card-role="header-row">
                          <span>{e.date}</span>
                        </td>
                        <td className="p-2.5" data-label="Description / Scrap Grade" data-card-role="detail">
                          <div className="font-semibold text-[var(--text)] font-sans">{e.desc}</div>
                          {e.itemName && (
                            <div className="text-[10px] text-amber-700 dark:text-[var(--yellow)] tabular-nums">
                              {e.itemName} {e.rate ? `@ ${fmt(e.rate)}/kg` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-right text-[var(--text-dim)] whitespace-nowrap tabular-nums" data-label="Weight (kg)" data-card-role="metric">
                          <span>{e.weight ? `${e.weight} kg` : '—'}</span>
                        </td>
                        <td className="p-2.5 text-right font-semibold text-red-700 dark:text-red-400 whitespace-nowrap font-mono min-w-[110px] tabular-nums" data-label="Debit (Owed)" data-card-role="metric">
                          <span>{e.debit ? fmt(e.debit) : '—'}</span>
                        </td>
                        <td className="p-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap font-mono min-w-[115px] tabular-nums" data-label="Credit (Paid)" data-card-role="metric">
                          {e.credit ? (
                            <div>
                              <div>{fmt(e.credit)}</div>
                              {e.method && (
                                <div className="text-[10px] text-amber-700 dark:text-[var(--yellow)] font-mono">
                                  {e.method}
                                </div>
                              )}
                              {(e.paidBy || e.paidTo) && (
                                <div className="text-[9px] text-[var(--text-dim)] flex items-center justify-end gap-1 flex-wrap">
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
                                <div className="text-[9px] text-amber-700 dark:text-[var(--yellow)] font-mono">
                                  A/C: {e.accountNumber} {e.bankName && `(${e.bankName})`}
                                </div>
                              )}
                              {e.chequeNo && (
                                <div className="text-[9px] text-[var(--text-dim)] font-mono">
                                  Ref: {e.chequeNo}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span>—</span>
                          )}
                        </td>
                        <td
                          className={`p-2.5 text-right font-bold whitespace-nowrap font-mono min-w-[130px] tabular-nums ${
                            e.runningBalance > 0
                              ? 'text-red-700 dark:text-red-400'
                              : e.runningBalance < 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[var(--text-dim)]'
                          }`}
                          data-label="Running Balance"
                          data-card-role="metric"
                        >
                          <span>
                            {fmt(Math.abs(e.runningBalance))}
                            <span className="text-[9px] font-normal ml-1 text-[var(--text-dim)]">
                              {e.runningBalance > 0 ? 'Dr' : e.runningBalance < 0 ? 'Cr' : ''}
                            </span>
                          </span>
                        </td>
                        <td className="p-2.5 text-center whitespace-nowrap" data-label="Actions" data-card-role="actions">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingEntry(e)}
                              className="text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)] p-1.5 sm:p-1 rounded transition cursor-pointer"
                              title="Edit Entry Details"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteScrapEntry(currentBuyer.name, e.id)}
                              className="text-red-600 dark:text-red-400 hover:bg-red-500/10 p-1.5 sm:p-1 rounded transition cursor-pointer"
                              title="Delete Entry"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Dual-Mode Quick Add Form */}
            <form
              id="scrap-buyer-entry-form"
              onSubmit={e => submitScrapEntryForBuyer(currentBuyer, e, false)}
              className="mt-3 pt-3 border-t border-[var(--steel-line)] space-y-2.5 text-xs shrink-0"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <button
                    type="button"
                    onClick={() => setEntryMode('sale')}
                    className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer transition whitespace-nowrap ${
                      entryMode === 'sale'
                        ? 'bg-[var(--yellow)] text-black'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    + Scrap Sale (Debit)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryMode('payment')}
                    className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer transition whitespace-nowrap ${
                      entryMode === 'payment'
                        ? 'bg-emerald-600 text-white'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    + Payment Received (Credit)
                  </button>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <input
                    type="date"
                    value={date}
                    onChange={e => setDate(e.target.value)}
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded px-2 py-1 text-xs text-[var(--text)] font-mono"
                  />
                  {entryMode === 'payment' && currentBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => setCredit(String(Math.round(currentBalance)))}
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer tabular-nums"
                    >
                      Settle Full Due ({fmt(currentBalance)})
                    </button>
                  )}
                  {entryMode === 'payment' && (
                    <button
                      type="button"
                      onClick={() => setShowExtendedPaymentFields(!showExtendedPaymentFields)}
                      className="text-[10px] text-amber-700 dark:text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer font-bold"
                    >
                      {showExtendedPaymentFields ? 'Hide Payment Channels' : '+ Detailed Payment (By / To / A/C)'}
                    </button>
                  )}
                </div>
              </div>

              {/* Extended Payment Channels when toggled */}
              {entryMode === 'payment' && showExtendedPaymentFields && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <select
                    value={entryMethod}
                    onChange={e => setEntryMethod(e.target.value)}
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-xs text-[var(--text)]"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Online Transfer">Online Transfer</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="JazzCash / EasyPaisa">JazzCash / EasyPaisa</option>
                  </select>
                  <input
                    type="text"
                    value={entryPaidBy}
                    onChange={e => setEntryPaidBy(e.target.value)}
                    placeholder="Paid By (e.g. Buyer Name)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-xs text-[var(--text)]"
                  />
                  <input
                    type="text"
                    value={entryPaidTo}
                    onChange={e => setEntryPaidTo(e.target.value)}
                    placeholder="Paid To (e.g. Workshop Cashier)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-xs text-[var(--text)]"
                  />
                  <input
                    type="text"
                    value={entryBankName}
                    onChange={e => setEntryBankName(e.target.value)}
                    placeholder="Bank (e.g. Meezan, HBL)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-xs text-[var(--text)]"
                  />
                  <input
                    type="text"
                    value={entryAccountNumber}
                    onChange={e => setEntryAccountNumber(e.target.value)}
                    placeholder="Account Number / IBAN"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-xs text-[var(--text)]"
                  />
                </div>
              )}

              {entryMode === 'sale' ? (
                <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Scrap Material Grade</label>
                    <select
                      value={itemName}
                      onChange={e => setItemName(e.target.value)}
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                    >
                      {SCRAP_GRADE_PRESETS.map(g => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Weight (kg)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={weight}
                      onChange={e => handleWeightChange(e.target.value)}
                      placeholder="kg"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Rate (Rs/kg)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rate}
                      onChange={e => handleRateChange(e.target.value)}
                      placeholder="Rs/kg"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Billed Total (Rs) *</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      value={debit}
                      onChange={e => setDebit(e.target.value)}
                      placeholder="Debit (Rs)"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs font-bold text-red-700 dark:text-red-400 tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    className="py-1.5 px-3 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase text-xs shadow hover:bg-amber-400 transition cursor-pointer whitespace-nowrap"
                  >
                    Save Sale
                  </button>
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={desc}
                      onChange={e => setDesc(e.target.value)}
                      placeholder="Optional note (e.g. Gate weight slip #, vehicle number, trolley load...)"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <select
                      value={linkedReturnId}
                      onChange={e => {
                        const rid = e.target.value;
                        setLinkedReturnId(rid);
                        if (rid) {
                          setItemName('Defective / Rejected Rods');
                        }
                      }}
                      aria-label="Link returned item to scrap sale"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                    >
                      <option value="">Link Return (Optional)...</option>
                      {productReturns.map(r => (
                        <option key={r.id} value={r.id}>
                          {(r.productName || r.product || 'Product').trim()} ({r.qty ?? r.quantity ?? 1} pcs ·{' '}
                          {r.resolution === 'scrapped' ? 'Scrapped' : r.status})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={credit}
                    onChange={e => setCredit(e.target.value)}
                    placeholder="Amount Received (Rs) *"
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
                  />
                  <select
                    value={entryMethod}
                    onChange={e => setEntryMethod(e.target.value)}
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Online Transfer">Online Transfer</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="JazzCash / EasyPaisa">JazzCash / EasyPaisa</option>
                  </select>
                  <input
                    type="text"
                    value={desc}
                    onChange={e => setDesc(e.target.value)}
                    placeholder="Payment slip / reference note"
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                  />
                  <button
                    type="submit"
                    className="py-1.5 px-3 rounded-lg bg-emerald-600 text-white font-bold uppercase text-xs shadow hover:bg-emerald-500 transition cursor-pointer whitespace-nowrap flex items-center justify-center gap-1"
                  >
                    <Banknote size={13} />
                    <span>Save Receipt</span>
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Edit Scrap Entry Modal */}
      {editingEntry && currentBuyer && (
        <EditLedgerEntryModal
          isOpen={!!editingEntry}
          onClose={() => setEditingEntry(null)}
          title={`Edit Scrap Entry · ${currentBuyer.name}`}
          ledgerName={currentBuyer.name}
          entry={editingEntry}
          onSave={updated => {
            if (onUpdateScrapEntry) {
              onUpdateScrapEntry(currentBuyer.name, editingEntry.id, updated);
            }
          }}
        />
      )}

      {/* Ledger Column & Export Studio Modal */}
      {isStudioOpen && currentBuyer && currentBuyerDetails && (
        <LedgerStudioModal
          isOpen={isStudioOpen}
          onClose={() => setIsStudioOpen(false)}
          ledgerName={currentBuyer.name}
          ledgerSubtitle="Industrial Scrap & Metal Offcut Sales Ledger"
          columnConfig={colConfig}
          onUpdateColumnConfig={handleUpdateColConfig}
          companyName={companyName}
          activeBalance={currentBalance}
          sampleRows={currentBuyerDetails.entriesWithBalance}
          onExportCSV={cfg => handleExportCSV(cfg)}
          onExportPDF={(cfg, docCfg) => handleExportPDF(cfg, docCfg)}
          onExportJPG={(cfg, docCfg) => handleExportJPG(cfg, docCfg)}
        />
      )}

      {/* Confirm Delete Buyer Modal */}
      {confirmDeleteBuyer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-sm bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-500/15 border border-red-500/40 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h4 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  Delete Scrap Buyer Ledger?
                </h4>
                <p className="text-xs text-[var(--text-dim)] mt-1">
                  <strong className="text-[var(--text)]">{confirmDeleteBuyer}</strong> and its ledger history will be moved to the Recycle Bin.
                </p>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteBuyer(null)}
                className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteBuyer(confirmDeleteBuyer);
                  setConfirmDeleteBuyer(null);
                  setSelectedBuyerName(null);
                }}
                className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-xs uppercase cursor-pointer whitespace-nowrap"
              >
                Move to Bin
              </button>
            </div>
          </div>
        </div>
      )}
      {smsModalOpen && currentBuyer && currentBuyerDetails && (
        <LedgerSmsQuickModal
          isOpen={smsModalOpen}
          onClose={() => setSmsModalOpen(false)}
          title="Scrap Ledger SMS"
          recipientName={currentBuyer.name}
          initialPhone={currentBuyer.phone || ''}
          ledgerCategory="scrap"
          ledgerLabel="Scrap Sales Ledger"
          initialMessage={formatScrapBuyerSmsMessage({
            companyName,
            buyerName: currentBuyer.name,
            totalBilled: currentBuyerDetails.totalSold,
            totalCollected: currentBuyerDetails.totalReceived,
            netBalance: currentBuyerDetails.netBalance,
            totalWeightKg: buyerStatsMap.get(currentBuyer.name)?.totalWeightKg || 0,
            recentEntries: currentBuyer.entries,
            includeRecentEntries: true
          })}
        />
      )}
    </div>
  );
};
