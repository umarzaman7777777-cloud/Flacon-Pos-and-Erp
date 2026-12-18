import React, { useMemo, useRef, useState } from 'react';
import {
  Factory as FactoryIcon,
  Phone,
  MapPin,
  FileText,
  Edit2,
  Trash2,
  Plus,
  Image as ImageIcon,
  Sliders,
  Search,
  LayoutGrid,
  List,
  ArrowUpDown,
  ArrowDown,
  Banknote,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  X,
  Scale,
  Receipt,
  Package,
  MessageSquare,
  Copy,
  Check,
  Send
} from 'lucide-react';
import {
  Factory,
  CustomerLedgerAccount,
  CustomerLedgerEntry,
  CustomLedger,
  AppLanguage,
  LedgerColumnConfig,
  ExportDocumentConfig,
  RawStockItem,
  Product,
  Transaction,
  CustomerPayment
} from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, todayISO, downloadCSV, amountInWordsEnglish, amountInWordsUrdu, exportTablePDF } from '../utils/helpers';
import { exportTableJPG } from '../utils/exportManager';
import { computeCustomerLedgerDetails } from '../utils/mathEngine';
import {
  buildLedgerExportTableData,
  getStoredLedgerColumnConfig,
  saveStoredLedgerColumnConfig
} from '../utils/ledgerExportHelper';
import {
  appendSmsDispatchHistory,
  CustomerAccountSmsMode,
  formatCustomerAccountSmsMessage,
  formatLedgerEntrySmsMessage,
  resolveFactorySmsTarget,
  shareCustomTextViaSms,
  SmsDeliveryStatus
} from '../utils/smsShare';
import { EditLedgerEntryModal } from './EditLedgerEntryModal';
import { LedgerStudioModal, DEFAULT_LEDGER_COLUMNS } from './LedgerStudioModal';

interface FactoriesViewProps {
  factories: Factory[];
  customerLedgers: CustomerLedgerAccount[];
  customLedgersList: CustomLedger[];
  transactions?: Transaction[];
  customerPayments?: CustomerPayment[];
  rawStock?: RawStockItem[];
  products?: Product[];
  language: AppLanguage;
  companyName: string;
  selectedLedgerFactory: string | null;
  onSelectLedgerFactory: (name: string | null) => void;
  onSaveFactory: (factory: Factory, oldName?: string) => void;
  onDeleteFactory: (name: string) => void;
  onAddLedgerEntry: (factoryName: string, entry: Omit<CustomerLedgerEntry, 'id'>) => void;
  onDeleteLedgerEntry: (factoryName: string, entryId: string) => void;
  onUpdateLedgerEntry?: (factoryName: string, entryId: string, updatedData: Partial<CustomerLedgerEntry>) => void;
  onAddCustomLedger: (name: string) => void;
  onOpenCustomLedgerDetail: (cl: CustomLedger) => void;
  onAddRawStock?: (item: RawStockItem) => void;
  onAdjustProductStock?: (productId: number, deltaQty: number) => void;
}

type DirectoryFilter = 'all' | 'owing' | 'advance' | 'settled';
type DirectorySort = 'highest_due' | 'lowest_balance' | 'name_asc' | 'most_active';
type DirectoryLayout = 'cards' | 'table';
type LedgerEntryMode = 'payment' | 'debit' | 'adjustment' | 'contra';
type LedgerEntryFilter = 'all' | 'debits' | 'credits';

export const FactoriesView: React.FC<FactoriesViewProps> = ({
  factories = [],
  customerLedgers = [],
  customLedgersList = [],
  transactions = [],
  customerPayments = [],
  rawStock = [],
  products = [],
  language,
  companyName,
  selectedLedgerFactory,
  onSelectLedgerFactory,
  onSaveFactory,
  onDeleteFactory,
  onAddLedgerEntry,
  onDeleteLedgerEntry,
  onUpdateLedgerEntry,
  onAddCustomLedger,
  onOpenCustomLedgerDetail,
  onAddRawStock,
  onAdjustProductStock
}) => {
  // Directory Controls
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<DirectoryFilter>('all');
  const [sortBy, setSortBy] = useState<DirectorySort>('highest_due');
  const [layoutMode, setLayoutMode] = useState<DirectoryLayout>('cards');

  // Factory Add / Edit Modal State
  const [factoryModalOpen, setFactoryModalOpen] = useState(false);
  const [editingFactory, setEditingFactory] = useState<Factory | null>(null);
  const [fname, setFname] = useState('');
  const [flocation, setFlocation] = useState('');
  const [fcontact, setFcontact] = useState('');

  // In-App Delete Factory Confirmation Modal
  const [confirmDeleteFactoryName, setConfirmDeleteFactoryName] = useState<string | null>(null);

  // Ledger Detail Modal Filters & Entry Composer State
  const [entryMode, setEntryMode] = useState<LedgerEntryMode>('payment');
  const [entryFilter, setEntryFilter] = useState<LedgerEntryFilter>('all');
  const [entrySearch, setEntrySearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [entryDate, setEntryDate] = useState(todayISO());
  const [entryDesc, setEntryDesc] = useState('');
  const [entryDebit, setEntryDebit] = useState('');
  const [entryCredit, setEntryCredit] = useState('');
  const [entryMethod, setEntryMethod] = useState('Cash');
  const [entryPaidBy, setEntryPaidBy] = useState('');
  const [entryPaidTo, setEntryPaidTo] = useState('');
  const [entryAccountNumber, setEntryAccountNumber] = useState('');
  const [entryBankName, setEntryBankName] = useState('');
  const [entryChequeNo, setEntryChequeNo] = useState('');
  const [entryDetail, setEntryDetail] = useState('');
  const [entryTax, setEntryTax] = useState('0');
  const [entryErrorMsg, setEntryErrorMsg] = useState<string | null>(null);
  const [showExtendedPaymentFields, setShowExtendedPaymentFields] = useState(false);

  // Material / Product Contra Payback State
  const [contraStockType, setContraStockType] = useState<'raw' | 'product' | 'custom'>('raw');
  const [contraItemName, setContraItemName] = useState('');
  const [contraSelectedProductId, setContraSelectedProductId] = useState<string>('');
  const [contraQty, setContraQty] = useState('');
  const [contraUnit, setContraUnit] = useState('kg');
  const [contraRate, setContraRate] = useState('');
  const [contraAddToStock, setContraAddToStock] = useState(true);

  // Column Customizer & Studio State
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CustomerLedgerEntry | null>(null);
  const entryComposerRef = useRef<HTMLFormElement>(null);
  const [colConfig, setColConfig] = useState<LedgerColumnConfig>(() =>
    getStoredLedgerColumnConfig('customer', DEFAULT_LEDGER_COLUMNS)
  );

  const handleUpdateColConfig = (newCfg: LedgerColumnConfig) => {
    setColConfig(newCfg);
    saveStoredLedgerColumnConfig('customer', newCfg);
  };

  // Add Custom Ledger Dialog
  const [customLedgerModalOpen, setCustomLedgerModalOpen] = useState(false);
  const [newCustomLedgerName, setNewCustomLedgerName] = useState('');

  // Cellular SMS Account & Pending Orders Composer State
  const [smsComposer, setSmsComposer] = useState<{
    factoryName: string;
    mode: CustomerAccountSmsMode | 'entry';
    phone: string;
    message: string;
    totalDebits: number;
    totalCredits: number;
    netBalance: number;
    entries: CustomerLedgerEntry[];
  } | null>(null);
  const [smsCopied, setSmsCopied] = useState(false);
  const [smsLaunched, setSmsLaunched] = useState(false);

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  // Enrich factories with live accounting metrics
  const enrichedFactories = useMemo(() => {
    return factories.map(f => {
      const acc = customerLedgers.find(cl => cl.name === f.name);
      const entries = acc?.entries || [];
      const details = computeCustomerLedgerDetails(entries);
      const lastEntry = entries.length > 0 ? entries[entries.length - 1] : null;
      return {
        factory: f,
        entriesCount: entries.length,
        totalDebit: details.totalDebits,
        totalCredit: details.totalCredits,
        balance: details.netBalance,
        status: details.status,
        lastDate: lastEntry?.date || null
      };
    });
  }, [factories, customerLedgers]);

  // Portfolio Summary Metrics
  const portfolioStats = useMemo(() => {
    let totalReceivable = 0;
    let owingCount = 0;
    let totalAdvance = 0;
    let advanceCount = 0;
    let totalBilled = 0;
    let totalCollected = 0;

    enrichedFactories.forEach(item => {
      totalBilled += item.totalDebit;
      totalCollected += item.totalCredit;
      if (item.balance > 0) {
        totalReceivable += item.balance;
        owingCount += 1;
      } else if (item.balance < 0) {
        totalAdvance += Math.abs(item.balance);
        advanceCount += 1;
      }
    });

    const totalCustomerSteelKg = (customLedgersList || []).reduce(
      (sum, cl) => sum + (cl.selfWeightStock || 0),
      0
    );
    const collectionPct = totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 100)) : 0;

    return {
      totalReceivable,
      owingCount,
      totalAdvance,
      advanceCount,
      totalBilled,
      totalCollected,
      collectionPct,
      customCount: (customLedgersList || []).length,
      totalCustomerSteelKg
    };
  }, [enrichedFactories, customLedgersList]);

  // Filtered & Sorted Factories
  const filteredFactories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedFactories
      .filter(item => {
        if (statusFilter === 'owing' && item.balance <= 0) return false;
        if (statusFilter === 'advance' && item.balance >= 0) return false;
        if (statusFilter === 'settled' && item.balance !== 0) return false;
        if (!q) return true;
        return (
          item.factory.name.toLowerCase().includes(q) ||
          (item.factory.location || '').toLowerCase().includes(q) ||
          (item.factory.contact || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'highest_due') return b.balance - a.balance;
        if (sortBy === 'lowest_balance') return a.balance - b.balance;
        if (sortBy === 'most_active') return b.entriesCount - a.entriesCount;
        return a.factory.name.localeCompare(b.factory.name);
      });
  }, [enrichedFactories, searchQuery, statusFilter, sortBy]);

  // Filtered Custom Ledgers
  const filteredCustomLedgers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = customLedgersList || [];
    if (!q) return list;
    return list.filter(cl => cl.name.toLowerCase().includes(q));
  }, [customLedgersList, searchQuery]);

  const handleOpenAddFactory = () => {
    setEditingFactory(null);
    setFname('');
    setFlocation('');
    setFcontact('');
    setFactoryModalOpen(true);
  };

  const handleOpenEditFactory = (f: Factory, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingFactory(f);
    setFname(f.name);
    setFlocation(f.location);
    setFcontact(f.contact);
    setFactoryModalOpen(true);
  };

  const handleOpenFactoryLedger = (factoryName: string, mode: LedgerEntryMode = 'payment') => {
    setEntryMode(mode);
    setEntryFilter('all');
    setEntrySearch('');
    setDateFrom('');
    setDateTo('');
    setEntryDate(todayISO());
    setEntryErrorMsg(null);
    onSelectLedgerFactory(factoryName);
  };

  const handleSaveFactorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fname.trim()) return;
    onSaveFactory(
      {
        name: fname.trim(),
        location: flocation.trim() || 'Gujrat',
        contact: fcontact.trim() || '—'
      },
      editingFactory ? editingFactory.name : undefined
    );
    setFactoryModalOpen(false);
  };

  // Active Ledger Account Calculations
  const activeAccount = customerLedgers.find(cl => cl.name === selectedLedgerFactory);
  const activeLedgerDetails = useMemo(
    () => computeCustomerLedgerDetails(activeAccount?.entries || []),
    [activeAccount]
  );
  const activeBalance = activeLedgerDetails.netBalance;

  const filteredLedgerEntries = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    return activeLedgerDetails.entriesWithBalance.filter(e => {
      if (entryFilter === 'debits' && !(e.debit > 0)) return false;
      if (entryFilter === 'credits' && !(e.credit > 0)) return false;
      if (dateFrom && e.date < dateFrom) return false;
      if (dateTo && e.date > dateTo) return false;
      if (!q) return true;
      return (
        (e.desc || '').toLowerCase().includes(q) ||
        (e.method || '').toLowerCase().includes(q) ||
        (e.bankName || '').toLowerCase().includes(q) ||
        (e.chequeNo || '').toLowerCase().includes(q) ||
        (e.paidBy || '').toLowerCase().includes(q) ||
        (e.paidTo || '').toLowerCase().includes(q) ||
        (e.detail || '').toLowerCase().includes(q)
      );
    });
  }, [activeLedgerDetails.entriesWithBalance, entryFilter, entrySearch, dateFrom, dateTo]);

  const filteredTotals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    filteredLedgerEntries.forEach(e => {
      debit += e.debit || 0;
      credit += e.credit || 0;
    });
    return { debit, credit, net: debit - credit };
  }, [filteredLedgerEntries]);

  const handleSettleFullBalance = () => {
    if (activeBalance <= 0) return;
    setEntryMode('payment');
    setEntryCredit(String(activeBalance));
    setEntryDebit('');
    if (!entryDesc.trim()) {
      setEntryDesc('Full Balance Settlement');
    }
    setEntryErrorMsg(null);
  };

  const isContraActive = entryMode === 'contra' || entryMethod === 'Material / Product Contra';

  const handleContraQtyOrRateChange = (newQty: string, newRate: string) => {
    setContraQty(newQty);
    setContraRate(newRate);
    const q = parseFloat(newQty) || 0;
    const r = parseFloat(newRate) || 0;
    if (q > 0 && r > 0) {
      setEntryCredit(String(Math.round(q * r)));
    }
  };

  const handleSelectContraType = (nextType: 'raw' | 'product' | 'custom') => {
    setContraStockType(nextType);
    if (nextType === 'product') {
      setContraUnit('pcs');
      const firstProd = products[0];
      if (firstProd) {
        setContraSelectedProductId(String(firstProd.id));
        setContraItemName(firstProd.name);
        if (firstProd.price > 0) {
          const rStr = String(firstProd.price);
          setContraRate(rStr);
          const q = parseFloat(contraQty) || 0;
          if (q > 0) setEntryCredit(String(Math.round(q * firstProd.price)));
        }
      }
    } else if (nextType === 'raw') {
      setContraUnit('kg');
      setContraSelectedProductId('');
      if (rawStock[0] && !contraItemName) {
        setContraItemName(rawStock[0].name);
      }
    } else {
      setContraUnit('kg');
      setContraSelectedProductId('');
    }
  };

  const handleAddEntrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLedgerFactory) return;

    const debit = entryMode === 'payment' || entryMode === 'contra' ? 0 : parseFloat(entryDebit) || 0;
    const credit = entryMode === 'debit' ? 0 : parseFloat(entryCredit) || 0;

    if (isContraActive && !contraItemName.trim()) {
      setEntryErrorMsg('Enter or select the received product / raw material name.');
      return;
    }

    if (debit <= 0 && credit <= 0) {
      setEntryErrorMsg(
        entryMode === 'contra'
          ? 'Enter quantity and unit rate (or Credit Value) to deduct from balance.'
          : entryMode === 'payment'
          ? 'Enter a payment amount greater than zero.'
          : entryMode === 'debit'
          ? 'Enter a billed/debit amount greater than zero.'
          : 'Enter either a Debit or Credit amount greater than zero.'
      );
      return;
    }

    setEntryErrorMsg(null);
    const taxPercent = debit > 0 ? parseFloat(entryTax) || 0 : 0;
    const taxAmt = debit > 0 && taxPercent > 0 ? Math.round((debit * taxPercent) / 100) : 0;
    const finalDebit = debit > 0 && taxAmt > 0 ? debit + taxAmt : debit;

    const qtyNum = parseFloat(contraQty) || 0;
    const rateNum = parseFloat(contraRate) || 0;
    const cleanContraName = contraItemName.trim();
    const effectiveMethod = isContraActive
      ? 'Material / Product Contra'
      : credit > 0 || entryMethod !== 'Cash'
      ? entryMethod
      : undefined;

    const contraDetailStr =
      isContraActive && cleanContraName
        ? `${qtyNum > 0 ? `${qtyNum} ${contraUnit} ` : ''}${cleanContraName}${
            rateNum > 0 ? ` @ ${fmt(rateNum)}/${contraUnit}` : ''
          } (Deducted ${fmt(credit)} from balance${
            contraAddToStock && contraStockType !== 'custom' ? ' · Added to Stock' : ''
          })`
        : '';

    const defaultDesc = isContraActive
      ? `Material/Product Payback: ${cleanContraName}${
          qtyNum > 0 ? ` (${qtyNum} ${contraUnit})` : ''
        }`
      : entryMode === 'payment'
      ? `Payment Received (${entryMethod})`
      : entryMode === 'debit'
      ? 'Invoice / Work Billed'
      : 'Adjustment entry';

    // Sync workshop inventory if requested for contra material/product received
    let stockApplied = false;
    if (isContraActive && contraAddToStock && qtyNum > 0 && cleanContraName) {
      if (contraStockType === 'raw' && onAddRawStock) {
        const isWeight = contraUnit === 'kg' || contraUnit === 'grams';
        const weightKg = contraUnit === 'grams' ? qtyNum / 1000 : isWeight ? qtyNum : 0;
        const itemCount = !isWeight ? Math.round(qtyNum) : 0;
        onAddRawStock({
          id: `rs_contra_${Date.now()}`,
          name: cleanContraName,
          category: 'Contra / Barter Receipt',
          initialWeight: weightKg,
          weight: weightKg,
          initialQuantity: itemCount,
          quantity: itemCount,
          initialItems: itemCount,
          items: itemCount,
          unit: contraUnit,
          supplier: selectedLedgerFactory,
          lastUpdated: entryDate || todayISO()
        });
        stockApplied = true;
      } else if (contraStockType === 'product' && onAdjustProductStock) {
        const targetProduct =
          products.find(p => String(p.id) === contraSelectedProductId) ||
          products.find(p => p.name.toLowerCase() === cleanContraName.toLowerCase());
        if (targetProduct) {
          onAdjustProductStock(targetProduct.id, Math.round(qtyNum));
          stockApplied = true;
        }
      }
    }

    onAddLedgerEntry(selectedLedgerFactory, {
      date: entryDate || todayISO(),
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      desc: entryDesc.trim() || defaultDesc,
      debit: finalDebit,
      credit,
      method: effectiveMethod,
      paidBy: entryPaidBy.trim() || undefined,
      paidTo: entryPaidTo.trim() || undefined,
      accountNumber: entryAccountNumber.trim() || undefined,
      bankName: entryBankName.trim() || undefined,
      chequeNo: entryChequeNo.trim() || undefined,
      detail: [entryDetail.trim(), contraDetailStr].filter(Boolean).join(' · ') || undefined,
      taxPercent: taxPercent > 0 ? taxPercent : undefined,
      taxAmt: taxAmt > 0 ? taxAmt : undefined,
      ...(isContraActive
        ? {
            contraStockType,
            contraItemName: cleanContraName,
            contraQty: qtyNum > 0 ? qtyNum : undefined,
            contraUnit,
            contraRate: rateNum > 0 ? rateNum : undefined,
            contraStockApplied: stockApplied
          }
        : {})
    });

    setEntryDesc('');
    setEntryDebit('');
    setEntryCredit('');
    setEntryDetail('');
    setEntryPaidBy('');
    setEntryPaidTo('');
    setEntryAccountNumber('');
    setEntryBankName('');
    setEntryChequeNo('');
    setEntryTax('0');
    setContraItemName('');
    setContraQty('');
    setContraRate('');
    setContraSelectedProductId('');
    if (entryMode !== 'contra') {
      setEntryMethod('Cash');
    }
  };

  const getExportEntries = () =>
    filteredLedgerEntries.length > 0 || entryFilter !== 'all' || entrySearch.trim() || dateFrom || dateTo
      ? filteredLedgerEntries
      : activeLedgerDetails.entriesWithBalance;

  const handleExportLedgerCSV = (customCols?: LedgerColumnConfig) => {
    if (!selectedLedgerFactory) return;
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(getExportEntries(), effectiveCols);
    const footer = `\r\nTotal Balance Due: ${fmt(activeBalance)}\r\nEnglish: ${amountInWordsEnglish(
      activeBalance
    )}\r\nUrdu: ${amountInWordsUrdu(activeBalance)}`;
    downloadCSV(`${selectedLedgerFactory}_Ledger`, headers, rows, footer);
  };

  const handleExportLedgerPDF = (customCols?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    if (!selectedLedgerFactory) return;
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(getExportEntries(), effectiveCols);
    exportTablePDF(
      `${selectedLedgerFactory} — Customer Ledger`,
      headers,
      rows,
      `${selectedLedgerFactory}_Ledger`,
      exportDocConfig?.orientation || 'landscape',
      companyName,
      exportDocConfig?.subtitle || 'Fan Accessories · Gujrat',
      exportDocConfig?.customNote ||
        `Invoiced: ${fmt(activeLedgerDetails.totalDebits)} · Received: ${fmt(activeLedgerDetails.totalCredits)} · Closing Balance: ${fmt(Math.abs(activeBalance))} (${activeBalance > 0 ? 'Pending Dr' : activeBalance < 0 ? 'Advance Cr' : 'Settled'})`,
      exportDocConfig
    );
  };

  const handleExportLedgerJPG = (customCols?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    if (!selectedLedgerFactory) return;
    const effectiveCols = customCols || colConfig;
    const { headers, rows } = buildLedgerExportTableData(getExportEntries(), effectiveCols);
    exportTableJPG(
      `${selectedLedgerFactory} — Customer Ledger`,
      headers,
      rows,
      `${selectedLedgerFactory}_Ledger`,
      companyName,
      exportDocConfig?.subtitle || 'Authorized Factory Customer Ledger Account',
      exportDocConfig?.customNote ||
        `Invoiced: ${fmt(activeLedgerDetails.totalDebits)} · Received: ${fmt(activeLedgerDetails.totalCredits)} · Closing Balance: ${fmt(Math.abs(activeBalance))} (${activeBalance > 0 ? 'Pending Dr' : activeBalance < 0 ? 'Advance Cr' : 'Settled'})`,
      exportDocConfig
    );
  };

  const handleOpenAccountSmsComposer = (factoryName: string, mode: CustomerAccountSmsMode = 'account') => {
    const acc = customerLedgers.find(cl => cl.name === factoryName);
    const entries = acc?.entries || [];
    const details = computeCustomerLedgerDetails(entries);
    const contact = resolveFactorySmsTarget(factoryName, factories);
    const message = formatCustomerAccountSmsMessage({
      factoryName,
      totalDebits: details.totalDebits,
      totalCredits: details.totalCredits,
      netBalance: details.netBalance,
      ledgerEntries: entries,
      transactions,
      customerPayments,
      companyName,
      mode
    });
    setSmsCopied(false);
    setSmsLaunched(false);
    setSmsComposer({
      factoryName,
      mode,
      phone: contact.rawContact,
      message,
      totalDebits: details.totalDebits,
      totalCredits: details.totalCredits,
      netBalance: details.netBalance,
      entries
    });
  };

  const handleOpenEntrySmsComposer = (
    factoryName: string,
    entry: CustomerLedgerEntry & { runningBalance?: number }
  ) => {
    const acc = customerLedgers.find(cl => cl.name === factoryName);
    const entries = acc?.entries || [];
    const details = computeCustomerLedgerDetails(entries);
    const contact = resolveFactorySmsTarget(factoryName, factories);
    const message = formatLedgerEntrySmsMessage({
      factoryName,
      entry,
      closingBalance: details.netBalance,
      companyName
    });
    setSmsCopied(false);
    setSmsLaunched(false);
    setSmsComposer({
      factoryName,
      mode: 'entry',
      phone: contact.rawContact,
      message,
      totalDebits: details.totalDebits,
      totalCredits: details.totalCredits,
      netBalance: details.netBalance,
      entries
    });
  };

  const handleSwitchSmsMode = (nextMode: CustomerAccountSmsMode) => {
    if (!smsComposer) return;
    const message = formatCustomerAccountSmsMessage({
      factoryName: smsComposer.factoryName,
      totalDebits: smsComposer.totalDebits,
      totalCredits: smsComposer.totalCredits,
      netBalance: smsComposer.netBalance,
      ledgerEntries: smsComposer.entries,
      transactions,
      customerPayments,
      companyName,
      mode: nextMode
    });
    setSmsCopied(false);
    setSmsLaunched(false);
    setSmsComposer(prev => (prev ? { ...prev, mode: nextMode, message } : null));
  };

  const handleLaunchAccountSms = async () => {
    if (!smsComposer || !smsComposer.message.trim()) return;
    const { smsTarget } = resolveFactorySmsTarget(
      smsComposer.factoryName,
      factories,
      smsComposer.phone
    );
    let deliveryStatus: SmsDeliveryStatus = 'sent';
    try {
      await shareCustomTextViaSms({
        message: smsComposer.message,
        smsTarget
      });
    } catch {
      deliveryStatus = 'failed';
    }
    appendSmsDispatchHistory({
      recipientName: smsComposer.factoryName,
      recipientPhone: smsTarget || smsComposer.phone || 'No Number (Selected in SMS App)',
      ledgerCategory: 'factories',
      ledgerLabel: 'Customer Khata Ledger',
      message: smsComposer.message.trim(),
      deliveryStatus
    });
    setSmsLaunched(true);
    setTimeout(() => setSmsLaunched(false), 3000);
  };

  const handleCopyAccountSms = async () => {
    if (!smsComposer || !smsComposer.message.trim()) return;
    try {
      await navigator.clipboard.writeText(smsComposer.message);
      setSmsCopied(true);
      setTimeout(() => setSmsCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const debitPreviewNum = parseFloat(entryDebit) || 0;
  const taxPreviewPct = parseFloat(entryTax) || 0;
  const taxPreviewAmt = debitPreviewNum > 0 && taxPreviewPct > 0 ? Math.round((debitPreviewNum * taxPreviewPct) / 100) : 0;

  return (
    <div className="space-y-6 max-w-full overflow-x-hidden break-words pb-16">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
        <div>
          <h2 className="font-serif font-black text-xl sm:text-2xl text-[var(--text)] tracking-tight">
            {t('factories_title')}
          </h2>
          <p className="text-xs text-[var(--text-dim)] mt-0.5">{t('factories_sub')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCustomLedgerModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
          >
            <Scale size={14} className="text-[var(--yellow)]" />
            <span>Add Job-Work Ledger</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAddFactory}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--yellow)] hover:opacity-90 text-black font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap"
          >
            <Plus size={14} />
            <span>{t('add_factory')}</span>
          </button>
        </div>
      </div>

      {/* Portfolio Accounting Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] p-4">
          <div className="text-[11px] font-medium text-[var(--text-dim)]">Total Receivables Owed</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[var(--red)] mt-1">
            {fmt(portfolioStats.totalReceivable)}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-1">
            {portfolioStats.owingCount} active owing part{portfolioStats.owingCount === 1 ? 'y' : 'ies'}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] p-4">
          <div className="text-[11px] font-medium text-[var(--text-dim)]">Advance Credit Held</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[var(--green)] mt-1">
            {fmt(portfolioStats.totalAdvance)}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-1">
            {portfolioStats.advanceCount} account{portfolioStats.advanceCount === 1 ? '' : 's'} in credit
          </div>
        </div>

        <div className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] p-4">
          <div className="text-[11px] font-medium text-[var(--text-dim)]">Collection Rate</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[var(--text)] mt-1">
            {portfolioStats.collectionPct}%
          </div>
          <div className="text-[11px] text-[var(--text-dim)] font-mono tabular-nums mt-1 truncate">
            {fmt(portfolioStats.totalCollected)} / {fmt(portfolioStats.totalBilled)}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] p-4">
          <div className="text-[11px] font-medium text-[var(--text-dim)]">Job-Work Steel Held</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[var(--yellow)] mt-1">
            {portfolioStats.totalCustomerSteelKg.toFixed(1)} kg
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-1">
            {portfolioStats.customCount} specific job ledger{portfolioStats.customCount === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* Unified Search, Filter, Sort & Layout Toolbar */}
      <div className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0 w-full sm:min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search factory, location, phone, or specific ledger..."
              className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg pl-9 pr-8 py-2 text-xs text-[var(--text)] placeholder-[var(--text-dim)] focus:outline-none focus:border-[var(--yellow)]"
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

          {/* Segmented Status Filter */}
          <div className="inline-flex items-center p-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] overflow-x-auto max-w-full">
            {(
              [
                { id: 'all', label: `All (${factories.length})` },
                { id: 'owing', label: `Owing (${portfolioStats.owingCount})` },
                { id: 'advance', label: `Advance (${portfolioStats.advanceCount})` },
                { id: 'settled', label: 'Settled' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[var(--yellow)] text-black font-bold shadow-xs'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs">
            <ArrowUpDown size={12} className="text-[var(--text-dim)]" />
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as DirectorySort)}
              className="bg-transparent text-xs text-[var(--text)] focus:outline-none cursor-pointer"
            >
              <option value="highest_due" className="bg-[var(--panel)] text-[var(--text)]">Highest Receivable</option>
              <option value="name_asc" className="bg-[var(--panel)] text-[var(--text)]">Name (A–Z)</option>
              <option value="most_active" className="bg-[var(--panel)] text-[var(--text)]">Most Entries</option>
              <option value="lowest_balance" className="bg-[var(--panel)] text-[var(--text)]">Advance / Lowest</option>
            </select>
          </div>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <button
              type="button"
              onClick={() => setLayoutMode('cards')}
              className={`p-1.5 rounded-md transition cursor-pointer ${
                layoutMode === 'cards' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
              title="Directory Cards View"
            >
              <LayoutGrid size={14} />
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('table')}
              className={`p-1.5 rounded-md transition cursor-pointer ${
                layoutMode === 'table' ? 'bg-[var(--yellow)] text-black' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
              title="Compact Accounting Table View"
            >
              <List size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Factories Directory: Empty State, Cards View, or Accounting Table View */}
      {filteredFactories.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--steel-line)] bg-[var(--panel)] p-8 text-center space-y-2">
          <FactoryIcon size={28} className="mx-auto text-[var(--text-dim)] opacity-60" />
          <div className="text-sm font-bold text-[var(--text)]">
            {factories.length === 0 ? 'No Customer Factories Added Yet' : 'No Matching Accounts'}
          </div>
          <p className="text-xs text-[var(--text-dim)] max-w-md mx-auto">
            {factories.length === 0
              ? 'Add your first customer factory account to track invoices, payments, and running Khata balances.'
              : 'No factory accounts match your current search or balance filter.'}
          </p>
          {factories.length === 0 ? (
            <button
              type="button"
              onClick={handleOpenAddFactory}
              className="mt-2 px-4 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer"
            >
              Add First Factory
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="mt-2 px-3.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : layoutMode === 'cards' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filteredFactories.map(({ factory: f, balance, totalDebit, totalCredit, entriesCount, lastDate }) => {
            const isOwed = balance > 0;
            const isAdvance = balance < 0;

            return (
              <div
                key={f.name}
                onClick={() => handleOpenFactoryLedger(f.name, isOwed ? 'payment' : 'debit')}
                className="bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] rounded-xl p-4 flex flex-col justify-between gap-3 transition group cursor-pointer"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-[var(--text)] group-hover:text-[var(--yellow)] transition-colors truncate">
                        {f.name}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-dim)] mt-0.5 truncate">
                        <MapPin size={11} className="shrink-0" />
                        <span className="truncate">{f.location}</span>
                        <span aria-hidden="true">·</span>
                        <Phone size={11} className="shrink-0" />
                        <span className="truncate">{f.contact}</span>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={e => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={e => handleOpenEditFactory(f, e)}
                        className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer"
                        title="Edit factory info"
                      >
                        <Edit2 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteFactoryName(f.name)}
                        className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-400 transition cursor-pointer"
                        title="Move factory to Recycle Bin"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {/* Clean Numeric Summary */}
                  <div className="pt-2 border-t border-[var(--steel-line)]/70 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <div>
                      <div
                        className={`text-base font-bold ${
                          isOwed ? 'text-[var(--red)]' : isAdvance ? 'text-[var(--green)]' : 'text-[var(--text-dim)]'
                        }`}
                      >
                        {fmt(Math.abs(balance))}
                      </div>
                      <div className="text-[11px] font-sans text-[var(--text-dim)]">
                        {isOwed ? `${t('owed')} (Dr)` : isAdvance ? `${t('advance')} (Cr)` : t('settled')}
                      </div>
                    </div>

                    <div className="text-right text-[11px] text-[var(--text-dim)]">
                      <div>{entriesCount} entr{entriesCount === 1 ? 'y' : 'ies'}</div>
                      <div>{lastDate || 'No activity'}</div>
                    </div>
                  </div>
                </div>

                {/* Card Actions */}
                <div
                  className="pt-2 border-t border-[var(--steel-line)] flex items-center justify-between gap-2"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="text-[10.5px] font-mono tabular-nums text-[var(--text-dim)] truncate">
                    Dr {fmt(totalDebit)} · Cr {fmt(totalCredit)}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenAccountSmsComposer(f.name, isOwed ? 'pending_orders' : 'account')}
                      className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/40 hover:bg-sky-500 hover:text-black text-sky-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                      title="Send short account & pending balance summary via cellular SMS"
                    >
                      <MessageSquare size={11} />
                      <span>SMS</span>
                    </button>
                    {isOwed && (
                      <button
                        type="button"
                        onClick={() => handleOpenFactoryLedger(f.name, 'payment')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500 hover:text-black text-emerald-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                      >
                        Pay
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenFactoryLedger(f.name, isOwed ? 'payment' : 'debit')}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] hover:bg-[var(--yellow)] hover:text-black border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
                    >
                      <FileText size={12} />
                      <span>Ledger</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Compact High-Density Accounting Table View (responsive cards on mobile) */
        <div className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] overflow-hidden ledger-card-shell">
          <div className="overflow-x-auto ledger-scroll-container ledger-card-shell">
            <table className="w-full text-left text-xs border-collapse sm:min-w-[780px] ledger-responsive-table">
              <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] border-b border-[var(--steel-line)] text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Factory / Customer</th>
                  <th className="py-2.5 px-3 font-semibold">Location & Contact</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Billed (Dr)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Paid (Cr)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Net Balance</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Last Entry</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]">
                {filteredFactories.map(({ factory: f, balance, totalDebit, totalCredit, entriesCount, lastDate }) => {
                  const isOwed = balance > 0;
                  const isAdvance = balance < 0;
                  return (
                    <tr
                      key={f.name}
                      onClick={() => handleOpenFactoryLedger(f.name, isOwed ? 'payment' : 'debit')}
                      className="hover:bg-[var(--panel-raised)]/60 transition cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-semibold text-[var(--text)]" data-label="Factory" data-card-role="primary">
                        <div className="flex items-center justify-between gap-2">
                          <span>{f.name}</span>
                          <span className="text-[11px] font-normal text-[var(--text-dim)] shrink-0">
                            {entriesCount} {entriesCount === 1 ? 'entry' : 'entries'}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-dim)]" data-label="Location" data-card-role="detail">
                        <div>{f.location}</div>
                        <div className="text-[11px] font-mono tabular-nums">{f.contact}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--red)]" data-label="Billed (Dr)" data-card-role="metric">
                        <span>{fmt(totalDebit)}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--green)]" data-label="Paid (Cr)" data-card-role="metric">
                        <span>{fmt(totalCredit)}</span>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                          isOwed ? 'text-[var(--red)]' : isAdvance ? 'text-[var(--green)]' : 'text-[var(--text-dim)]'
                        }`}
                        data-label="Net Balance"
                        data-card-role="metric"
                      >
                        <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                          <span>{fmt(Math.abs(balance))}</span>
                          <span className="text-[10px] font-normal">
                            {isOwed ? 'Dr' : isAdvance ? 'Cr' : 'Nil'}
                          </span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-dim)] whitespace-nowrap" data-label="Last Entry" data-card-role="metric">
                        <span>{lastDate || '—'}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap" data-label="Actions" data-card-role="actions" onClick={e => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenAccountSmsComposer(f.name, isOwed ? 'pending_orders' : 'account')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-500/15 border border-sky-500/40 text-sky-400 hover:bg-sky-500 hover:text-black font-bold text-[11px] cursor-pointer"
                            title="Send short account & pending balance summary via cellular SMS"
                          >
                            <MessageSquare size={11} />
                            <span>SMS</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenFactoryLedger(f.name, 'payment')}
                            className="px-2.5 py-1 rounded-md bg-[var(--yellow)] text-black font-bold text-[11px] cursor-pointer"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={e => handleOpenEditFactory(f, e)}
                            className="p-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                            title="Edit factory"
                          >
                            <Edit2 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteFactoryName(f.name)}
                            className="p-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-400 cursor-pointer"
                            title="Delete factory"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section: Custom Job-Work Ledgers */}
      <div className="pt-6 border-t border-[var(--steel-line)] space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="font-serif font-bold text-base text-[var(--text)]">{t('custom_ledgers_title')}</h3>
            <p className="text-xs text-[var(--text-dim)]">{t('custom_ledgers_sub')}</p>
          </div>
          <button
            type="button"
            onClick={() => setCustomLedgerModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer whitespace-nowrap"
          >
            <Plus size={13} />
            <span>Add Specific Ledger</span>
          </button>
        </div>

        {(customLedgersList || []).length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-[var(--steel-line)] text-center text-xs text-[var(--text-dim)]">
            No specific job-work or customer-material ledgers created yet. Click &ldquo;Add Specific Ledger&rdquo; to track custom fabrication and allocated customer steel weight.
          </div>
        ) : filteredCustomLedgers.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-[var(--steel-line)] text-center text-xs text-[var(--text-dim)]">
            No specific job-work ledgers match &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredCustomLedgers.map(cl => {
              const debit = (cl.entries || []).reduce((s, e) => s + (e.debit || 0), 0);
              const credit = (cl.entries || []).reduce((s, e) => s + (e.credit || 0), 0);
              const bal = debit - credit;

              return (
                <button
                  key={cl.id}
                  type="button"
                  onClick={() => onOpenCustomLedgerDetail(cl)}
                  className="bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] rounded-xl p-4 text-left cursor-pointer transition flex justify-between items-center gap-3 group"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[var(--text)] group-hover:text-[var(--yellow)] transition-colors truncate">
                      {cl.name}
                    </div>
                    <div className="text-xs text-[var(--text-dim)] font-mono tabular-nums mt-1">
                      Steel: {(cl.selfWeightStock ?? 0).toFixed(1)} kg · {(cl.entries || []).length} entries
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className={`font-bold text-sm ${bal > 0 ? 'text-[var(--yellow)]' : bal < 0 ? 'text-[var(--green)]' : 'text-[var(--text-dim)]'}`}>
                      {fmt(Math.abs(bal))}
                    </div>
                    <div className="text-[11px] font-sans text-[var(--text-dim)]">
                      {bal > 0 ? 'Receivable' : bal < 0 ? 'Advance' : 'Settled'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Factory Modal */}
      {factoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-sm bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 sm:p-6 shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-serif font-bold text-lg text-[var(--text)]">
                {editingFactory ? 'Edit Factory Account' : t('add_factory')}
              </h3>
              <button
                type="button"
                onClick={() => setFactoryModalOpen(false)}
                className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <form onSubmit={handleSaveFactorySubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--text-dim)] font-semibold mb-1">Factory / Party Name</label>
                <input
                  type="text"
                  required
                  value={fname}
                  onChange={e => setFname(e.target.value)}
                  placeholder="e.g. Al-Madina Fan Workshop"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-dim)] font-semibold mb-1">Location / City</label>
                <input
                  type="text"
                  required
                  value={flocation}
                  onChange={e => setFlocation(e.target.value)}
                  placeholder="e.g. Shaheen Chowk, Gujrat"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-dim)] font-semibold mb-1">Contact Number</label>
                <input
                  type="text"
                  value={fcontact}
                  onChange={e => setFcontact(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] font-mono"
                />
              </div>
              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setFactoryModalOpen(false)}
                  className="flex-1 py-2.5 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs shadow cursor-pointer"
                >
                  {t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Delete Factory Confirmation Modal */}
      {confirmDeleteFactoryName && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-[var(--text)]">Move Factory Ledger to Recycle Bin?</h3>
                <p className="text-xs text-[var(--text-dim)]">{confirmDeleteFactoryName}</p>
              </div>
            </div>
            <p className="text-xs text-[var(--text-dim)] leading-relaxed">
              This moves the factory profile and all associated ledger entries to the Recycle Bin so you can restore them anytime if needed.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteFactoryName(null)}
                className="px-4 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteFactoryName;
                  setConfirmDeleteFactoryName(null);
                  onDeleteFactory(target);
                }}
                className="px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs cursor-pointer"
              >
                Move to Recycle Bin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Ledger Detail Workspace Modal */}
      {selectedLedgerFactory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-5xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-3.5 sm:p-6 shadow-2xl max-h-[94dvh] flex flex-col overflow-y-auto overscroll-y-contain my-auto">
            {/* Modal Header with Quick Factory Switcher and Export Actions */}
            <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-3.5 flex-wrap gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-xl bg-[var(--yellow)]/15 border border-[var(--yellow)]/35 text-[var(--yellow)] shrink-0">
                  <FileText size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-serif font-black text-lg sm:text-xl text-[var(--text)] truncate">
                      {selectedLedgerFactory}
                    </h3>
                    {factories.length > 1 && (
                      <select
                        value={selectedLedgerFactory}
                        onChange={e => handleOpenFactoryLedger(e.target.value, entryMode)}
                        aria-label="Switch factory ledger"
                        className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-1 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] cursor-pointer max-w-[180px]"
                      >
                        {factories.map(f => (
                          <option key={f.name} value={f.name} className="bg-[var(--panel)] text-[var(--text)]">
                            {f.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <span className="text-xs text-[var(--text-dim)]">
                    Customer Khata & Running Balance Statement · {activeAccount?.entries.length || 0} entries
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleOpenAccountSmsComposer(selectedLedgerFactory, activeBalance > 0 ? 'pending_orders' : 'account')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/45 hover:bg-sky-500 hover:text-black text-xs font-bold text-sky-400 transition cursor-pointer whitespace-nowrap"
                  title="Send short account statistics or by-order pending balance via cellular SMS (works offline)"
                >
                  <MessageSquare size={12} />
                  <span>SMS</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportLedgerCSV()}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
                >
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExportLedgerPDF()}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-red-400 text-xs font-semibold text-rose-400 transition cursor-pointer whitespace-nowrap"
                >
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleExportLedgerJPG()}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 hover:bg-amber-500 hover:text-black text-xs font-semibold text-amber-400 transition cursor-pointer whitespace-nowrap"
                >
                  <ImageIcon size={12} />
                  <span>JPG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsStudioOpen(true)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 hover:bg-[var(--yellow)] hover:text-black text-xs font-bold text-[var(--yellow)] transition cursor-pointer whitespace-nowrap"
                >
                  <Sliders size={12} />
                  <span>Style Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectLedgerFactory(null)}
                  className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="Close ledger"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Balance Breakdown Strip */}
            <div className="my-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 shrink-0">
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[11px] text-[var(--text-dim)]">Total Invoiced (Debit)</div>
                <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-[var(--red)] mt-0.5">
                  {fmt(activeLedgerDetails.totalDebits)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[11px] text-[var(--text-dim)]">Total Received (Credit)</div>
                <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-[var(--green)] mt-0.5">
                  {fmt(activeLedgerDetails.totalCredits)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-[var(--text-dim)]">Closing Balance</div>
                  <div
                    className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 ${
                      activeBalance > 0
                        ? 'text-[var(--red)]'
                        : activeBalance < 0
                        ? 'text-[var(--green)]'
                        : 'text-[var(--text-dim)]'
                    }`}
                  >
                    {fmt(Math.abs(activeBalance))}{' '}
                    <span className="text-xs font-normal">
                      {activeBalance > 0 ? '(Dr)' : activeBalance < 0 ? '(Cr Advance)' : '(Settled)'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                  <button
                    type="button"
                    onClick={() => handleOpenAccountSmsComposer(selectedLedgerFactory, activeBalance > 0 ? 'pending_orders' : 'account')}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/40 hover:bg-sky-500 hover:text-black text-sky-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                    title="Send short account balance & pending summary via cellular SMS"
                  >
                    <MessageSquare size={11} />
                    <span>{activeBalance > 0 ? 'SMS Pending' : 'SMS Stats'}</span>
                  </button>
                  {activeBalance > 0 && (
                    <button
                      type="button"
                      onClick={handleSettleFullBalance}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500 hover:text-black text-emerald-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      Settle Full
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Entry Search & Filter Strip */}
            <div className="mb-2.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 shrink-0">
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:flex-1 sm:min-w-[260px]">
                <div className="relative w-full sm:flex-1 sm:min-w-[180px] sm:max-w-xs">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                  <input
                    type="text"
                    value={entrySearch}
                    onChange={e => setEntrySearch(e.target.value)}
                    placeholder="Filter entries, bank, cheque #..."
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[var(--text)] placeholder-[var(--text-dim)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div className="inline-flex w-full sm:w-auto p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] shrink-0">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'debits', label: 'Debits' },
                      { id: 'credits', label: 'Payments' }
                    ] as const
                  ).map(fTab => (
                    <button
                      key={fTab.id}
                      type="button"
                      onClick={() => setEntryFilter(fTab.id)}
                      className={`flex-1 sm:flex-initial px-3 py-1 rounded-md text-[11px] font-medium cursor-pointer transition whitespace-nowrap shrink-0 ${
                        entryFilter === fTab.id
                          ? 'bg-[var(--yellow)] text-black font-bold'
                          : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      {fTab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs w-full sm:w-auto">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={e => setDateFrom(e.target.value)}
                  aria-label="From date"
                  className="flex-1 sm:flex-initial min-w-[125px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-1 text-[11px] font-mono text-[var(--text)]"
                />
                <span className="text-[var(--text-dim)] shrink-0">–</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={e => setDateTo(e.target.value)}
                  aria-label="To date"
                  className="flex-1 sm:flex-initial min-w-[125px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-1 text-[11px] font-mono text-[var(--text)]"
                />
                {(entrySearch || entryFilter !== 'all' || dateFrom || dateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setEntrySearch('');
                      setEntryFilter('all');
                      setDateFrom('');
                      setDateTo('');
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Clear
                  </button>
                )}
                  <button
                    type="button"
                    onClick={() => entryComposerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
                    className="px-2.5 py-1 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 text-[var(--yellow)] hover:bg-[var(--yellow)] hover:text-black text-[11px] font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowDown size={12} />
                    <span>Log Entry</span>
                  </button>
              </div>
            </div>

            {/* Scrollable Accounting Table (Card Layout on Mobile) */}
            <div className="min-h-[160px] max-h-[44vh] sm:max-h-[40vh] shrink-0 overflow-auto border border-[var(--steel-line)] rounded-xl ledger-scroll-container ledger-card-shell">
              <table className="w-full text-left text-xs border-collapse sm:min-w-[920px] ledger-responsive-table">
                <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] border-b border-[var(--steel-line)] sticky top-0 z-10 text-[11px]">
                  <tr>
                    {colConfig.showDate && <th className="p-2.5 whitespace-nowrap font-semibold">Date</th>}
                    {colConfig.showTime && <th className="p-2.5 whitespace-nowrap font-semibold">Time</th>}
                    {colConfig.showDesc && <th className="p-2.5 font-semibold min-w-[210px]">Description</th>}
                    {colConfig.showDebit && <th className="p-2.5 text-right whitespace-nowrap font-semibold">Debit (Due)</th>}
                    {colConfig.showCredit && <th className="p-2.5 text-right whitespace-nowrap font-semibold">Credit (Paid)</th>}
                    {colConfig.showBalance && <th className="p-2.5 text-right whitespace-nowrap font-semibold">Running Balance</th>}
                    {colConfig.showMethod && <th className="p-2.5 whitespace-nowrap font-semibold">Method & Channel</th>}
                    {colConfig.showTax && <th className="p-2.5 text-right whitespace-nowrap font-semibold">Tax</th>}
                    <th className="p-2.5 text-center whitespace-nowrap font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--steel-line)]">
                  {filteredLedgerEntries.length === 0 ? (
                    <tr className="ledger-empty-row">
                      <td colSpan={9} className="text-center py-8 text-[var(--text-dim)]">
                        {activeAccount && activeAccount.entries.length > 0
                          ? 'No entries match your active filters.'
                          : 'No ledger entries recorded yet. Log a payment or invoice below.'}
                      </td>
                    </tr>
                  ) : (
                    filteredLedgerEntries.map(e => (
                      <tr key={e.id} className="hover:bg-[var(--panel-raised)]/50 transition">
                        {colConfig.showDate && (
                          <td className="p-2.5 whitespace-nowrap font-mono tabular-nums text-[var(--text-dim)]" data-label="Date" data-card-role="header-row">
                            <span>{e.date}</span>
                          </td>
                        )}
                        {colConfig.showTime && (
                          <td className="p-2.5 whitespace-nowrap text-[11px] text-[var(--text-dim)] font-mono tabular-nums" data-label="Time" data-card-role="metric">
                            <span>{e.time || '--:--'}</span>
                          </td>
                        )}
                        {colConfig.showDesc && (
                          <td className="p-2.5" data-label="Description" data-card-role="detail">
                            <div className="text-[var(--text)] font-semibold">{e.desc}</div>
                            {e.contraItemName && (
                              <div className="text-[11px] text-emerald-500 font-mono tabular-nums mt-0.5">
                                Barter Contra: {e.contraQty ? `${e.contraQty} ${e.contraUnit || ''} ` : ''}
                                {e.contraItemName}
                                {e.contraRate ? ` @ ${fmt(e.contraRate)}` : ''}
                                {e.contraStockApplied ? ' · Stock Added' : ''}
                              </div>
                            )}
                            {e.taxAmt && (
                              <div className="text-[11px] text-[var(--yellow)] font-mono tabular-nums">
                                Includes Tax ({e.taxPercent}%): {fmt(e.taxAmt)}
                              </div>
                            )}
                          </td>
                        )}
                        {colConfig.showDebit && (
                          <td className="p-2.5 text-right font-semibold text-[var(--red)] whitespace-nowrap font-mono tabular-nums" data-label="Debit (Due)" data-card-role="metric">
                            <span>{e.debit ? fmt(e.debit) : '—'}</span>
                          </td>
                        )}
                        {colConfig.showCredit && (
                          <td className="p-2.5 text-right font-semibold text-[var(--green)] whitespace-nowrap font-mono tabular-nums" data-label="Credit (Paid)" data-card-role="metric">
                            <span>{e.credit ? fmt(e.credit) : '—'}</span>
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
                                {e.runningBalance > 0 ? 'Dr' : e.runningBalance < 0 ? 'Cr' : 'Nil'}
                              </span>
                            </span>
                          </td>
                        )}
                        {colConfig.showMethod && (
                          <td className="p-2.5 text-xs" data-label="Method & Channel" data-card-role="detail">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-[var(--text)]">
                                {e.method || (e.credit > 0 ? 'Cash' : '—')}
                              </span>
                              {e.bankName && (
                                <span className="text-[11px] text-[var(--yellow)] font-mono">· {e.bankName}</span>
                              )}
                            </div>
                            {(e.paidBy || e.paidTo) && (
                              <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
                                {e.paidBy && <span>By: {e.paidBy}</span>}
                                {e.paidBy && e.paidTo && <span> · </span>}
                                {e.paidTo && <span>To: {e.paidTo}</span>}
                              </div>
                            )}
                            {(e.accountNumber || e.chequeNo || e.detail) && (
                              <div className="text-[10.5px] text-[var(--text-dim)] font-mono mt-0.5">
                                {[e.accountNumber && `A/C ${e.accountNumber}`, e.chequeNo && `Ref ${e.chequeNo}`, e.detail]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </td>
                        )}
                        {colConfig.showTax && (
                          <td className="p-2.5 text-right font-mono tabular-nums text-[var(--text-dim)]" data-label="Tax" data-card-role="metric">
                            <span>{e.taxAmt ? fmt(e.taxAmt) : '—'}</span>
                          </td>
                        )}
                        <td className="p-2.5 text-center whitespace-nowrap" data-label="Actions" data-card-role="actions">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEntrySmsComposer(selectedLedgerFactory, e)}
                              className="p-1.5 rounded-md text-sky-400 hover:bg-sky-500 hover:text-black transition cursor-pointer"
                              title="Send this entry & closing balance via cellular SMS"
                            >
                              <MessageSquare size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingEntry(e)}
                              className="p-1.5 rounded-md text-[var(--text-dim)] hover:text-[var(--yellow)] hover:bg-[var(--panel-raised)] transition cursor-pointer"
                              title="Edit entry"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteLedgerEntry(selectedLedgerFactory, e.id)}
                              className="p-1.5 rounded-md text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                              title="Move entry to Recycle Bin"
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

            {/* Filtered Totals Bar */}
            {filteredLedgerEntries.length > 0 && (
              <div className="mt-2 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums shrink-0">
                <span className="text-[var(--text-dim)]">
                  Showing {filteredLedgerEntries.length} of {activeAccount?.entries.length || 0} entries
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-[var(--red)]">Dr: {fmt(filteredTotals.debit)}</span>
                  <span className="text-[var(--green)]">Cr: {fmt(filteredTotals.credit)}</span>
                  <span className="font-bold text-[var(--text)]">
                    Net: {fmt(Math.abs(filteredTotals.net))} {filteredTotals.net > 0 ? 'Dr' : filteredTotals.net < 0 ? 'Cr' : ''}
                  </span>
                </div>
              </div>
            )}

            {/* Quick Add Entry Composer */}
            <form
              ref={entryComposerRef}
              onSubmit={handleAddEntrySubmit}
              className="mt-3 pt-3 border-t border-[var(--steel-line)] space-y-2.5 text-xs shrink-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap p-0.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode('payment');
                      if (entryMethod === 'Material / Product Contra') setEntryMethod('Cash');
                      setEntryErrorMsg(null);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                      entryMode === 'payment' && entryMethod !== 'Material / Product Contra'
                        ? 'bg-emerald-500 text-black font-bold'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Banknote size={13} />
                    <span>Receive Payment</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode('contra');
                      setEntryMethod('Material / Product Contra');
                      if (!contraItemName && contraStockType === 'raw' && rawStock[0]) {
                        setContraItemName(rawStock[0].name);
                      }
                      setEntryErrorMsg(null);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                      isContraActive
                        ? 'bg-sky-500 text-black font-bold'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                    title="Settle balance using Raw Material or Finished Products instead of cash"
                  >
                    <Package size={13} />
                    <span>Material / Product Payback</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode('debit');
                      if (entryMethod === 'Material / Product Contra') setEntryMethod('Cash');
                      setEntryErrorMsg(null);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                      entryMode === 'debit'
                        ? 'bg-[var(--yellow)] text-black font-bold'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Receipt size={13} />
                    <span>Add Debit / Bill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode('adjustment');
                      if (entryMethod === 'Material / Product Contra') setEntryMethod('Cash');
                      setEntryErrorMsg(null);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition ${
                      entryMode === 'adjustment'
                        ? 'bg-[var(--panel)] text-[var(--text)] font-bold shadow-xs'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    Dual / Adjust
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowExtendedPaymentFields(!showExtendedPaymentFields)}
                  className="text-xs text-[var(--yellow)] hover:underline cursor-pointer font-semibold"
                >
                  {showExtendedPaymentFields ? 'Hide Payment Channels' : '+ Bank / Cheque / Sender Details'}
                </button>
              </div>

              {entryErrorMsg && (
                <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-400 text-xs">
                  {entryErrorMsg}
                </div>
              )}

              {/* Material / Product Barter Contra Panel */}
              {isContraActive && (
                <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-sky-500/40 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-sky-400 font-bold text-xs">
                      <Package size={14} />
                      <span>Material / Product Payback Details (Deducts Value From Client Balance)</span>
                    </div>
                    <div className="inline-flex rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => handleSelectContraType('raw')}
                        className={`px-2 py-0.5 rounded font-semibold cursor-pointer transition ${
                          contraStockType === 'raw' ? 'bg-sky-500 text-black' : 'text-[var(--text-dim)]'
                        }`}
                      >
                        Raw Material
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectContraType('product')}
                        className={`px-2 py-0.5 rounded font-semibold cursor-pointer transition ${
                          contraStockType === 'product' ? 'bg-sky-500 text-black' : 'text-[var(--text-dim)]'
                        }`}
                      >
                        Finished Product
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectContraType('custom')}
                        className={`px-2 py-0.5 rounded font-semibold cursor-pointer transition ${
                          contraStockType === 'custom' ? 'bg-sky-500 text-black' : 'text-[var(--text-dim)]'
                        }`}
                      >
                        Other Item
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <label className="block text-[10px] font-mono uppercase text-[var(--text-dim)] mb-1">
                        {contraStockType === 'product'
                          ? 'Product Received'
                          : contraStockType === 'raw'
                          ? 'Raw Material Received'
                          : 'Item / Material Name'}
                      </label>
                      {contraStockType === 'product' && products.length > 0 ? (
                        <select
                          value={contraSelectedProductId}
                          onChange={e => {
                            const pid = e.target.value;
                            setContraSelectedProductId(pid);
                            const prod = products.find(p => String(p.id) === pid);
                            if (prod) {
                              setContraItemName(prod.name);
                              setContraUnit('pcs');
                              const nextRate = String(prod.price || '');
                              setContraRate(nextRate);
                              const q = parseFloat(contraQty) || 0;
                              if (q > 0 && prod.price > 0) {
                                setEntryCredit(String(Math.round(q * prod.price)));
                              }
                            }
                          }}
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-sky-400"
                        >
                          <option value="">-- Choose Product --</option>
                          {products.map(p => (
                            <option key={`contra_prod_${p.id}`} value={String(p.id)}>
                              {p.name} ({fmt(p.price)})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <>
                          <input
                            type="text"
                            list="factory-contra-raw-list"
                            value={contraItemName}
                            onChange={e => setContraItemName(e.target.value)}
                            placeholder="e.g. M.S. Steel Pipe, Scrap, Copper Wire..."
                            className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-sky-400"
                          />
                          <datalist id="factory-contra-raw-list">
                            {rawStock.map(rs => (
                              <option key={`contra_rs_${rs.id}`} value={rs.name} />
                            ))}
                          </datalist>
                        </>
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-mono uppercase text-[var(--text-dim)] mb-1">
                        Qty / Weight
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={contraQty}
                        onChange={e => handleContraQtyOrRateChange(e.target.value, contraRate)}
                        placeholder="0"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[var(--text)] focus:outline-none focus:border-sky-400 tabular-nums"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-mono uppercase text-[var(--text-dim)] mb-1">
                        Unit
                      </label>
                      <select
                        value={contraUnit}
                        onChange={e => setContraUnit(e.target.value)}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs font-mono text-[var(--text)] focus:outline-none focus:border-sky-400 cursor-pointer"
                      >
                        <option value="kg">kg</option>
                        <option value="grams">grams</option>
                        <option value="pcs">pcs</option>
                        <option value="bundles">bundles</option>
                        <option value="boxes">boxes</option>
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-mono uppercase text-[var(--text-dim)] mb-1">
                        Unit Rate (Rs / {contraUnit})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={contraRate}
                        onChange={e => handleContraQtyOrRateChange(contraQty, e.target.value)}
                        placeholder="Rate in Rs"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[var(--text)] focus:outline-none focus:border-sky-400 tabular-nums"
                      />
                    </div>
                  </div>

                  {contraStockType !== 'custom' && (
                    <label className="flex items-center gap-2 text-[11px] text-[var(--text)] cursor-pointer select-none pt-0.5">
                      <input
                        type="checkbox"
                        checked={contraAddToStock}
                        onChange={e => setContraAddToStock(e.target.checked)}
                        className="rounded accent-sky-500 cursor-pointer"
                      />
                      <span>
                        Auto-add received {contraStockType === 'raw' ? 'raw material' : 'product qty'} to workshop stock
                      </span>
                    </label>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-3 relative">
                  <Calendar size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] pointer-events-none" />
                  <input
                    type="date"
                    value={entryDate}
                    onChange={e => setEntryDate(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg pl-8 pr-2.5 py-2 text-xs font-mono text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>
                <input
                  type="text"
                  value={entryDesc}
                  onChange={e => setEntryDesc(e.target.value)}
                  placeholder={
                    isContraActive
                      ? 'Optional note (auto-fills item, qty & rate if blank)'
                      : entryMode === 'payment'
                      ? 'Receipt note (e.g. Cash deposit / Bank transfer)'
                      : 'Particulars (e.g. Order #0012 / Rod batch)'
                  }
                  className="sm:col-span-5 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
                {entryMode !== 'payment' && entryMode !== 'contra' && (
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={entryDebit}
                    onChange={e => setEntryDebit(e.target.value)}
                    placeholder="Debit Amount (Rs)"
                    className={`${
                      entryMode === 'adjustment' ? 'sm:col-span-2' : 'sm:col-span-4'
                    } bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[var(--red)] focus:outline-none focus:border-red-400`}
                  />
                )}
                {entryMode !== 'debit' && (
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={entryCredit}
                    onChange={e => setEntryCredit(e.target.value)}
                    placeholder={isContraActive ? 'Total Value Deducted (Rs)' : 'Credit / Paid (Rs)'}
                    className={`${
                      entryMode === 'adjustment' ? 'sm:col-span-2' : 'sm:col-span-4'
                    } bg-[var(--panel-raised)] border border-emerald-500/40 rounded-lg px-3 py-2 text-xs font-mono font-bold text-[var(--green)] focus:outline-none focus:border-emerald-400`}
                  />
                )}
              </div>

              {showExtendedPaymentFields && (
                <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={entryPaidBy}
                    onChange={e => setEntryPaidBy(e.target.value)}
                    placeholder="Paid By (Sender)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                  />
                  <input
                    type="text"
                    value={entryPaidTo}
                    onChange={e => setEntryPaidTo(e.target.value)}
                    placeholder="Paid To (Receiver)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                  />
                  <input
                    type="text"
                    value={entryBankName}
                    onChange={e => setEntryBankName(e.target.value)}
                    placeholder="Bank Name (Meezan, HBL...)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                  />
                  <input
                    type="text"
                    value={entryAccountNumber}
                    onChange={e => setEntryAccountNumber(e.target.value)}
                    placeholder="Account / IBAN"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono"
                  />
                  <input
                    type="text"
                    value={entryChequeNo}
                    onChange={e => setEntryChequeNo(e.target.value)}
                    placeholder="Cheque # / Trx Ref"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono"
                  />
                  <input
                    type="text"
                    value={entryDetail}
                    onChange={e => setEntryDetail(e.target.value)}
                    placeholder="Narration / Branch"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={entryMethod}
                    onChange={e => {
                      const val = e.target.value;
                      setEntryMethod(val);
                      if (val === 'Material / Product Contra' && entryMode === 'debit') {
                        setEntryMode('contra');
                      }
                    }}
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] cursor-pointer"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Online Transfer">Online Transfer</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="JazzCash / EasyPaisa">JazzCash / EasyPaisa</option>
                    <option value="Material / Product Contra">Material / Product Contra (Barter)</option>
                  </select>

                  {entryMode !== 'payment' && entryMode !== 'contra' && (
                    <select
                      value={entryTax}
                      onChange={e => setEntryTax(e.target.value)}
                      className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] cursor-pointer"
                    >
                      <option value="0">0% Tax</option>
                      <option value="18">18% GST</option>
                    </select>
                  )}

                  {taxPreviewAmt > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-[var(--yellow)]">
                      +{fmt(taxPreviewAmt)} tax (Total {fmt(debitPreviewNum + taxPreviewAmt)})
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  className={`px-4 py-2 rounded-lg font-bold text-xs shadow-xs transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    isContraActive
                      ? 'bg-sky-500 hover:bg-sky-400 text-black'
                      : entryMode === 'payment'
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-black'
                      : 'bg-[var(--yellow)] hover:opacity-90 text-black'
                  }`}
                >
                  <CheckCircle2 size={14} />
                  <span>
                    {isContraActive
                      ? 'Deduct Material / Product Value'
                      : entryMode === 'payment'
                      ? 'Record Payment'
                      : 'Save Ledger Entry'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Ledger Entry Modal */}
      {editingEntry && (
        <EditLedgerEntryModal
          isOpen={!!editingEntry}
          onClose={() => setEditingEntry(null)}
          title={`Edit Ledger Entry · ${selectedLedgerFactory || ''}`}
          ledgerName={selectedLedgerFactory || ''}
          entry={editingEntry}
          onSave={updated => {
            if (selectedLedgerFactory && onUpdateLedgerEntry) {
              onUpdateLedgerEntry(selectedLedgerFactory, editingEntry.id, updated as any);
            }
          }}
        />
      )}

      {/* Ledger Column & Export Studio Modal */}
      {isStudioOpen && activeAccount && (
        <LedgerStudioModal
          isOpen={isStudioOpen}
          onClose={() => setIsStudioOpen(false)}
          ledgerName={selectedLedgerFactory || ''}
          ledgerSubtitle="Authorized Customer Factory Ledger Account"
          columnConfig={colConfig}
          onUpdateColumnConfig={handleUpdateColConfig}
          companyName={companyName}
          activeBalance={activeBalance}
          sampleRows={activeLedgerDetails.entriesWithBalance}
          onExportCSV={cfg => handleExportLedgerCSV(cfg)}
          onExportPDF={(cfg, docCfg) => handleExportLedgerPDF(cfg, docCfg)}
          onExportJPG={(cfg, docCfg) => handleExportLedgerJPG(cfg, docCfg)}
        />
      )}

      {/* Add Custom Ledger Dialog */}
      {customLedgerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
          <div className="w-full max-w-sm bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-serif font-bold text-base text-[var(--text)]">Add Specific Job-Work Ledger</h3>
              <button
                type="button"
                onClick={() => setCustomLedgerModalOpen(false)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <label className="block text-xs font-semibold text-[var(--text-dim)] mb-1">Party / Account Name</label>
            <input
              type="text"
              required
              value={newCustomLedgerName}
              onChange={e => setNewCustomLedgerName(e.target.value)}
              placeholder="e.g. Al-Hamd Fan (Basharat Sb)"
              className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] mb-4"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCustomLedgerModalOpen(false)}
                className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (newCustomLedgerName.trim()) {
                    onAddCustomLedger(newCustomLedgerName.trim());
                    setNewCustomLedgerName('');
                    setCustomLedgerModalOpen(false);
                  }
                }}
                className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer"
              >
                Create Ledger
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cellular SMS Account & Pending Orders Summary Modal */}
      {smsComposer && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-[var(--panel)] border border-sky-500/45 rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3.5 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-sky-500/15 border border-sky-500/35 text-sky-400 shrink-0">
                  <MessageSquare size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-serif font-bold text-base text-[var(--text)] truncate">
                    Cellular SMS Summary
                  </h3>
                  <p className="text-[11px] text-[var(--text-dim)] truncate">
                    {smsComposer.factoryName} · Works offline over SIM network
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSmsComposer(null)}
                className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer shrink-0"
                aria-label="Close SMS composer"
              >
                <X size={14} />
              </button>
            </div>

            {smsComposer.mode !== 'entry' && (
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs">
                <button
                  type="button"
                  onClick={() => handleSwitchSmsMode('account')}
                  className={`py-1.5 px-2.5 rounded-lg font-bold transition cursor-pointer ${
                    smsComposer.mode === 'account'
                      ? 'bg-sky-500 text-black shadow-xs'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Short Account Stats
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchSmsMode('pending_orders')}
                  className={`py-1.5 px-2.5 rounded-lg font-bold transition cursor-pointer ${
                    smsComposer.mode === 'pending_orders'
                      ? 'bg-sky-500 text-black shadow-xs'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  By Pending Orders
                </button>
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-[var(--text-dim)]">
                Recipient Mobile Number (SIM)
              </label>
              <div className="relative">
                <Phone size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="tel"
                  value={smsComposer.phone}
                  onChange={e =>
                    setSmsComposer(prev => (prev ? { ...prev, phone: e.target.value } : null))
                  }
                  placeholder="e.g. 0300-1234567 (leave blank to pick in SMS app)"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg pl-8 pr-3 py-2 text-xs font-mono text-[var(--text)] focus:outline-none focus:border-sky-400"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <label className="font-semibold text-[var(--text-dim)]">SMS Text Preview</label>
                <span className="font-mono text-[10px] text-sky-400 tabular-nums">
                  {smsComposer.message.length} chars · {Math.max(1, Math.ceil(smsComposer.message.length / 160))} SMS
                </span>
              </div>
              <textarea
                rows={7}
                value={smsComposer.message}
                onChange={e =>
                  setSmsComposer(prev => (prev ? { ...prev, message: e.target.value } : null))
                }
                className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3 text-xs font-mono text-[var(--text)] leading-relaxed focus:outline-none focus:border-sky-400 resize-y"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyAccountSms}
                className="px-3 py-2.5 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] flex items-center gap-1.5 transition cursor-pointer shrink-0"
              >
                {smsCopied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                <span>{smsCopied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleLaunchAccountSms}
                className="flex-1 py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-black font-bold text-xs flex items-center justify-center gap-1.5 shadow transition active:scale-95 cursor-pointer"
              >
                {smsLaunched ? <Check size={14} strokeWidth={2.5} /> : <Send size={13} />}
                <span>{smsLaunched ? 'SMS App Opened' : 'Send via Cellular SMS'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
