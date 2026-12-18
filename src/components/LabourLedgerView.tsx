import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Users,
  Plus,
  Trash2,
  Edit2,
  Calendar,
  CheckSquare,
  Sliders,
  Image as ImageIcon,
  Package,
  CheckCircle2,
  Clock,
  AlertCircle,
  Search,
  X,
  Banknote,
  RotateCcw,
  AlertTriangle,
  Wallet,
  Layers,
  Calculator,
  ChevronDown,
  ChevronUp,
  ArrowDown,
  MessageSquare
} from 'lucide-react';
import {
  Worker,
  LabourEntry,
  AppLanguage,
  LedgerColumnConfig,
  ExportDocumentConfig,
  Product,
  Transaction,
  ProductionProjectCostEstimate
} from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, fmtUnitCost, todayISO, downloadCSV, exportTablePDF } from '../utils/helpers';
import { exportTableJPG } from '../utils/exportManager';
import { computeWorkerLedgerDetails, computeBatchLabourMetrics } from '../utils/mathEngine';
import {
  buildLedgerExportTableData,
  getStoredLedgerColumnConfig,
  saveStoredLedgerColumnConfig
} from '../utils/ledgerExportHelper';
import { EditLedgerEntryModal } from './EditLedgerEntryModal';
import { LedgerStudioModal, DEFAULT_LEDGER_COLUMNS } from './LedgerStudioModal';
import { LedgerSmsQuickModal } from './LedgerSmsQuickModal';
import { formatWorkerLabourSmsMessage } from '../utils/smsShare';

interface LabourLedgerViewProps {
  workers: Worker[];
  products?: Product[];
  transactions?: Transaction[];
  productionProjects?: ProductionProjectCostEstimate[];
  language: AppLanguage;
  companyName: string;
  onSaveWorker: (worker: Worker, oldName?: string) => void;
  onDeleteWorker: (name: string) => void;
  onAddLabourEntry: (workerName: string, entry: Omit<LabourEntry, 'id'>) => void;
  onDeleteLabourEntry: (workerName: string, entryId: string) => void;
  onUpdateLabourEntry?: (workerName: string, entryId: string, updatedData: any) => void;
  onBulkAttendance: (
    attendanceMap: Record<string, 'present' | 'half' | 'absent' | 'leave'>,
    date: string,
    batchId?: string
  ) => void;
}

type WageTypeFilter = 'all' | 'daily' | 'piece' | 'both' | 'hourly';
type BalanceFilter = 'all' | 'dues' | 'advance_or_settled' | 'unmarked_today';
type WorkerSortMode = 'dues_desc' | 'name_asc' | 'entries_desc';
type LedgerEntryFilter = 'all' | 'attendance' | 'payment' | 'advance_loan' | 'damage';
type LedgerDateWindow = 'all' | 'today' | '7d' | '30d';
type LabourSectionTab = 'all' | 'batch_costing' | 'workers';
type BatchSortMode = 'cpu_desc' | 'cpu_asc' | 'cost_desc' | 'units_desc' | 'latest';

const BATCH_UNIT_OVERRIDES_STORAGE_KEY = 'falcon_labour_batch_unit_overrides';

const ITEM_COMPONENT_PRESETS = [
  'Swaged Ends & Cotter Hole',
  'Pipe Cutting & Punching',
  'Flange & Collar Welding',
  'Cotter Pin Hole & Deburring',
  'Power Press & Stamping',
  'Full Rod Assembly',
  'Deluxe Clamp & Rings Set',
  'Powder Coating & Buffing'
];

const DAILY_WAGE_COMPONENT_PRESETS = [
  'Day Shift - Production Line',
  'Day Shift - Welding Section',
  'Day Shift - Press & Punching',
  'Day Shift - Assembly Section',
  'Night Shift - General Work',
  'Overtime Duty (Extra Shift)',
  'Factory Maintenance Duty'
];

const QUICK_PAY_PRESETS = [500, 1000, 2000, 5000];

export const LabourLedgerView: React.FC<LabourLedgerViewProps> = ({
  workers,
  products,
  transactions = [],
  productionProjects = [],
  language,
  companyName,
  onSaveWorker,
  onDeleteWorker,
  onAddLabourEntry,
  onDeleteLabourEntry,
  onUpdateLabourEntry,
  onBulkAttendance
}) => {
  const [selectedWorkerName, setSelectedWorkerName] = useState<string | null>(null);
  const [smsModalOpen, setSmsModalOpen] = useState(false);
  const [workerModalMode, setWorkerModalMode] = useState<'add' | 'edit' | null>(null);
  const [editingWorkerOldName, setEditingWorkerOldName] = useState<string | undefined>(undefined);
  const [deleteWorkerTarget, setDeleteWorkerTarget] = useState<Worker | null>(null);
  const [quickPayWorker, setQuickPayWorker] = useState<Worker | null>(null);

  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkDate, setBulkDate] = useState(todayISO());
  const [bulkStatuses, setBulkStatuses] = useState<Record<string, 'present' | 'half' | 'absent' | 'leave'>>({});
  const [bulkSearch, setBulkSearch] = useState('');
  const [bulkBatchId, setBulkBatchId] = useState('');

  // Section Tabs & Production Batch Costing State
  const [sectionTab, setSectionTab] = useState<LabourSectionTab>('all');
  const [batchSearch, setBatchSearch] = useState('');
  const [batchSort, setBatchSort] = useState<BatchSortMode>('cpu_desc');
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);
  const [editingBatchUnitsId, setEditingBatchUnitsId] = useState<string | null>(null);
  const [editingBatchUnitsVal, setEditingBatchUnitsVal] = useState('');
  const [batchUnitOverrides, setBatchUnitOverrides] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(BATCH_UNIT_OVERRIDES_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // Workforce Directory Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [wageTypeFilter, setWageTypeFilter] = useState<WageTypeFilter>('all');
  const [balanceFilter, setBalanceFilter] = useState<BalanceFilter>('all');
  const [batchFilterOnWorkers, setBatchFilterOnWorkers] = useState('');
  const [sortMode, setSortMode] = useState<WorkerSortMode>('dues_desc');

  // Add / Edit Worker Form
  const [wName, setWName] = useState('');
  const [wPhone, setWPhone] = useState('');
  const [wType, setWType] = useState('Welding & Assembly');
  const [wRateType, setWRateType] = useState<'daily' | 'piece' | 'hourly' | 'both'>('daily');
  const [wRate, setWRate] = useState('1500');
  const [workerFormError, setWorkerFormError] = useState('');

  // Quick Pay Form
  const [quickPayKind, setQuickPayKind] = useState<'payment' | 'advance' | 'loan' | 'damage'>('payment');
  const [quickPayAmount, setQuickPayAmount] = useState('');
  const [quickPayDate, setQuickPayDate] = useState(todayISO());
  const [quickPayMethod, setQuickPayMethod] = useState('Cash');
  const [quickPayNote, setQuickPayNote] = useState('');

  // Inside Worker Ledger Filter State
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerKindFilter, setLedgerKindFilter] = useState<LedgerEntryFilter>('all');
  const [ledgerDateWindow, setLedgerDateWindow] = useState<LedgerDateWindow>('all');
  const [ledgerBatchFilter, setLedgerBatchFilter] = useState<string>('all');

  // Single Entry Form (inside Ledger modal)
  const [entryKind, setEntryKind] = useState<'attendance' | 'payment' | 'advance' | 'loan' | 'damage'>('attendance');
  const [entryDate, setEntryDate] = useState(todayISO());
  const [workMode, setWorkMode] = useState<'product' | 'work_type' | 'non_working'>('product');

  // Work By Item / Product fields
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [customProductName, setCustomProductName] = useState<string>('');
  const [itemSize, setItemSize] = useState<string>('18 inch');
  const [itemComponents, setItemComponents] = useState<string>('Swaged Ends & Cotter Hole');
  const [itemUnits, setItemUnits] = useState<string>('');
  const [itemRate, setItemRate] = useState<string>('8.5');
  const [itemBatchId, setItemBatchId] = useState<string>('BATCH-202609-LOT01');

  // Work By Daily Wage fields
  const [selectedWorkType, setSelectedWorkType] = useState<string>('');
  const [customWorkType, setCustomWorkType] = useState<string>('');
  const [workShiftDuty, setWorkShiftDuty] = useState<'full' | 'half' | 'custom'>('full');
  const [workShiftsCount, setWorkShiftsCount] = useState<string>('1');
  const [workWageAmount, setWorkWageAmount] = useState<string>('1600');
  const [wageComponents, setWageComponents] = useState<string>('Day Shift - Production Line');
  const [workBatchId, setWorkBatchId] = useState<string>('');
  const [workOutputUnits, setWorkOutputUnits] = useState<string>('');

  // Non-working fields
  const [nonWorkingStatus, setNonWorkingStatus] = useState<'absent' | 'leave'>('absent');

  // Financial values & notes
  const [entryAmount, setEntryAmount] = useState('');
  const [entryNote, setEntryNote] = useState('');

  // Detailed payment & Studio states
  const [editingEntry, setEditingEntry] = useState<LabourEntry | null>(null);
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [colConfig, setColConfig] = useState<LedgerColumnConfig>(() =>
    getStoredLedgerColumnConfig('labour', DEFAULT_LEDGER_COLUMNS)
  );
  const [showExtendedPaymentFields, setShowExtendedPaymentFields] = useState(false);
  const [entryMethod, setEntryMethod] = useState('Cash');
  const [entryPaidBy, setEntryPaidBy] = useState('');
  const [entryPaidTo, setEntryPaidTo] = useState('');
  const [entryBankName, setEntryBankName] = useState('');
  const [entryAccountNumber, setEntryAccountNumber] = useState('');
  const [entryChequeNo, setEntryChequeNo] = useState('');

  const handleUpdateColConfig = (newCfg: LedgerColumnConfig) => {
    setColConfig(newCfg);
    saveStoredLedgerColumnConfig('labour', newCfg);
  };

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;
  const today = todayISO();

  const currentWorker = useMemo(
    () => (selectedWorkerName ? workers.find(w => w.name === selectedWorkerName) || null : null),
    [workers, selectedWorkerName]
  );

  // Workforce-wide Payroll Analytics
  const workerDetailsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeWorkerLedgerDetails>>();
    for (const w of workers) {
      map.set(w.name, computeWorkerLedgerDetails(w));
    }
    return map;
  }, [workers]);

  const payrollStats = useMemo(() => {
    let totalEarned = 0;
    let totalPaid = 0;
    let netPayable = 0;
    let workersWithDues = 0;
    let totalDailyOrHybrid = 0;
    let totalPieceOnly = 0;
    let markedTodayCount = 0;
    let totalItemPcs = 0;
    let totalDailyShifts = 0;

    for (const w of workers) {
      const d = workerDetailsMap.get(w.name) || computeWorkerLedgerDetails(w);
      totalEarned += d.totalEarned;
      totalPaid += d.totalPaid;
      netPayable += d.netPayable;
      totalItemPcs += d.totalItemPieces;
      totalDailyShifts += d.totalDailyShifts;
      if (d.netPayable > 0) workersWithDues++;
      if (w.rateType === 'piece') totalPieceOnly++;
      else totalDailyOrHybrid++;

      const hasToday = (w.entries || []).some(e => e.kind === 'attendance' && e.date === today);
      if (hasToday) markedTodayCount++;
    }

    return {
      totalWorkers: workers.length,
      totalEarned,
      totalPaid,
      netPayable,
      workersWithDues,
      totalDailyOrHybrid,
      totalPieceOnly,
      markedTodayCount,
      totalItemPcs,
      totalDailyShifts
    };
  }, [workers, workerDetailsMap, today]);

  const getWorkerTodayStatus = (w: Worker): 'present' | 'half' | 'absent' | 'leave' | null => {
    const todays = (w.entries || []).filter(e => e.kind === 'attendance' && e.date === today);
    if (todays.length === 0) return null;
    const latest = todays[todays.length - 1];
    return latest.status || 'present';
  };

  // Production Batch Cost & Cost per Unit Analytics
  const batchMetrics = useMemo(
    () => computeBatchLabourMetrics(workers, transactions, batchUnitOverrides),
    [workers, transactions, batchUnitOverrides]
  );

  const availableBatchSuggestions = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach(t => {
      if (t.batchId && t.batchId.trim()) set.add(t.batchId.trim().toUpperCase());
    });
    workers.forEach(w => {
      (w.entries || []).forEach(e => {
        if (e.batchId && e.batchId.trim()) set.add(e.batchId.trim().toUpperCase());
      });
    });
    productionProjects.forEach(p => {
      if (p.projectName && p.projectName.trim()) {
        // Keep clean batch IDs if present in project id
        if (p.id && p.id.toUpperCase().includes('BATCH')) set.add(p.id.toUpperCase());
      }
    });
    return Array.from(set).sort();
  }, [transactions, workers, productionProjects]);

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    const list = batchMetrics.batches.filter(b => {
      if (!q) return true;
      if (b.batchId.toLowerCase().includes(q)) return true;
      return b.workersBreakdown.some(
        wb => wb.workerName.toLowerCase().includes(q) || wb.workType.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (batchSort === 'cpu_desc') return b.costPerUnit - a.costPerUnit || b.totalLaborCost - a.totalLaborCost;
      if (batchSort === 'cpu_asc') return a.costPerUnit - b.costPerUnit || b.totalLaborCost - a.totalLaborCost;
      if (batchSort === 'cost_desc') return b.totalLaborCost - a.totalLaborCost;
      if (batchSort === 'units_desc') return b.effectiveUnits - a.effectiveUnits;
      return (b.lastActivityDate || '').localeCompare(a.lastActivityDate || '');
    });
  }, [batchMetrics.batches, batchSearch, batchSort]);

  const saveBatchUnitOverride = (batchId: string, units: number | null) => {
    const key = batchId.trim().toUpperCase();
    setBatchUnitOverrides(prev => {
      const next = { ...prev };
      if (!units || units <= 0 || isNaN(units)) {
        delete next[key];
      } else {
        next[key] = Math.round(units);
      }
      try {
        localStorage.setItem(BATCH_UNIT_OVERRIDES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  // Filtered & Sorted Workers
  const filteredWorkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = workers.filter(w => {
      if (wageTypeFilter !== 'all' && w.rateType !== wageTypeFilter) return false;
      const d = workerDetailsMap.get(w.name) || computeWorkerLedgerDetails(w);
      if (balanceFilter === 'dues' && d.netPayable <= 0) return false;
      if (balanceFilter === 'advance_or_settled' && d.netPayable > 0) return false;
      if (balanceFilter === 'unmarked_today' && getWorkerTodayStatus(w) !== null) return false;
      if (batchFilterOnWorkers && !d.batchIds.includes(batchFilterOnWorkers.toUpperCase())) return false;

      if (q) {
        const hay = `${w.name} ${w.workType || ''} ${w.phone || ''} ${d.batchIds.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'dues_desc') {
        const da = workerDetailsMap.get(a.name)?.netPayable || 0;
        const db = workerDetailsMap.get(b.name)?.netPayable || 0;
        return db - da || a.name.localeCompare(b.name);
      }
      if (sortMode === 'entries_desc') {
        return (b.entries?.length || 0) - (a.entries?.length || 0) || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });
  }, [workers, searchQuery, wageTypeFilter, balanceFilter, batchFilterOnWorkers, sortMode, workerDetailsMap, today]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    wageTypeFilter !== 'all' ||
    balanceFilter !== 'all' ||
    batchFilterOnWorkers !== '' ||
    sortMode !== 'dues_desc';

  const resetFilters = () => {
    setSearchQuery('');
    setWageTypeFilter('all');
    setBalanceFilter('all');
    setBatchFilterOnWorkers('');
    setSortMode('dues_desc');
  };

  // Product options for By Item entry
  const productOptions = useMemo(() => {
    const list: Array<{ id: string; name: string; size?: string; defaultRate?: number }> = [];

    if (currentWorker?.pieceRates && currentWorker.pieceRates.length > 0) {
      currentWorker.pieceRates.forEach((pr, idx) => {
        list.push({
          id: `worker-pr-${idx}`,
          name: `${currentWorker.workType || 'Custom Rod Work'} (${pr.size})`,
          size: pr.size,
          defaultRate: pr.rate
        });
      });
    }

    if (products && products.length > 0) {
      products.forEach(p => {
        list.push({
          id: `prod-${p.id}`,
          name: p.name,
          size: p.size || '18 inch',
          defaultRate: p.price > 100 ? 10 : p.price
        });
      });
    }

    const standardProducts = [
      { id: 'f-18', name: 'Ceiling-Fan-Rod-18-Deluxe', size: '18 inch', defaultRate: 8.5 },
      { id: 'f-24', name: 'Ceiling-Fan-Rod-24-Standard', size: '24 inch', defaultRate: 10 },
      { id: 'f-36', name: 'Ceiling-Fan-Rod-36-Industrial', size: '36 inch', defaultRate: 14 },
      { id: 'f-12', name: 'Ceiling-Fan-Rod-12-Heavy', size: '12 inch', defaultRate: 6.5 },
      { id: 'f-48', name: 'Ceiling-Fan-Rod-48-Commercial', size: '48 inch', defaultRate: 18 },
      { id: 'f-60', name: 'Ceiling-Fan-Rod-60-Custom', size: '60 inch', defaultRate: 22 },
      { id: 'f-clamp', name: 'Ceiling Fan Clamp Heavy Duty', size: '1 inch', defaultRate: 7 },
      { id: 'f-rings', name: 'Fan Canopy Rings Set', size: 'Standard', defaultRate: 4 },
      { id: 'f-swaged', name: 'Swaged Safety Cotter Rod', size: '18 inch', defaultRate: 9 },
      { id: 'f-custom', name: '+ Custom Product / Item Name', size: '', defaultRate: 10 }
    ];

    standardProducts.forEach(item => {
      if (!list.some(l => l.name.toLowerCase() === item.name.toLowerCase())) {
        list.push(item);
      }
    });

    return list;
  }, [products, currentWorker]);

  const workTypeOptions = useMemo(() => {
    const types = new Set<string>();
    if (currentWorker?.workType) types.add(currentWorker.workType);
    types.add('Pipe Cutting & Punching');
    types.add('Welding & Assembly');
    types.add('Pipe Threading & Swaging');
    types.add('Flange & Collar Welding');
    types.add('Power Press & Stamping');
    types.add('Deburring & Grinding');
    types.add('Drilling & Hole Punching');
    types.add('Packing & Bundling');
    types.add('Factory General Duty');
    types.add('+ Other / Custom Work');
    return Array.from(types);
  }, [currentWorker?.workType]);

  // Synchronize defaults whenever a worker ledger is opened
  useEffect(() => {
    if (currentWorker) {
      if (currentWorker.rateType === 'piece') {
        setWorkMode('product');
        const firstPiece = currentWorker.pieceRates?.[0];
        if (firstPiece) {
          setSelectedProductId(`worker-pr-0`);
          setCustomProductName(`${currentWorker.workType || 'Rod Work'} (${firstPiece.size})`);
          setItemSize(firstPiece.size || '18 inch');
          setItemRate(String(firstPiece.rate || 10));
        } else {
          setSelectedProductId('f-18');
          setCustomProductName('Ceiling-Fan-Rod-18-Deluxe');
          setItemSize('18 inch');
          setItemRate('8.5');
        }
      } else {
        setWorkMode('work_type');
        setSelectedWorkType(currentWorker.workType || 'Pipe Cutting & Punching');
        setWorkShiftDuty('full');
        setWorkShiftsCount('1');
        setWorkWageAmount(String(currentWorker.rate || 1600));
        setSelectedProductId('f-18');
        setCustomProductName('Ceiling-Fan-Rod-18-Deluxe');
        setItemSize('18 inch');
        setItemRate('8.5');
      }
      setItemUnits('');
      setWorkOutputUnits('');
      setEntryNote('');
      setEntryAmount('');
      setLedgerSearch('');
      setLedgerKindFilter('all');
      setLedgerDateWindow('all');
      setLedgerBatchFilter(batchFilterOnWorkers || 'all');
      if (batchFilterOnWorkers) {
        setItemBatchId(batchFilterOnWorkers);
        setWorkBatchId(batchFilterOnWorkers);
      } else {
        setWorkBatchId(availableBatchSuggestions[0] || '');
      }
    }
  }, [currentWorker?.name]);

  const handleProductSelect = (pId: string) => {
    setSelectedProductId(pId);
    if (pId === 'f-custom') {
      setCustomProductName('');
      return;
    }
    const found = productOptions.find(p => p.id === pId);
    if (found) {
      setCustomProductName(found.name);
      if (found.size) setItemSize(found.size);
      if (found.defaultRate) setItemRate(String(found.defaultRate));
    }
  };

  const getWorkerDues = (w: Worker) => {
    return (workerDetailsMap.get(w.name) || computeWorkerLedgerDetails(w)).netPayable;
  };

  // Add / Edit Worker Modal Helpers
  const openAddWorkerModal = () => {
    setWorkerModalMode('add');
    setEditingWorkerOldName(undefined);
    setWName('');
    setWPhone('');
    setWType('Welding & Assembly');
    setWRateType('daily');
    setWRate('1500');
    setWorkerFormError('');
  };

  const openEditWorkerModal = (w: Worker) => {
    setWorkerModalMode('edit');
    setEditingWorkerOldName(w.name);
    setWName(w.name);
    setWPhone(w.phone || '');
    setWType(w.workType || 'Welding & Assembly');
    setWRateType(w.rateType || 'daily');
    setWRate(String(w.rate || 0));
    setWorkerFormError('');
  };

  const handleWorkerFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = wName.trim();
    if (!trimmedName) {
      setWorkerFormError('Worker name is required.');
      return;
    }
    const duplicate = workers.some(
      w => w.name.toLowerCase() === trimmedName.toLowerCase() && w.name !== editingWorkerOldName
    );
    if (duplicate) {
      setWorkerFormError('A worker with this name already exists.');
      return;
    }

    const existing = editingWorkerOldName
      ? workers.find(w => w.name === editingWorkerOldName)
      : undefined;

    const rateNum = parseFloat(wRate) || 0;
    const savedWorker: Worker = {
      ...(existing || { entries: [] }),
      name: trimmedName,
      phone: wPhone.trim() || undefined,
      workType: wType.trim() || 'Workshop Labour',
      rateType: wRateType,
      rate: rateNum,
      pieceRates:
        existing?.pieceRates && existing.pieceRates.length > 0
          ? existing.pieceRates
          : wRateType === 'piece' || wRateType === 'both'
          ? [{ size: '18 inch', rate: rateNum || 10, rodSize: 'R/18"', guardSize: 'R/18"' }]
          : undefined,
      entries: existing?.entries || []
    };

    onSaveWorker(savedWorker, editingWorkerOldName);
    if (selectedWorkerName && editingWorkerOldName && selectedWorkerName === editingWorkerOldName) {
      setSelectedWorkerName(trimmedName);
    }
    setWorkerModalMode(null);
    setEditingWorkerOldName(undefined);
    setWorkerFormError('');
  };

  // Quick Pay Modal Helpers
  const openQuickPay = (w: Worker) => {
    const dues = getWorkerDues(w);
    setQuickPayWorker(w);
    setQuickPayKind(dues > 0 ? 'payment' : 'advance');
    setQuickPayAmount(dues > 0 ? String(Math.round(dues)) : '');
    setQuickPayDate(todayISO());
    setQuickPayMethod('Cash');
    setQuickPayNote('');
  };

  const handleQuickPaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPayWorker) return;
    const amt = parseFloat(quickPayAmount) || 0;
    if (amt <= 0) return;

    onAddLabourEntry(quickPayWorker.name, {
      date: quickPayDate,
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      kind: quickPayKind,
      debit: amt,
      credit: 0,
      method: quickPayMethod,
      paidTo: quickPayWorker.name,
      note:
        quickPayNote.trim() ||
        (quickPayKind === 'payment'
          ? 'Wage payment'
          : quickPayKind === 'advance'
          ? 'Salary advance'
          : quickPayKind === 'loan'
          ? 'Staff loan'
          : 'Damage deduction')
    });
    setQuickPayWorker(null);
  };

  // Bulk Attendance Helpers
  const bulkEligibleWorkers = useMemo(
    () => workers.filter(w => w.rateType === 'daily' || w.rateType === 'both'),
    [workers]
  );

  const loadBulkStatusesForDate = (targetDate: string) => {
    const map: Record<string, 'present' | 'half' | 'absent' | 'leave'> = {};
    bulkEligibleWorkers.forEach(w => {
      const existing = (w.entries || []).find(
        e =>
          e.kind === 'attendance' &&
          e.date === targetDate &&
          e.workMode !== 'product' &&
          !e.itemName &&
          !e.productName
      );
      map[w.name] = existing?.status || 'present';
    });
    setBulkStatuses(map);
  };

  const handleOpenBulk = () => {
    const d = todayISO();
    setBulkDate(d);
    setBulkSearch('');
    setBulkBatchId('');
    loadBulkStatusesForDate(d);
    setBulkModalOpen(true);
  };

  const handleBulkDateChange = (nextDate: string) => {
    setBulkDate(nextDate);
    loadBulkStatusesForDate(nextDate);
  };

  const bulkSummary = useMemo(() => {
    let present = 0;
    let half = 0;
    let absent = 0;
    let leave = 0;
    let totalWages = 0;

    bulkEligibleWorkers.forEach(w => {
      const st = bulkStatuses[w.name] || 'present';
      if (st === 'present') {
        present++;
        totalWages += Number(w.rate) || 0;
      } else if (st === 'half') {
        half++;
        totalWages += Math.round((Number(w.rate) || 0) / 2);
      } else if (st === 'absent') {
        absent++;
      } else {
        leave++;
      }
    });
    return { present, half, absent, leave, totalWages };
  }, [bulkEligibleWorkers, bulkStatuses]);

  const handleSaveBulk = () => {
    onBulkAttendance(bulkStatuses, bulkDate, bulkBatchId.trim() ? bulkBatchId.trim().toUpperCase() : undefined);
    setBulkModalOpen(false);
  };

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentWorker) return;

    let debit = 0;
    let credit = 0;
    let status: 'present' | 'half' | 'absent' | 'leave' | undefined = undefined;
    let activeWorkType = currentWorker.workType;
    let activeItemName: string | undefined = undefined;
    let activeUnits: number | undefined = undefined;
    let activeRate: number | undefined = undefined;

    if (entryKind === 'attendance') {
      if (workMode === 'product') {
        const u = parseFloat(itemUnits) || 0;
        const r = parseFloat(itemRate) || 0;
        credit = u * r;
        status = 'present';
        activeItemName =
          selectedProductId === 'f-custom'
            ? customProductName.trim() || 'Custom Rod Work'
            : customProductName.trim() ||
              productOptions.find(p => p.id === selectedProductId)?.name ||
              'Production Item';
        activeUnits = u;
        activeRate = r;
      } else if (workMode === 'work_type') {
        const wt =
          selectedWorkType === '+ Other / Custom Work'
            ? customWorkType.trim() || 'Custom Work'
            : selectedWorkType;
        activeWorkType = wt;

        const shifts = parseFloat(workShiftsCount) || (workShiftDuty === 'half' ? 0.5 : 1);
        const dailyRate = parseFloat(workWageAmount) || currentWorker.rate || 1600;
        credit = Math.round(shifts * dailyRate);
        status = workShiftDuty === 'half' ? 'half' : 'present';
        activeUnits = shifts;
        activeRate = dailyRate;
      } else {
        credit = 0;
        status = nonWorkingStatus;
        activeWorkType = undefined as unknown as string;
      }
    } else {
      debit = parseFloat(entryAmount) || 0;
      if (debit <= 0) return;
    }

    const normalizedBatch =
      entryKind === 'attendance'
        ? workMode === 'product'
          ? itemBatchId.trim().toUpperCase() || undefined
          : workMode === 'work_type'
          ? workBatchId.trim().toUpperCase() || undefined
          : undefined
        : undefined;

    const shiftOutputUnits =
      entryKind === 'attendance' && workMode === 'work_type' && parseFloat(workOutputUnits) > 0
        ? parseFloat(workOutputUnits)
        : undefined;

    onAddLabourEntry(currentWorker.name, {
      date: entryDate,
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      kind: entryKind,
      status: entryKind === 'attendance' ? status : undefined,
      workMode: entryKind === 'attendance' ? workMode : undefined,
      itemName: activeItemName,
      productName: activeItemName,
      size: entryKind === 'attendance' && workMode === 'product' ? itemSize : undefined,
      itemComponents:
        entryKind === 'attendance'
          ? workMode === 'product'
            ? itemComponents.trim() || undefined
            : workMode === 'work_type'
            ? wageComponents.trim() || undefined
            : undefined
          : undefined,
      dutyShift: entryKind === 'attendance' && workMode === 'work_type' ? workShiftDuty : undefined,
      shifts:
        entryKind === 'attendance' && workMode === 'work_type'
          ? parseFloat(workShiftsCount) || (workShiftDuty === 'half' ? 0.5 : 1)
          : undefined,
      dailyWageRate:
        entryKind === 'attendance' && workMode === 'work_type'
          ? parseFloat(workWageAmount) || currentWorker.rate
          : undefined,
      units: activeUnits,
      qty: activeUnits,
      rate: activeRate,
      batchId: normalizedBatch,
      outputUnits: shiftOutputUnits,
      note: entryNote.trim() || undefined,
      debit,
      credit,
      workType: entryKind === 'attendance' && workMode !== 'non_working' ? activeWorkType : undefined,
      method: entryKind !== 'attendance' ? entryMethod : undefined,
      paidBy: entryPaidBy.trim() || undefined,
      paidTo: entryPaidTo.trim() || currentWorker.name,
      bankName: entryBankName.trim() || undefined,
      accountNumber: entryAccountNumber.trim() || undefined,
      chequeNo: entryChequeNo.trim() || undefined
    });

    setItemUnits('');
    setWorkOutputUnits('');
    setEntryAmount('');
    setEntryNote('');
    setEntryPaidBy('');
    setEntryPaidTo('');
    setEntryBankName('');
    setEntryAccountNumber('');
    setEntryChequeNo('');
  };

  // Filtered Ledger Entries inside Worker Ledger Modal
  const currentWorkerDetails = useMemo(
    () => (currentWorker ? computeWorkerLedgerDetails(currentWorker) : null),
    [currentWorker]
  );

  const filteredWorkerEntries = useMemo(() => {
    if (!currentWorkerDetails) return [];
    const q = ledgerSearch.trim().toLowerCase();
    const todayMs = new Date(`${today}T00:00:00`).getTime();

    return currentWorkerDetails.entriesWithBalance.filter(e => {
      if (ledgerKindFilter === 'attendance' && e.kind !== 'attendance') return false;
      if (ledgerKindFilter === 'payment' && e.kind !== 'payment') return false;
      if (ledgerKindFilter === 'advance_loan' && e.kind !== 'advance' && e.kind !== 'loan') return false;
      if (ledgerKindFilter === 'damage' && e.kind !== 'damage') return false;
      if (ledgerBatchFilter !== 'all') {
        const b = e.batchId?.trim().toUpperCase() || '';
        if (ledgerBatchFilter === 'unbatched' && b !== '') return false;
        if (ledgerBatchFilter !== 'unbatched' && b !== ledgerBatchFilter) return false;
      }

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
          e.kind,
          e.status,
          e.itemName,
          e.productName,
          e.workType,
          e.itemComponents,
          e.batchId,
          e.note,
          e.method,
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
  }, [currentWorkerDetails, ledgerSearch, ledgerKindFilter, ledgerDateWindow, ledgerBatchFilter, today]);

  // Consolidated All-Workers Payroll Exports
  const handleExportAllPayrollCSV = () => {
    const headers = [
      'Worker Name',
      'Trade / Work Type',
      'Wage Type',
      'Base Rate (Rs)',
      'Present Days',
      'Half Days',
      'Absent / Leave',
      'Item Pcs',
      'Total Wages Earned (Rs)',
      'Total Paid / Advances (Rs)',
      'Net Balance (Rs)',
      'Balance Status'
    ];
    const rows = filteredWorkers.map(w => {
      const d = workerDetailsMap.get(w.name) || computeWorkerLedgerDetails(w);
      return [
        w.name,
        w.workType,
        w.rateType,
        w.rate || 0,
        d.presentDays,
        d.halfDays,
        d.absentDays + d.leaveDays,
        d.totalItemPieces,
        d.totalEarned,
        d.totalPaid,
        Math.abs(d.netPayable),
        d.netPayable > 0 ? 'Payable Dues' : d.netPayable < 0 ? 'Advance' : 'Settled'
      ];
    });
    downloadCSV('Workshop_Payroll_Summary', headers, rows);
  };

  const handleExportAllPayrollPDF = () => {
    const headers = ['Worker', 'Trade', 'Setup', 'Days (P/H)', 'Pcs', 'Earned', 'Paid', 'Net Dues'];
    const rows = filteredWorkers.map(w => {
      const d = workerDetailsMap.get(w.name) || computeWorkerLedgerDetails(w);
      return [
        w.name,
        w.workType,
        w.rateType === 'piece' ? 'By Item' : w.rateType === 'both' ? 'Hybrid' : 'Daily',
        `${d.presentDays}/${d.halfDays}`,
        String(d.totalItemPieces),
        fmt(d.totalEarned),
        fmt(d.totalPaid),
        `${fmt(Math.abs(d.netPayable))} ${d.netPayable > 0 ? '(Due)' : d.netPayable < 0 ? '(Adv)' : ''}`
      ];
    });
    exportTablePDF(
      'Workshop Labour & Payroll Summary',
      headers,
      rows,
      'Workshop_Payroll_Summary',
      'landscape',
      companyName,
      `${filteredWorkers.length} Workers · Wages Earned & Dues Reconciliation`,
      `Net Payable Dues: ${fmt(Math.abs(payrollStats.netPayable))}`
    );
  };

  // Batch Labor Cost & Cost per Unit Exports
  const handleExportBatchCostCSV = () => {
    const headers = [
      'Batch ID',
      'Workers Count',
      'Operations Logged',
      'Piece-Rate Cost (Rs)',
      'Daily-Wage Cost (Rs)',
      'Total Labor Cost (Rs)',
      'Units Produced',
      'Unit Basis',
      'Cost Per Unit (Rs)',
      'Last Activity Date'
    ];
    const rows = filteredBatches.map(b => [
      b.batchId,
      b.workerCount,
      b.entryCount,
      b.pieceLaborCost,
      b.dailyLaborCost,
      b.totalLaborCost,
      b.effectiveUnits,
      b.unitSource === 'override'
        ? 'Supervisor Override'
        : b.unitSource === 'order'
        ? 'Order Output'
        : b.unitSource === 'logged'
        ? 'Logged Pcs'
        : 'Unassigned',
      b.effectiveUnits > 0 ? Number(b.costPerUnit.toFixed(2)) : 0,
      b.lastActivityDate || ''
    ]);
    downloadCSV('Batch_Labor_Cost_Per_Unit', headers, rows);
  };

  const handleExportBatchCostPDF = () => {
    const headers = [
      'Batch / Lot ID',
      'Workers',
      'Piece Cost',
      'Daily Cost',
      'Total Labor Cost',
      'Units',
      'Cost / Unit'
    ];
    const rows = filteredBatches.map(b => [
      b.batchId,
      `${b.workerCount} (${b.entryCount} ops)`,
      fmt(b.pieceLaborCost),
      fmt(b.dailyLaborCost),
      fmt(b.totalLaborCost),
      b.effectiveUnits > 0 ? `${b.effectiveUnits.toLocaleString()} pcs` : 'Set units',
      b.effectiveUnits > 0 ? fmtUnitCost(b.costPerUnit) : 'N/A'
    ]);
    exportTablePDF(
      'Production Batch Labor Cost & Cost per Unit',
      headers,
      rows,
      'Batch_Labor_Cost_Per_Unit',
      'landscape',
      companyName,
      `${filteredBatches.length} Production Batches · Automatic Labor Allocation`,
      `Weighted Avg Cost/Unit: ${fmtUnitCost(batchMetrics.overallCostPerUnit)} (${fmt(batchMetrics.totalBatchLaborCost)} / ${batchMetrics.totalBatchUnits.toLocaleString()} units)`
    );
  };

  // Individual Worker Exports (now using cumulative entriesWithBalance!)
  const buildCurrentWorkerExportRows = () => {
    if (!currentWorker || !currentWorkerDetails) return [];
    return currentWorkerDetails.entriesWithBalance.map(e => ({
      ...e,
      desc:
        e.note ||
        (e.itemName
          ? `[By Item] ${e.itemName}${e.itemComponents ? ` - ${e.itemComponents}` : ''} (${e.size || ''}) · ${
              e.units || e.qty || ''
            } pcs @ ${fmt(e.rate || 0)}`
          : e.workType && e.kind === 'attendance'
          ? `[By Daily Wage] ${e.workType}${e.itemComponents ? ` - ${e.itemComponents}` : ''} (${
              e.dutyShift === 'half' ? 'Half Day' : `${e.shifts || 1} Shift(s)`
            })`
          : e.status === 'absent' || e.status === 'leave'
          ? `Attendance: ${e.status.toUpperCase()}`
          : e.kind),
      itemName: e.itemName || e.productName,
      stockName: e.itemName || e.productName,
      itemComponents: e.itemComponents,
      dutyShift: e.dutyShift,
      shifts: e.shifts,
      dailyWageRate: e.dailyWageRate,
      qty: e.units || e.qty,
      runningBalance: e.runningBalance
    }));
  };

  const handleExportCSV = (cfg?: LedgerColumnConfig) => {
    if (!currentWorker) return;
    const activeCfg = cfg || colConfig;
    const tableData = buildLedgerExportTableData(buildCurrentWorkerExportRows(), activeCfg);
    downloadCSV(`${currentWorker.name}_Labour_Ledger`, tableData.headers, tableData.rows);
  };

  const handleExportPDF = (cfg?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    if (!currentWorker) return;
    const activeCfg = cfg || colConfig;
    const tableData = buildLedgerExportTableData(buildCurrentWorkerExportRows(), activeCfg);
    exportTablePDF(
      `${currentWorker.name} — Labour Ledger`,
      tableData.headers,
      tableData.rows,
      `${currentWorker.name}_Labour_Ledger`,
      exportDocConfig?.orientation || 'landscape',
      companyName,
      exportDocConfig?.subtitle || `${currentWorker.workType} · Wages Account`,
      exportDocConfig?.customNote || `Net Dues: ${fmt(getWorkerDues(currentWorker))}`,
      exportDocConfig
    );
  };

  const handleExportJPG = (cfg?: LedgerColumnConfig, exportDocConfig?: Partial<ExportDocumentConfig>) => {
    if (!currentWorker) return;
    const activeCfg = cfg || colConfig;
    const tableData = buildLedgerExportTableData(buildCurrentWorkerExportRows(), activeCfg);
    exportTableJPG(
      `${currentWorker.name} — Labour Ledger`,
      tableData.headers,
      tableData.rows,
      `${currentWorker.name}_Labour_Ledger`,
      companyName,
      exportDocConfig?.subtitle || `${currentWorker.workType} · Wages Account`,
      exportDocConfig?.customNote || `Net Dues: ${fmt(getWorkerDues(currentWorker))}`,
      exportDocConfig
    );
  };

  return (
    <div className="space-y-5 max-w-full overflow-x-hidden break-words">
      {/* Shared Batch Autocomplete Suggestions */}
      <datalist id="labour-batch-suggestions">
        {availableBatchSuggestions.map(b => (
          <option key={b} value={b} />
        ))}
      </datalist>

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-3">
        <div>
          <h2 className="font-serif font-black text-xl text-[var(--text)]">{t('labourledger_title')}</h2>
          <p className="text-xs text-[var(--text-dim)]">{t('labourledger_sub')}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap font-mono">
          {/* Interactive View Switcher */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
            <button
              type="button"
              onClick={() => setSectionTab('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                sectionTab === 'all'
                  ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs border border-[var(--steel-line)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setSectionTab('batch_costing')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                sectionTab === 'batch_costing'
                  ? 'bg-[var(--panel)] text-amber-700 dark:text-[var(--yellow)] shadow-xs border border-[var(--steel-line)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Cost / Unit ({batchMetrics.totalBatches})
            </button>
            <button
              type="button"
              onClick={() => setSectionTab('workers')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                sectionTab === 'workers'
                  ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs border border-[var(--steel-line)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Workers ({workers.length})
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportAllPayrollCSV}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
            title="Export consolidated payroll summary as CSV"
          >
            Payroll CSV
          </button>
          <button
            type="button"
            onClick={handleExportAllPayrollPDF}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer whitespace-nowrap shrink-0"
            title="Export consolidated payroll summary as PDF"
          >
            Payroll PDF
          </button>
          <button
            type="button"
            onClick={handleOpenBulk}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs font-bold text-amber-700 dark:text-[var(--yellow)] hover:bg-amber-500/20 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <CheckSquare size={14} />
            <span>{t('mark_attendance')}</span>
          </button>
          <button
            type="button"
            onClick={openAddWorkerModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase shadow hover:bg-amber-400 transition active:scale-95 font-sans cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={14} />
            <span>{t('add_worker')}</span>
          </button>
        </div>
      </div>

      {/* 4 Interactive Payroll KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono">
        <button
          type="button"
          onClick={resetFilters}
          className="text-left p-4 rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] hover:border-[var(--yellow)]/50 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Workforce</span>
            <Users size={13} className="text-amber-700 dark:text-amber-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-[var(--text)] mt-1 tabular-nums">
            {payrollStats.totalWorkers} workers
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {payrollStats.markedTodayCount}/{payrollStats.totalWorkers} marked today · {payrollStats.totalPieceOnly} piece-rate
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSectionTab(sectionTab === 'batch_costing' ? 'all' : 'batch_costing')}
          className="text-left p-4 rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] hover:border-[var(--yellow)]/50 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Total Wages &amp; Batch Avg</span>
            <Calculator size={13} className="text-sky-700 dark:text-sky-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-[var(--text)] mt-1 tabular-nums">
            {fmt(payrollStats.totalEarned)}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            Avg Batch CPU:{' '}
            <span className="font-bold text-amber-700 dark:text-[var(--yellow)]">
              {batchMetrics.totalBatchUnits > 0 ? `${fmtUnitCost(batchMetrics.overallCostPerUnit)}/u` : '—'}
            </span>{' '}
            · {batchMetrics.totalBatches} lots
          </div>
        </button>

        <div className="p-4 rounded-xl border border-[var(--steel-line)] bg-[var(--panel)]">
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Wages &amp; Advances Paid</span>
            <Banknote size={13} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {fmt(payrollStats.totalPaid)}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
            Cumulative disbursements
          </div>
        </div>

        <button
          type="button"
          onClick={() => setBalanceFilter(balanceFilter === 'dues' ? 'all' : 'dues')}
          className={`text-left p-4 rounded-xl border transition cursor-pointer ${
            balanceFilter === 'dues'
              ? 'bg-red-500/10 border-red-500/60 shadow-sm'
              : 'bg-[var(--panel)] border-[var(--steel-line)] hover:border-red-500/40'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-dim)] font-bold">
            <span>Net Payable Dues</span>
            <Wallet size={13} className="text-red-700 dark:text-red-400 shrink-0" />
          </div>
          <div
            className={`text-xl font-bold mt-1 tabular-nums ${
              payrollStats.netPayable > 0
                ? 'text-red-700 dark:text-red-400'
                : payrollStats.netPayable < 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-[var(--text)]'
            }`}
          >
            {fmt(Math.abs(payrollStats.netPayable))}
          </div>
          <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
            {payrollStats.netPayable > 0
              ? `${payrollStats.workersWithDues} workers owed dues`
              : payrollStats.netPayable < 0
              ? 'Net advance credit with staff'
              : 'All accounts settled'}
          </div>
        </button>
      </div>

      {/* SECTION: Production Batch Cost per Unit Calculator */}
      {(sectionTab === 'all' || sectionTab === 'batch_costing') && (
        <section className="rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] overflow-hidden font-mono">
          <div className="p-4 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Layers size={15} className="text-amber-700 dark:text-[var(--yellow)] shrink-0" />
                <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  Batch Labor Cost &amp; Cost per Unit
                </h3>
              </div>
              <p className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                Automatic calculation across piece-rate &amp; daily-wage shifts tagged to each production batch
                {batchMetrics.unbatchedEntryCount > 0
                  ? ` · ${fmt(batchMetrics.unbatchedLaborCost)} unbatched (${batchMetrics.unbatchedEntryCount} entries)`
                  : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[170px]">
                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="text"
                  value={batchSearch}
                  onChange={e => setBatchSearch(e.target.value)}
                  placeholder="Search batch or worker..."
                  className="w-full pl-7 pr-7 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
                {batchSearch && (
                  <button
                    type="button"
                    onClick={() => setBatchSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                    aria-label="Clear batch search"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <select
                value={batchSort}
                onChange={e => setBatchSort(e.target.value as BatchSortMode)}
                aria-label="Sort production batches"
                className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                <option value="cpu_desc">Highest Cost/Unit</option>
                <option value="cpu_asc">Lowest Cost/Unit</option>
                <option value="cost_desc">Highest Total Labor Cost</option>
                <option value="units_desc">Most Units Produced</option>
                <option value="latest">Latest Activity</option>
              </select>

              <button
                type="button"
                onClick={handleExportBatchCostCSV}
                disabled={filteredBatches.length === 0}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                Batch CSV
              </button>
              <button
                type="button"
                onClick={handleExportBatchCostPDF}
                disabled={filteredBatches.length === 0}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                Batch PDF
              </button>
            </div>
          </div>

          {/* Summary Totals Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--steel-line)] bg-[var(--panel-raised)] border-b border-[var(--steel-line)] text-xs tabular-nums">
            <div className="px-4 py-2.5">
              <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Costed Batches</div>
              <div className="text-sm font-bold text-[var(--text)] mt-0.5">{batchMetrics.totalBatches} lots</div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Total Batch Labor</div>
              <div className="text-sm font-bold text-red-700 dark:text-red-400 mt-0.5">
                {fmt(batchMetrics.totalBatchLaborCost)}
              </div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Total Output Units</div>
              <div className="text-sm font-bold text-[var(--text)] mt-0.5">
                {batchMetrics.totalBatchUnits.toLocaleString()} pcs
              </div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Weighted Cost / Unit</div>
              <div className="text-sm font-bold text-amber-700 dark:text-[var(--yellow)] mt-0.5">
                {batchMetrics.totalBatchUnits > 0 ? `${fmtUnitCost(batchMetrics.overallCostPerUnit)} / unit` : '—'}
              </div>
            </div>
          </div>

          {filteredBatches.length === 0 ? (
            <div className="text-center py-8 px-4 text-xs text-[var(--text-dim)] space-y-2">
              <div>
                {batchMetrics.batches.length === 0
                  ? 'No production batch labor entries recorded yet. Tag a Batch / Lot ID when logging By Item, Daily Wage, or Bulk Attendance entries to calculate automatic Cost per Unit.'
                  : 'No batches match the active search query.'}
              </div>
              {batchSearch && (
                <button
                  type="button"
                  onClick={() => setBatchSearch('')}
                  className="px-3 py-1 rounded-lg border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer text-xs"
                >
                  Clear Search
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto p-2 sm:p-0 ledger-card-shell">
              <table className="w-full text-left text-xs border-collapse sm:min-w-[780px] ledger-responsive-table">
                <thead className="bg-[var(--panel-raised)]/60 text-[var(--text-dim)] uppercase text-[10px] border-b border-[var(--steel-line)]">
                  <tr>
                    <th className="py-2.5 px-4">Production Batch</th>
                    <th className="py-2.5 px-3 text-right">Piece Labor</th>
                    <th className="py-2.5 px-3 text-right">Daily Wage</th>
                    <th className="py-2.5 px-3 text-right">Total Labor Cost</th>
                    <th className="py-2.5 px-3 text-right">Batch Units</th>
                    <th className="py-2.5 px-3 text-right">Cost / Unit</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--steel-line)]">
                  {filteredBatches.map(b => {
                    const isExpanded = expandedBatchId === b.batchId;
                    const isEditingUnits = editingBatchUnitsId === b.batchId;

                    return (
                      <React.Fragment key={b.batchId}>
                        <tr className="hover:bg-[var(--panel-raised)]/40 transition">
                          <td className="py-2.5 px-4" data-card-role="primary" data-label="Batch">
                            <button
                              type="button"
                              onClick={() => setExpandedBatchId(isExpanded ? null : b.batchId)}
                              className="text-left group cursor-pointer w-full sm:w-auto"
                            >
                              <div className="font-bold text-[var(--text)] group-hover:text-amber-700 dark:group-hover:text-[var(--yellow)] flex items-center justify-between sm:justify-start gap-1.5">
                                <span>{b.batchId}</span>
                                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                              </div>
                              <div className="text-[10px] text-[var(--text-dim)] tabular-nums mt-0.5">
                                {b.workerCount} worker{b.workerCount !== 1 ? 's' : ''} · {b.entryCount} log
                                {b.entryCount !== 1 ? 's' : ''}
                                {b.lastActivityDate ? ` · ${b.lastActivityDate}` : ''}
                              </div>
                            </button>
                          </td>

                          <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-dim)]" data-label="Piece Labor" data-card-role="metric">
                            <span>{b.pieceLaborCost > 0 ? fmt(b.pieceLaborCost) : '—'}</span>
                          </td>

                          <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-dim)]" data-label="Daily Wage" data-card-role="metric">
                            <span>{b.dailyLaborCost > 0 ? fmt(b.dailyLaborCost) : '—'}</span>
                          </td>

                          <td className="py-2.5 px-3 text-right font-bold text-red-700 dark:text-red-400 tabular-nums" data-label="Total Labor" data-card-role="metric">
                            <span>{fmt(b.totalLaborCost)}</span>
                          </td>

                          <td className="py-2.5 px-3 text-right tabular-nums" data-label="Batch Units" data-card-role="metric">
                            {isEditingUnits ? (
                              <form
                                onSubmit={ev => {
                                  ev.preventDefault();
                                  const num = parseFloat(editingBatchUnitsVal);
                                  saveBatchUnitOverride(b.batchId, isNaN(num) ? null : num);
                                  setEditingBatchUnitsId(null);
                                }}
                                className="inline-flex items-center justify-end gap-1"
                              >
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  autoFocus
                                  value={editingBatchUnitsVal}
                                  onChange={ev => setEditingBatchUnitsVal(ev.target.value)}
                                  className="w-20 px-2 py-0.5 rounded bg-[var(--panel-raised)] border border-[var(--yellow)] text-xs text-right text-[var(--text)] tabular-nums"
                                />
                                <button
                                  type="submit"
                                  className="px-2 py-0.5 rounded bg-[var(--yellow)] text-black text-[10px] font-bold cursor-pointer"
                                >
                                  Set
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingBatchUnitsId(null)}
                                  className="p-0.5 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                                >
                                  <X size={12} />
                                </button>
                              </form>
                            ) : (
                              <div className="inline-flex flex-col items-end">
                                <div className="flex items-center gap-1">
                                  <span className="font-semibold text-[var(--text)]">
                                    {b.effectiveUnits > 0 ? `${b.effectiveUnits.toLocaleString()} pcs` : 'No units'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingBatchUnitsId(b.batchId);
                                      setEditingBatchUnitsVal(
                                        b.effectiveUnits > 0 ? String(b.effectiveUnits) : ''
                                      );
                                    }}
                                    className="p-1 rounded text-[var(--text-dim)] hover:text-amber-700 dark:hover:text-[var(--yellow)] cursor-pointer"
                                    title="Edit batch output units for Cost/Unit"
                                    aria-label={`Edit output units for ${b.batchId}`}
                                  >
                                    <Edit2 size={11} />
                                  </button>
                                </div>
                                <div className="text-[10px] text-[var(--text-dim)]">
                                  {b.unitSource === 'override'
                                    ? 'Manual qty'
                                    : b.unitSource === 'order'
                                    ? 'Order qty'
                                    : b.unitSource === 'logged'
                                    ? 'Piece logs'
                                    : 'Set qty to compute'}
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right tabular-nums" data-label="Cost / Unit" data-card-role="metric">
                            {b.effectiveUnits > 0 ? (
                              <div>
                                <div className="font-bold text-sm text-amber-700 dark:text-[var(--yellow)]">
                                  {fmtUnitCost(b.costPerUnit)}
                                </div>
                                <div className="text-[10px] text-[var(--text-dim)]">
                                  per unit
                                  {b.laborShareOfRevenuePct > 0
                                    ? ` · ${b.laborShareOfRevenuePct.toFixed(1)}% rev`
                                    : ''}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px] text-[var(--text-dim)]">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-4 text-right whitespace-nowrap" data-label="Actions" data-card-role="actions">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setExpandedBatchId(isExpanded ? null : b.batchId)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px] font-semibold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer whitespace-nowrap"
                              >
                                {isExpanded ? 'Hide' : 'Breakdown'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setBatchFilterOnWorkers(prev => (prev === b.batchId ? '' : b.batchId));
                                  setSectionTab('all');
                                }}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                                  batchFilterOnWorkers === b.batchId
                                    ? 'bg-[var(--yellow)] text-black border-[var(--yellow)]'
                                    : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                                }`}
                              >
                                Crew
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-[var(--panel-raised)]/50 ledger-expanded-row">
                            <td colSpan={7} className="p-4 border-t border-[var(--steel-line)]">
                              <div className="space-y-3">
                                {/* Formula & Unit Source Bar */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--steel-line)] text-[11px] tabular-nums">
                                  <div className="text-[var(--text)]">
                                    Formula: <strong>{fmt(b.totalLaborCost)}</strong> total labor ÷{' '}
                                    <strong>{b.effectiveUnits.toLocaleString()}</strong> batch units ={' '}
                                    <strong className="text-amber-700 dark:text-[var(--yellow)]">
                                      {b.effectiveUnits > 0 ? `${fmtUnitCost(b.costPerUnit)} / unit` : 'Set units'}
                                    </strong>
                                    {b.effectiveUnits > 0 && (
                                      <span className="text-[var(--text-dim)]">
                                        {' '}
                                        (Piece: {fmtUnitCost(b.pieceCostPerUnit)} + Daily:{' '}
                                        {fmtUnitCost(b.dailyCostPerUnit)})
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-2 flex-wrap">
                                    {b.loggedUnits > 0 && b.unitSource !== 'logged' && (
                                      <button
                                        type="button"
                                        onClick={() => saveBatchUnitOverride(b.batchId, b.loggedUnits)}
                                        className="px-2 py-0.5 rounded border border-[var(--steel-line)] bg-[var(--panel)] text-[10px] text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer"
                                      >
                                        Use Piece Pcs ({b.loggedUnits.toLocaleString()})
                                      </button>
                                    )}
                                    {b.unitSource === 'override' && (
                                      <button
                                        type="button"
                                        onClick={() => saveBatchUnitOverride(b.batchId, null)}
                                        className="px-2 py-0.5 rounded border border-[var(--steel-line)] bg-[var(--panel)] text-[10px] text-amber-700 dark:text-[var(--yellow)] hover:border-[var(--yellow)] cursor-pointer"
                                      >
                                        Reset Auto Units
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Worker Cost Contribution Grid */}
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                  <div>
                                    <div className="text-[10px] uppercase font-bold text-[var(--text-dim)] mb-1.5">
                                      Worker Cost Allocation
                                    </div>
                                    <div className="divide-y divide-[var(--steel-line)] border border-[var(--steel-line)] rounded-lg bg-[var(--panel)]">
                                      {b.workersBreakdown.map(wb => (
                                        <div
                                          key={wb.workerName}
                                          className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                                        >
                                          <div className="min-w-0 flex-1">
                                            <div className="flex items-center justify-between gap-2">
                                              <button
                                                type="button"
                                                onClick={() => setSelectedWorkerName(wb.workerName)}
                                                className="font-semibold text-[var(--text)] hover:text-amber-700 dark:hover:text-[var(--yellow)] truncate cursor-pointer text-left"
                                              >
                                                {wb.workerName}
                                              </button>
                                              <span className="font-bold text-[var(--text)] tabular-nums shrink-0">
                                                {fmt(wb.cost)}
                                              </span>
                                            </div>
                                            <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                                              <span>
                                                {wb.workType} ·{' '}
                                                {wb.units > 0
                                                  ? `${wb.units} pcs`
                                                  : `${wb.shifts} shift${wb.shifts !== 1 ? 's' : ''}`}
                                              </span>
                                              <span>
                                                {wb.sharePct.toFixed(1)}% share
                                                {b.effectiveUnits > 0 ? ` · ${fmtUnitCost(wb.costPerUnit)}/u` : ''}
                                              </span>
                                            </div>
                                            <div className="mt-1 h-1 rounded bg-[var(--panel-raised)] overflow-hidden">
                                              <div
                                                className="h-full bg-amber-500"
                                                style={{ width: `${Math.min(100, Math.max(4, wb.sharePct))}%` }}
                                              />
                                            </div>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>

                                  <div>
                                    <div className="text-[10px] uppercase font-bold text-[var(--text-dim)] mb-1.5">
                                      Logged Operations ({b.operationsBreakdown.length})
                                    </div>
                                    <div className="max-h-44 overflow-y-auto divide-y divide-[var(--steel-line)] border border-[var(--steel-line)] rounded-lg bg-[var(--panel)]">
                                      {b.operationsBreakdown.map(op => (
                                        <div
                                          key={op.id}
                                          className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] tabular-nums"
                                        >
                                          <div className="min-w-0">
                                            <div className="font-semibold text-[var(--text)] truncate">
                                              {op.operation}
                                            </div>
                                            <div className="text-[10px] text-[var(--text-dim)]">
                                              {op.date} · {op.workerName} ·{' '}
                                              {op.mode === 'piece' ? `${op.units} pcs` : `${op.shifts} shift(s)`}
                                            </div>
                                          </div>
                                          <div className="font-bold text-red-700 dark:text-red-400 shrink-0">
                                            {fmt(op.cost)}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Search, Filter & Sort Toolbar */}
      {(sectionTab === 'all' || sectionTab === 'workers') && (
        <>
          <div className="p-3 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] flex flex-wrap items-center gap-2 font-mono">
            <div className="relative flex-1 min-w-0 w-full sm:min-w-[200px]">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search worker name, trade, phone, or batch..."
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

            {availableBatchSuggestions.length > 0 && (
              <select
                value={batchFilterOnWorkers}
                onChange={e => setBatchFilterOnWorkers(e.target.value)}
                aria-label="Filter workers by batch"
                className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                <option value="">All Batches</option>
                {availableBatchSuggestions.map(b => (
                  <option key={b} value={b}>
                    Batch: {b}
                  </option>
                ))}
              </select>
            )}

            <select
              value={wageTypeFilter}
              onChange={e => setWageTypeFilter(e.target.value as WageTypeFilter)}
              aria-label="Filter by wage type"
              className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
            >
              <option value="all">All Wage Types</option>
              <option value="daily">By Daily Wage</option>
              <option value="piece">By Item / Piece Rate</option>
              <option value="both">Both (Item &amp; Daily)</option>
              <option value="hourly">Hourly</option>
            </select>

            <select
              value={balanceFilter}
              onChange={e => setBalanceFilter(e.target.value as BalanceFilter)}
              aria-label="Filter by balance or today status"
              className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
            >
              <option value="all">All Balances ({workers.length})</option>
              <option value="dues">Dues Owed ({payrollStats.workersWithDues})</option>
              <option value="advance_or_settled">Advance / Settled</option>
              <option value="unmarked_today">Unmarked Today</option>
            </select>

            <select
              value={sortMode}
              onChange={e => setSortMode(e.target.value as WorkerSortMode)}
              aria-label="Sort workers"
              className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
            >
              <option value="dues_desc">Highest Dues First</option>
              <option value="name_asc">Name (A–Z)</option>
              <option value="entries_desc">Most Activity</option>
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

      {/* Workers Grid */}
      {filteredWorkers.length === 0 ? (
        <div className="text-center py-12 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl text-xs text-[var(--text-dim)] space-y-2.5 font-mono">
          <div>
            {workers.length === 0
              ? 'No workshop workers added yet. Add your first worker to start tracking attendance and wages.'
              : 'No workers match the active search or filters.'}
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
              onClick={openAddWorkerModal}
              className="px-4 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase cursor-pointer"
            >
              + Add First Worker
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredWorkers.map(w => {
            const details = workerDetailsMap.get(w.name) || computeWorkerLedgerDetails(w);
            const dues = details.netPayable;
            const isOwed = dues > 0;
            const isAdvance = dues < 0;
            const todayStatus = getWorkerTodayStatus(w);

            return (
              <div
                key={w.name}
                className="bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)]/70 rounded-xl p-4 flex flex-col justify-between gap-3 shadow-sm transition group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center text-amber-700 dark:text-[var(--yellow)] shrink-0">
                      <Users size={16} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold text-sm text-[var(--text)] truncate" title={w.name}>
                        {w.name}
                      </h4>
                      <div className="text-[11px] text-[var(--text-dim)] font-mono truncate">
                        {w.workType}
                        {w.phone ? ` · ${w.phone}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditWorkerModal(w)}
                      className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
                      title="Edit Worker Details"
                      aria-label={`Edit ${w.name}`}
                    >
                      <Edit2 size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteWorkerTarget(w)}
                      className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-red-600 dark:hover:text-red-400 transition cursor-pointer"
                      title="Delete Worker"
                      aria-label={`Delete ${w.name}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {/* Clean Unboxed Metadata */}
                <div className="text-xs font-mono space-y-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[var(--text-dim)]">
                    <span className="font-semibold text-amber-700 dark:text-[var(--yellow)]">
                      {w.rateType === 'piece'
                        ? 'By Item'
                        : w.rateType === 'daily'
                        ? 'By Daily Wage'
                        : w.rateType === 'both'
                        ? 'Item & Daily'
                        : w.rateType}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {w.rate ? `${fmt(w.rate)}${w.rateType === 'piece' ? '/pc' : '/day'}` : 'Piece-rate'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        todayStatus === 'present'
                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                          : todayStatus === 'half'
                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                          : todayStatus === 'absent' || todayStatus === 'leave'
                          ? 'text-red-700 dark:text-red-400 font-semibold'
                          : 'text-[var(--text-dim)]'
                      }
                    >
                      {todayStatus
                        ? `Today: ${todayStatus === 'half' ? 'Half Day' : todayStatus.charAt(0).toUpperCase() + todayStatus.slice(1)}`
                        : 'Today: Unmarked'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)] tabular-nums">
                    {details.presentDays}P / {details.halfDays}H days · {details.totalItemPieces.toLocaleString()} pcs · {w.entries.length} entries
                    {details.avgCostPerPiece > 0 ? ` · ${fmtUnitCost(details.avgCostPerPiece)}/pc` : ''}
                  </div>
                  {details.batchIds.length > 0 && (
                    <div className="text-[10px] text-[var(--text-dim)] truncate">
                      Batches: {details.batchIds.join(', ')}
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-[var(--steel-line)] flex items-center justify-between gap-2 font-mono">
                  <div className="text-xs tabular-nums min-w-0">
                    <span
                      className={`font-bold ${
                        isOwed
                          ? 'text-red-700 dark:text-red-400'
                          : isAdvance
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-[var(--text-dim)]'
                      }`}
                    >
                      {fmt(Math.abs(dues))}
                    </span>{' '}
                    <span className="text-[10px] text-[var(--text-dim)]">
                      {isOwed ? 'Dues' : isAdvance ? 'Advance' : 'Settled'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openQuickPay(w)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Pay
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedWorkerName(w.name)}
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
        </>
      )}

      {/* Add / Edit Worker Modal */}
      {workerModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-sm max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                {workerModalMode === 'edit' ? `Edit Worker · ${editingWorkerOldName}` : t('add_worker')}
              </h3>
              <button
                type="button"
                onClick={() => setWorkerModalMode(null)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                aria-label="Close modal"
              >
                <X size={15} />
              </button>
            </div>
            <form onSubmit={handleWorkerFormSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">
                  {t('labour_name')} <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={wName}
                  onChange={e => {
                    setWName(e.target.value);
                    if (workerFormError) setWorkerFormError('');
                  }}
                  placeholder="e.g. Muhammad Rafiq"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
                {workerFormError && (
                  <div className="text-[11px] text-red-700 dark:text-red-400 mt-1 font-sans">
                    {workerFormError}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">{t('work_type')}</label>
                  <input
                    type="text"
                    value={wType}
                    onChange={e => setWType(e.target.value)}
                    placeholder="e.g. Welding, Assembly"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">Phone (Optional)</label>
                  <input
                    type="text"
                    value={wPhone}
                    onChange={e => setWPhone(e.target.value)}
                    placeholder="0300-1234567"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">Wage Setup</label>
                  <select
                    value={wRateType}
                    onChange={e => setWRateType(e.target.value as 'daily' | 'piece' | 'hourly' | 'both')}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-2 text-xs text-[var(--text)]"
                  >
                    <option value="daily">By Daily Wage</option>
                    <option value="piece">By Item / Product</option>
                    <option value="both">By Item &amp; Daily Wage</option>
                    <option value="hourly">Hourly Rate</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-dim)] uppercase mb-1">
                    {wRateType === 'piece' ? 'Item Rate (Rs/pc)' : 'Daily Rate (Rs)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={wRate}
                    onChange={e => setWRate(e.target.value)}
                    placeholder="1500"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] tabular-nums"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWorkerModalMode(null)}
                  className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer whitespace-nowrap"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase shadow hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                >
                  {workerModalMode === 'edit' ? 'Save Changes' : t('add')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Pay / Advance Modal */}
      {quickPayWorker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-md bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl space-y-3 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  Quick Wage Disbursement
                </h3>
                <p className="text-xs text-[var(--text-dim)]">
                  Worker: <strong className="text-[var(--text)]">{quickPayWorker.name}</strong> ·{' '}
                  {getWorkerDues(quickPayWorker) > 0 ? (
                    <span className="text-red-700 dark:text-red-400 font-bold tabular-nums">
                      Dues: {fmt(getWorkerDues(quickPayWorker))}
                    </span>
                  ) : (
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold tabular-nums">
                      Balance: {fmt(Math.abs(getWorkerDues(quickPayWorker)))}
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickPayWorker(null)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleQuickPaySubmit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Entry Type</label>
                  <select
                    value={quickPayKind}
                    onChange={e => setQuickPayKind(e.target.value as 'payment' | 'advance' | 'loan' | 'damage')}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)]"
                  >
                    <option value="payment">Wages Payment</option>
                    <option value="advance">Advance Given</option>
                    <option value="loan">Staff Loan</option>
                    <option value="damage">Damage Deduction</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Date</label>
                  <input
                    type="date"
                    value={quickPayDate}
                    onChange={e => setQuickPayDate(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] text-[var(--text-dim)] uppercase">Amount (Rs)</label>
                  {getWorkerDues(quickPayWorker) > 0 && (
                    <button
                      type="button"
                      onClick={() => setQuickPayAmount(String(Math.round(getWorkerDues(quickPayWorker))))}
                      className="text-[10px] text-amber-700 dark:text-[var(--yellow)] font-bold hover:underline cursor-pointer"
                    >
                      Settle Full Dues ({fmt(getWorkerDues(quickPayWorker))})
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={quickPayAmount}
                  onChange={e => setQuickPayAmount(e.target.value)}
                  placeholder="Enter amount (Rs)"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm font-bold text-[var(--text)] tabular-nums focus:outline-none focus:border-[var(--yellow)]"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {QUICK_PAY_PRESETS.map(amt => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setQuickPayAmount(String(amt))}
                      className="px-2 py-0.5 rounded border border-[var(--steel-line)] bg-[var(--panel-raised)] text-[10px] font-semibold text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer tabular-nums"
                    >
                      {fmt(amt)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Method</label>
                  <select
                    value={quickPayMethod}
                    onChange={e => setQuickPayMethod(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)]"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="Online">Online / EasyPaisa / JazzCash</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Note (Optional)</label>
                  <input
                    type="text"
                    value={quickPayNote}
                    onChange={e => setQuickPayNote(e.target.value)}
                    placeholder="Weekly wage settlement"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)]"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuickPayWorker(null)}
                  className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold uppercase text-xs shadow cursor-pointer whitespace-nowrap"
                >
                  Record Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Attendance Modal */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-lg max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl space-y-3 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  {t('mark_attendance')}
                </h3>
                <p className="text-[11px] text-[var(--text-dim)]">
                  Includes daily &amp; hybrid workers · Updates existing marks for the selected date
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">{t('entry_date')}</label>
                <input
                  type="date"
                  value={bulkDate}
                  onChange={e => handleBulkDateChange(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-1.5 text-xs text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">
                  Production Batch (Opt.)
                </label>
                <input
                  type="text"
                  list="labour-batch-suggestions"
                  value={bulkBatchId}
                  onChange={e => setBulkBatchId(e.target.value.toUpperCase())}
                  placeholder="BATCH-202609-LOT01"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-1.5 text-xs text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[var(--text-dim)] uppercase mb-1">Filter Worker</label>
                <input
                  type="text"
                  value={bulkSearch}
                  onChange={e => setBulkSearch(e.target.value)}
                  placeholder="Quick search..."
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-1.5 text-xs text-[var(--text)]"
                />
              </div>
            </div>

            {/* Quick Bulk Select Bar */}
            {bulkEligibleWorkers.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const allP: Record<string, 'present' | 'half' | 'absent' | 'leave'> = {};
                      bulkEligibleWorkers.forEach(w => {
                        allP[w.name] = 'present';
                      });
                      setBulkStatuses(allP);
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold text-[10px] cursor-pointer whitespace-nowrap"
                  >
                    Mark All Present
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const allH: Record<string, 'present' | 'half' | 'absent' | 'leave'> = {};
                      bulkEligibleWorkers.forEach(w => {
                        allH[w.name] = 'half';
                      });
                      setBulkStatuses(allH);
                    }}
                    className="px-2.5 py-1 rounded bg-amber-500 text-black font-bold text-[10px] cursor-pointer whitespace-nowrap"
                  >
                    All Half Day
                  </button>
                </div>
                <div className="text-[var(--text-dim)] tabular-nums">
                  Est. Payroll: <strong className="text-amber-700 dark:text-[var(--yellow)]">{fmt(bulkSummary.totalWages)}</strong>
                </div>
              </div>
            )}

            <div className="max-h-64 overflow-y-auto space-y-2 divide-y divide-[var(--steel-line)]">
              {bulkEligibleWorkers.length === 0 ? (
                <div className="text-center py-6 text-xs text-[var(--text-dim)]">
                  No daily-wage or hybrid workers found.
                </div>
              ) : (
                bulkEligibleWorkers
                  .filter(w => !bulkSearch.trim() || w.name.toLowerCase().includes(bulkSearch.trim().toLowerCase()))
                  .map(w => {
                    const alreadyMarked = (w.entries || []).some(
                      e =>
                        e.kind === 'attendance' &&
                        e.date === bulkDate &&
                        e.workMode !== 'product' &&
                        !e.itemName &&
                        !e.productName
                    );
                    return (
                      <div key={w.name} className="flex flex-wrap items-center justify-between gap-2 pt-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-[var(--text)] truncate">{w.name}</div>
                          <div className="text-[10px] text-[var(--text-dim)] tabular-nums">
                            {fmt(w.rate)}/day{alreadyMarked ? ' · Already marked (will update)' : ''}
                          </div>
                        </div>
                        <div className="flex gap-1 flex-wrap">
                          {(['present', 'half', 'absent', 'leave'] as const).map(st => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setBulkStatuses(prev => ({ ...prev, [w.name]: st }))}
                              className={`px-2 py-1 rounded-md text-[11px] font-bold transition flex items-center gap-1 cursor-pointer select-none whitespace-nowrap ${
                                bulkStatuses[w.name] === st
                                  ? st === 'present'
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : st === 'half'
                                    ? 'bg-amber-500 text-black shadow-xs'
                                    : st === 'absent'
                                    ? 'bg-rose-600 text-white shadow-xs'
                                    : 'bg-purple-600 text-white shadow-xs'
                                  : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                              }`}
                            >
                              {st === 'present' && <CheckCircle2 size={11} />}
                              {st === 'half' && <Clock size={11} />}
                              {st === 'absent' && <AlertCircle size={11} />}
                              {st === 'leave' && <Calendar size={11} />}
                              <span>
                                {st === 'present' ? 'Present' : st === 'half' ? 'Half' : st === 'absent' ? 'Absent' : 'Leave'}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>

            <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)] border-t border-[var(--steel-line)] pt-2 tabular-nums">
              <span>
                {bulkSummary.present}P · {bulkSummary.half}H · {bulkSummary.absent}A · {bulkSummary.leave}L
              </span>
              <span>Date: {bulkDate}</span>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer whitespace-nowrap"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleSaveBulk}
                disabled={bulkEligibleWorkers.length === 0}
                className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs uppercase shadow hover:bg-amber-400 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {t('save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual Worker Ledger Modal */}
      {currentWorker && currentWorkerDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-4xl max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3 sm:p-6 shadow-2xl max-h-[92dvh] flex flex-col overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-3 flex-wrap gap-2">
              <div>
                <h3 className="font-serif font-black text-lg sm:text-xl text-[var(--text)] font-sans">
                  {currentWorker.name}
                </h3>
                <span className="text-xs text-[var(--text-dim)]">
                  {currentWorker.workType} ·{' '}
                  <span className="font-semibold text-amber-700 dark:text-[var(--yellow)]">
                    {currentWorker.rateType === 'piece'
                      ? 'By Item / Product'
                      : currentWorker.rateType === 'daily'
                      ? 'By Daily Wage'
                      : currentWorker.rateType === 'both'
                      ? 'By Item & Daily Wage'
                      : currentWorker.rateType}
                  </span>{' '}
                  ({currentWorker.rate ? `${fmt(currentWorker.rate)}/day` : 'Piece-rate items'})
                  {currentWorker.phone ? ` · ${currentWorker.phone}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSmsModalOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-white text-xs font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                  title="Send worker wage & attendance summary via Cellular SMS or WhatsApp"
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
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500 hover:text-black text-xs font-semibold text-amber-800 dark:text-[var(--yellow)] transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ImageIcon size={12} />
                  <span>JPG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedWorkerName(null)}
                  className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="Close ledger"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* 4 Breakdown & Dues Cards */}
            <div className="my-3 grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Wages Earned (Credit)</div>
                <div className="text-base font-bold text-red-700 dark:text-red-400 mt-0.5 tabular-nums">
                  {fmt(currentWorkerDetails.totalCredits)}
                </div>
                <div className="mt-1.5 pt-1.5 border-t border-[var(--steel-line)] flex flex-wrap items-center justify-between text-[10px] gap-1 tabular-nums">
                  <span className="text-amber-700 dark:text-amber-400 font-bold">
                    Item: {currentWorkerDetails.totalItemPieces} pcs ({fmt(currentWorkerDetails.totalItemWages)})
                  </span>
                  <span className="text-blue-700 dark:text-blue-400 font-bold">
                    Daily: {currentWorkerDetails.totalDailyShifts} shifts ({fmt(currentWorkerDetails.totalDailyWages)})
                  </span>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Total Paid (Debit)</div>
                <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                  {fmt(currentWorkerDetails.totalDebits)}
                </div>
                <div className="text-[10px] text-[var(--text-dim)] mt-1">
                  Payments, advances &amp; loans
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Net Payable Dues</div>
                <div
                  className={`text-base font-bold mt-0.5 tabular-nums ${
                    currentWorkerDetails.netPayable > 0
                      ? 'text-red-700 dark:text-red-400'
                      : currentWorkerDetails.netPayable < 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-[var(--text-dim)]'
                  }`}
                >
                  {fmt(Math.abs(currentWorkerDetails.netPayable))}
                </div>
                <div className="text-[10px] text-[var(--text-dim)] mt-1">
                  {currentWorkerDetails.netPayable > 0
                    ? 'Dues to Worker'
                    : currentWorkerDetails.netPayable < 0
                    ? 'Advance Given'
                    : 'Settled'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)] font-bold">Attendance &amp; Unit Cost</div>
                <div className="text-sm font-bold text-[var(--text)] mt-1 tabular-nums">
                  {currentWorkerDetails.presentDays}P · {currentWorkerDetails.halfDays}H · {currentWorkerDetails.absentDays}A
                </div>
                <div className="text-[10px] text-[var(--text-dim)] mt-1 tabular-nums">
                  {currentWorkerDetails.avgCostPerPiece > 0
                    ? `Avg: ${fmtUnitCost(currentWorkerDetails.avgCostPerPiece)}/pc`
                    : `${currentWorkerDetails.batchIds.length} tagged batch${
                        currentWorkerDetails.batchIds.length !== 1 ? 'es' : ''
                      }`}
                </div>
              </div>
            </div>

            {/* In-Ledger Search & Filter Bar */}
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              <div className="relative w-full sm:flex-1 sm:min-w-[180px]">
                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={e => setLedgerSearch(e.target.value)}
                  placeholder="Search item, batch, work type, note, or ref..."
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
                value={ledgerKindFilter}
                onChange={e => setLedgerKindFilter(e.target.value as LedgerEntryFilter)}
                className="flex-1 sm:flex-initial min-w-[125px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                <option value="all">All Entries ({currentWorkerDetails.entriesWithBalance.length})</option>
                <option value="attendance">Work / Attendance</option>
                <option value="payment">Payments</option>
                <option value="advance_loan">Advances &amp; Loans</option>
                <option value="damage">Deductions</option>
              </select>
              <select
                value={ledgerBatchFilter}
                onChange={e => setLedgerBatchFilter(e.target.value)}
                className="flex-1 sm:flex-initial min-w-[125px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                <option value="all">All Batches</option>
                {currentWorkerDetails.batchIds.map(b => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                <option value="unbatched">Unbatched Only</option>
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
                onClick={() => document.getElementById('labour-worker-entry-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 text-amber-700 dark:text-[var(--yellow)] hover:bg-[var(--yellow)] hover:text-black text-[11px] font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowDown size={12} />
                <span>Log Entry</span>
              </button>
            </div>

            {/* Entries List */}
            <div className="flex-1 overflow-auto max-w-full min-h-[140px] max-h-[45vh] sm:max-h-[40vh] shrink-0 border border-[var(--steel-line)] rounded-lg ledger-scroll-container ledger-card-shell">
              <table className="w-full text-left text-xs border-collapse sm:min-w-[920px] ledger-responsive-table">
                <thead className="bg-[var(--panel-raised)] text-[var(--text-dim)] uppercase text-[10px] border-b border-[var(--steel-line)] sticky top-0 z-10">
                  <tr>
                    <th className="p-2.5 whitespace-nowrap min-w-[90px]">Date</th>
                    <th className="p-2.5 whitespace-nowrap min-w-[80px]">Kind</th>
                    <th className="p-2.5 min-w-[240px]">Status / Work Breakdown</th>
                    <th className="p-2.5 text-right whitespace-nowrap min-w-[125px]">Payment (Debit)</th>
                    <th className="p-2.5 text-right whitespace-nowrap min-w-[115px]">Wages (Credit)</th>
                    <th className="p-2.5 text-right whitespace-nowrap min-w-[130px]">Running Balance</th>
                    <th className="p-2.5 text-center whitespace-nowrap min-w-[75px]">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--steel-line)]">
                  {filteredWorkerEntries.length === 0 ? (
                    <tr className="ledger-empty-row">
                      <td colSpan={7} className="text-center py-8 text-[var(--text-dim)]">
                        {currentWorker.entries.length === 0
                          ? 'No work or payment entries yet.'
                          : 'No entries match the active search or filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredWorkerEntries.map(e => (
                      <tr key={e.id} className="hover:bg-[var(--panel-raised)]/50">
                        <td className="p-2.5 whitespace-nowrap tabular-nums font-semibold" data-label="Date" data-card-role="header-row">
                          <span>{e.date}</span>
                        </td>
                        <td className="p-2.5 uppercase text-[10px] font-bold text-amber-700 dark:text-[var(--yellow)]" data-label="Entry Type" data-card-role="metric">
                          <span>{e.kind}</span>
                        </td>
                        <td className="p-2.5" data-label="Status & Work Breakdown" data-card-role="detail">
                          <div className="space-y-1">
                            {/* Clean Unboxed Status */}
                            <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-bold">
                              {e.status === 'present' && (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 size={11} /> Present
                                </span>
                              )}
                              {e.status === 'half' && (
                                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                  <Clock size={11} /> Half Day
                                </span>
                              )}
                              {e.status === 'absent' && (
                                <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400">
                                  Absent
                                </span>
                              )}
                              {e.status === 'leave' && (
                                <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400">
                                  Leave
                                </span>
                              )}
                              {e.kind !== 'attendance' && (
                                <span className="text-[10px] font-mono text-[var(--text-dim)] uppercase">
                                  {e.kind === 'payment' ? 'Wage Paid' : e.kind}
                                </span>
                              )}
                            </div>

                            {/* Line: By Item / Product */}
                            {e.itemName || e.productName ? (
                              <div className="text-[11px] font-semibold text-[var(--text)] flex items-center gap-1.5 flex-wrap">
                                <span className="text-amber-700 dark:text-amber-400 font-bold">
                                  [By Item] {e.itemName || e.productName}
                                </span>
                                {e.size && <span className="text-[10px] text-[var(--text-dim)]">· {e.size}</span>}
                                {e.batchId && (
                                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                    · Lot: {e.batchId}
                                  </span>
                                )}
                                {e.itemComponents && (
                                  <span className="text-[10px] text-[var(--text-dim)]">· {e.itemComponents}</span>
                                )}
                                {(e.units !== undefined || e.qty !== undefined) && (
                                  <span className="font-mono text-emerald-700 dark:text-emerald-400 font-bold text-[11px] tabular-nums">
                                    · {e.units ?? e.qty} pcs
                                  </span>
                                )}
                                {e.rate !== undefined && e.rate > 0 && (
                                  <span className="font-mono text-[var(--text-dim)] text-[10px] tabular-nums">
                                    @ {fmt(e.rate)}/pc
                                  </span>
                                )}
                              </div>
                            ) : e.workType && e.kind === 'attendance' && e.status !== 'absent' && e.status !== 'leave' ? (
                              <div className="text-[11px] font-semibold text-[var(--text)] flex items-center gap-1.5 flex-wrap">
                                <span className="text-blue-700 dark:text-blue-300 font-bold">
                                  [Daily Wage] {e.workType}
                                </span>
                                {e.batchId && (
                                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                    · Lot: {e.batchId}
                                  </span>
                                )}
                                {e.itemComponents && (
                                  <span className="text-[10px] text-[var(--text-dim)]">· {e.itemComponents}</span>
                                )}
                                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  (
                                  {e.dutyShift === 'half' || e.units === 0.5
                                    ? 'Half Day · 0.5 Shift'
                                    : e.shifts
                                    ? `${e.shifts} Shift(s)`
                                    : 'Full Day · 1 Shift'}
                                  )
                                </span>
                                {(e.dailyWageRate || e.rate) && (
                                  <span className="font-mono text-[var(--text-dim)] text-[10px] tabular-nums">
                                    @ {fmt(e.dailyWageRate || e.rate)}/day
                                  </span>
                                )}
                                {e.outputUnits !== undefined && e.outputUnits > 0 && (
                                  <span className="font-mono text-[var(--text-dim)] text-[10px] tabular-nums">
                                    · {e.outputUnits} pcs ({fmtUnitCost((e.credit || 0) / e.outputUnits)}/pc)
                                  </span>
                                )}
                              </div>
                            ) : e.batchId && e.kind === 'attendance' ? (
                              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                Lot: {e.batchId}
                              </div>
                            ) : null}

                            {e.note && <div className="text-[10px] text-[var(--text-dim)]">{e.note}</div>}
                          </div>
                        </td>
                        <td className="p-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap font-mono min-w-[125px] tabular-nums" data-label="Payment (Debit)" data-card-role="metric">
                          {e.debit ? (
                            <div>
                              <div>{fmt(e.debit)}</div>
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
                        <td className="p-2.5 text-right font-semibold text-red-700 dark:text-red-400 whitespace-nowrap font-mono min-w-[115px] tabular-nums" data-label="Wages (Credit)" data-card-role="metric">
                          <span>{e.credit ? fmt(e.credit) : '—'}</span>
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
                              {e.runningBalance > 0 ? 'Due' : e.runningBalance < 0 ? 'Adv' : ''}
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
                              onClick={() => onDeleteLabourEntry(currentWorker.name, e.id)}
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

            {/* Quick Add Entry Form */}
            <form id="labour-worker-entry-form" onSubmit={handleAddEntry} className="mt-3 pt-3 border-t border-[var(--steel-line)] space-y-2.5 text-xs shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={
                      entryKind === 'attendance'
                        ? workMode === 'product'
                          ? 'line_item'
                          : workMode === 'work_type'
                          ? 'line_wage'
                          : 'attendance_leave'
                        : entryKind
                    }
                    onChange={e => {
                      const val = e.target.value;
                      if (val === 'line_item') {
                        setEntryKind('attendance');
                        setWorkMode('product');
                      } else if (val === 'line_wage') {
                        setEntryKind('attendance');
                        setWorkMode('work_type');
                      } else if (val === 'attendance_leave') {
                        setEntryKind('attendance');
                        setWorkMode('non_working');
                      } else {
                        setEntryKind(val as 'payment' | 'advance' | 'loan' | 'damage');
                      }
                    }}
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] text-amber-700 dark:text-[var(--yellow)] font-bold rounded-lg px-3 py-1.5 text-xs focus:outline-none cursor-pointer"
                  >
                    <option value="line_item">Add Line: By Item (Product / Piece Rate)</option>
                    <option value="line_wage">Add Line: By Daily Wage (Shift &amp; Work Type)</option>
                    <option value="attendance_leave">Mark Absent / Leave (No Wage)</option>
                    <option value="payment">Wages Payment (Debit)</option>
                    <option value="advance">Advance Given (Debit)</option>
                    <option value="loan">Loan Given (Debit)</option>
                    <option value="damage">Damage Deduction (Debit)</option>
                  </select>

                  <input
                    type="date"
                    value={entryDate}
                    onChange={e => setEntryDate(e.target.value)}
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono"
                  />
                </div>

                {entryKind !== 'attendance' ? (
                  <div className="flex items-center gap-3 flex-wrap">
                    {currentWorkerDetails.netPayable > 0 && (
                      <button
                        type="button"
                        onClick={() => setEntryAmount(String(Math.round(currentWorkerDetails.netPayable)))}
                        className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer tabular-nums"
                      >
                        Fill Full Dues ({fmt(currentWorkerDetails.netPayable)})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowExtendedPaymentFields(!showExtendedPaymentFields)}
                      className="text-[10px] text-amber-700 dark:text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer font-bold"
                    >
                      {showExtendedPaymentFields ? 'Hide Payment Channels' : '+ Detailed Payment Channels (By / To / A/C)'}
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] font-mono text-[var(--text-dim)]">
                    {workMode === 'product' && (
                      <span className="text-amber-700 dark:text-amber-400 font-bold">Auto-Attendance: Present</span>
                    )}
                    {workMode === 'work_type' && (
                      <span className="text-blue-700 dark:text-blue-400 font-bold">
                        Auto-Attendance: {workShiftDuty === 'half' ? 'Half Day' : 'Present'}
                      </span>
                    )}
                    {workMode === 'non_working' && (
                      <span className="text-red-700 dark:text-red-400 font-bold">Status: Absent / Leave</span>
                    )}
                  </div>
                )}
              </div>

              {/* MODE 1: Work By Item / Product */}
              {entryKind === 'attendance' && workMode === 'product' && (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-amber-500/30 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between text-[11px] flex-wrap gap-2">
                    <span className="font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5 uppercase tracking-wider text-xs">
                      <Package size={14} /> Log Work Line By Item / Product
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1 text-[11px]">
                      <CheckCircle2 size={12} /> Auto Attendance: Present
                    </span>
                  </div>

                  {/* Item Components Quick Chips */}
                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                      Item Components &amp; Operation Details
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      {ITEM_COMPONENT_PRESETS.map(preset => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setItemComponents(preset)}
                          className={`px-2 py-0.5 rounded text-[10px] transition cursor-pointer border ${
                            itemComponents === preset
                              ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={itemComponents}
                      onChange={e => setItemComponents(e.target.value)}
                      placeholder="e.g. Swaged Ends & Cotter Hole, Flange Welding, Power Press Stamping..."
                      className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] outline-hidden font-sans"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Select Item / Product
                      </label>
                      <select
                        value={selectedProductId}
                        onChange={e => handleProductSelect(e.target.value)}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] outline-hidden cursor-pointer"
                      >
                        <option value="">-- Choose Item / Product --</option>
                        {productOptions.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.size ? `(${p.size})` : ''} {p.defaultRate ? `· ${fmt(p.defaultRate)}/pc` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    {(selectedProductId === 'f-custom' || !selectedProductId) && (
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                          Custom Product / Item Name
                        </label>
                        <input
                          type="text"
                          value={customProductName}
                          onChange={e => setCustomProductName(e.target.value)}
                          placeholder="e.g. Swaged Ceiling Fan Rod 18-inch"
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] outline-hidden"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Size / Dimension
                      </label>
                      <input
                        type="text"
                        value={itemSize}
                        onChange={e => setItemSize(e.target.value)}
                        placeholder="e.g. 18 inch, 24 inch"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono focus:border-[var(--yellow)] outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-amber-700 dark:text-amber-400 uppercase font-bold mb-1">
                        Batch / Production Lot
                      </label>
                      <input
                        type="text"
                        list="labour-batch-suggestions"
                        value={itemBatchId}
                        onChange={e => setItemBatchId(e.target.value.toUpperCase())}
                        placeholder="e.g. BATCH-202609-LOT01"
                        className="w-full bg-[var(--panel)] border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300 font-mono font-bold focus:border-amber-400 outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Quantity (Pcs Completed) *
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={itemUnits}
                        onChange={e => setItemUnits(e.target.value)}
                        placeholder="e.g. 150"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono font-bold focus:border-emerald-400 outline-hidden tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Rate (Rs / Piece) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={itemRate}
                        onChange={e => setItemRate(e.target.value)}
                        placeholder="e.g. 8.5"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono font-bold focus:border-[var(--yellow)] outline-hidden tabular-nums"
                      />
                    </div>

                    <div className="flex flex-col justify-end">
                      <div className="p-2 rounded-lg bg-[var(--panel)] border border-amber-500/30 text-right tabular-nums">
                        <div className="text-[9px] text-[var(--text-dim)] uppercase font-bold">
                          {itemUnits || 0} pcs × Rs {itemRate || 0}
                        </div>
                        <div className="text-sm font-black font-mono text-red-700 dark:text-red-400">
                          {fmt((parseFloat(itemUnits) || 0) * (parseFloat(itemRate) || 0))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={entryNote}
                      onChange={e => setEntryNote(e.target.value)}
                      placeholder="Item details / batch / punch machine notes (optional)"
                      className="flex-1 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] outline-hidden font-sans"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2 rounded-lg bg-[var(--yellow)] text-black font-black uppercase text-xs shadow hover:bg-amber-400 transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                    >
                      <CheckCircle2 size={13} strokeWidth={2.5} />
                      <span>Save By Item Entry</span>
                    </button>
                  </div>
                </div>
              )}

              {/* MODE 2: Work By Daily Wage */}
              {entryKind === 'attendance' && workMode === 'work_type' && (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-blue-500/30 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between text-[11px] flex-wrap gap-2">
                    <span className="font-bold text-blue-700 dark:text-blue-400 flex items-center gap-1.5 uppercase tracking-wider text-xs">
                      <Calendar size={14} /> Log Work Line By Daily Wage
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1 text-[11px]">
                      <CheckCircle2 size={12} /> Auto Attendance: {workShiftDuty === 'half' ? 'Half Day' : 'Present'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                      Daily Wage Shift &amp; Section Components
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      {DAILY_WAGE_COMPONENT_PRESETS.map(preset => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setWageComponents(preset)}
                          className={`px-2 py-0.5 rounded text-[10px] transition cursor-pointer border ${
                            wageComponents === preset
                              ? 'bg-blue-600 text-white border-blue-500 font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={wageComponents}
                      onChange={e => setWageComponents(e.target.value)}
                      placeholder="e.g. Day Shift - Press Section, Night Shift, Assembly Line 1..."
                      className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-blue-400 outline-hidden font-sans"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Work Type / Operation
                      </label>
                      <select
                        value={selectedWorkType}
                        onChange={e => {
                          setSelectedWorkType(e.target.value);
                          if (e.target.value !== '+ Other / Custom Work') {
                            setCustomWorkType('');
                          }
                        }}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-blue-400 outline-hidden cursor-pointer"
                      >
                        {workTypeOptions.map(wt => (
                          <option key={wt} value={wt}>
                            {wt}
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedWorkType === '+ Other / Custom Work' && (
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                          Custom Work Type Name
                        </label>
                        <input
                          type="text"
                          value={customWorkType}
                          onChange={e => setCustomWorkType(e.target.value)}
                          placeholder="e.g. Swaging & Flange Welding"
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-blue-400 outline-hidden"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Duty / Shift Duration
                      </label>
                      <select
                        value={workShiftDuty}
                        onChange={e => {
                          const val = e.target.value as 'full' | 'half' | 'custom';
                          setWorkShiftDuty(val);
                          if (val === 'full') {
                            setWorkShiftsCount('1');
                            setWorkWageAmount(String(currentWorker.rate || 1600));
                          } else if (val === 'half') {
                            setWorkShiftsCount('0.5');
                            setWorkWageAmount(String(currentWorker.rate || 1600));
                          }
                        }}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-blue-400 outline-hidden cursor-pointer"
                      >
                        <option value="full">Full Day Duty (1 Shift - Present)</option>
                        <option value="half">Half Day Duty (0.5 Shift)</option>
                        <option value="custom">Custom Shifts / Overtime</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Shifts / Days Count *
                      </label>
                      <input
                        type="number"
                        step="0.25"
                        min="0.25"
                        required
                        value={workShiftsCount}
                        onChange={e => setWorkShiftsCount(e.target.value)}
                        placeholder="1"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono font-bold focus:border-blue-400 outline-hidden tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Daily Wage Rate (Rs/Day) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        required
                        value={workWageAmount}
                        onChange={e => setWorkWageAmount(e.target.value)}
                        placeholder="1600"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono font-bold focus:border-blue-400 outline-hidden tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-amber-700 dark:text-amber-400 uppercase font-bold mb-1">
                        Batch / Production Lot (Opt.)
                      </label>
                      <input
                        type="text"
                        list="labour-batch-suggestions"
                        value={workBatchId}
                        onChange={e => setWorkBatchId(e.target.value.toUpperCase())}
                        placeholder="e.g. BATCH-202609-LOT01"
                        className="w-full bg-[var(--panel)] border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300 font-mono font-bold focus:border-amber-400 outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Batch Output Units (Opt. Pcs)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={workOutputUnits}
                        onChange={e => setWorkOutputUnits(e.target.value)}
                        placeholder="e.g. 90"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono font-bold focus:border-blue-400 outline-hidden tabular-nums"
                      />
                    </div>

                    <div className="sm:col-span-2 flex flex-col justify-end">
                      <div className="p-2 rounded-lg bg-[var(--panel)] border border-blue-500/30 flex items-center justify-between gap-2 tabular-nums">
                        <div className="text-left">
                          <div className="text-[9px] text-[var(--text-dim)] uppercase font-bold">
                            Est. Cost / Unit
                          </div>
                          <div className="text-xs font-bold text-amber-700 dark:text-[var(--yellow)] font-mono">
                            {parseFloat(workOutputUnits) > 0
                              ? `${fmtUnitCost(
                                  Math.round((parseFloat(workShiftsCount) || 1) * (parseFloat(workWageAmount) || 0)) /
                                    parseFloat(workOutputUnits)
                                )}/pc`
                              : workBatchId.trim()
                              ? `Added to ${workBatchId.trim()}`
                              : 'Tag batch for CPU'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[9px] text-[var(--text-dim)] uppercase font-bold">
                            {workShiftsCount || 1} shifts × Rs {workWageAmount || 0}
                          </div>
                          <div className="text-sm font-black font-mono text-red-700 dark:text-red-400">
                            {fmt(Math.round((parseFloat(workShiftsCount) || 1) * (parseFloat(workWageAmount) || 0)))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={entryNote}
                      onChange={e => setEntryNote(e.target.value)}
                      placeholder="Work notes / machine / shift particulars (optional)"
                      className="flex-1 bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-blue-400 outline-hidden font-sans"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-black uppercase text-xs shadow transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                    >
                      <CheckCircle2 size={13} strokeWidth={2.5} />
                      <span>Save Daily Wage Entry</span>
                    </button>
                  </div>
                </div>
              )}

              {/* MODE 3: Non-Working (Absent / Leave) */}
              {entryKind === 'attendance' && workMode === 'non_working' && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-red-700 dark:text-red-400 flex items-center gap-1.5 uppercase tracking-wider">
                      <AlertCircle size={13} /> Mark Non-Working Day (Absent / Leave)
                    </span>
                    <span className="text-[var(--text-dim)] text-[10px] font-mono">Wages: Rs 0 (No work logged)</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Attendance Status
                      </label>
                      <select
                        value={nonWorkingStatus}
                        onChange={e => setNonWorkingStatus(e.target.value as 'absent' | 'leave')}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-red-400 outline-hidden"
                      >
                        <option value="absent">Absent (Unpaid)</option>
                        <option value="leave">Leave (Approved)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-[var(--text-dim)] uppercase font-bold mb-1">
                        Reason / Note (optional)
                      </label>
                      <input
                        type="text"
                        value={entryNote}
                        onChange={e => setEntryNote(e.target.value)}
                        placeholder="e.g. Informed absence, sick leave, factory closed..."
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-red-400 outline-hidden"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      className="px-5 py-2 rounded-lg bg-red-600 text-white font-bold uppercase text-xs shadow hover:bg-red-500 transition cursor-pointer whitespace-nowrap"
                    >
                      Save Attendance Record
                    </button>
                  </div>
                </div>
              )}

              {/* Extended Payment Channels when toggled */}
              {showExtendedPaymentFields && entryKind !== 'attendance' && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <select
                    value={entryMethod}
                    onChange={e => setEntryMethod(e.target.value)}
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-xs text-[var(--text)]"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="Online">Online / EasyPaisa</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                  <input
                    type="text"
                    value={entryPaidBy}
                    onChange={e => setEntryPaidBy(e.target.value)}
                    placeholder="Paid By (e.g. Cashier / Owner)"
                    className="bg-[var(--panel)] border border-[var(--steel-line)] rounded px-2 py-1 text-xs text-[var(--text)]"
                  />
                  <input
                    type="text"
                    value={entryPaidTo}
                    onChange={e => setEntryPaidTo(e.target.value)}
                    placeholder={`Paid To (e.g. ${currentWorker.name})`}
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

              {/* Payment / Advance / Loan Form */}
              {entryKind !== 'attendance' && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={entryAmount}
                    onChange={e => setEntryAmount(e.target.value)}
                    placeholder="Amount (Rs)"
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono font-bold focus:border-emerald-400 outline-hidden tabular-nums"
                  />

                  <select
                    value={entryMethod}
                    onChange={e => setEntryMethod(e.target.value)}
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono focus:border-[var(--yellow)] outline-hidden cursor-pointer"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="Online">Online / EasyPaisa / JazzCash</option>
                    <option value="Cheque">Cheque</option>
                  </select>

                  <input
                    type="text"
                    value={entryNote}
                    onChange={e => setEntryNote(e.target.value)}
                    placeholder="Payment note / reference"
                    className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] outline-hidden"
                  />

                  <button
                    type="submit"
                    className="py-1.5 rounded-lg bg-emerald-600 text-white font-black uppercase text-xs shadow hover:bg-emerald-500 transition cursor-pointer whitespace-nowrap"
                  >
                    Save Payment
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* In-App Delete Worker Confirmation Modal */}
      {deleteWorkerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono overflow-y-auto">
          <div className="w-full max-w-sm bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-500/15 border border-red-500/40 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-[var(--text)] font-sans">
                  Delete Worker Ledger?
                </h3>
                <p className="text-xs text-[var(--text-dim)] mt-1">
                  <strong className="text-[var(--text)]">{deleteWorkerTarget.name}</strong> (
                  {deleteWorkerTarget.entries?.length || 0} entries) will be moved to the Recycle Bin.
                </p>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteWorkerTarget(null)}
                className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedWorkerName === deleteWorkerTarget.name) {
                    setSelectedWorkerName(null);
                  }
                  onDeleteWorker(deleteWorkerTarget.name);
                  setDeleteWorkerTarget(null);
                }}
                className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-xs uppercase cursor-pointer whitespace-nowrap"
              >
                Move to Bin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Worker Ledger Entry Modal */}
      {editingEntry && currentWorker && (
        <EditLedgerEntryModal
          isOpen={!!editingEntry}
          onClose={() => setEditingEntry(null)}
          title={`Edit Worker Entry · ${currentWorker.name}`}
          ledgerName={currentWorker.name}
          entry={editingEntry}
          onSave={updated => {
            if (onUpdateLabourEntry) {
              onUpdateLabourEntry(currentWorker.name, editingEntry.id, updated);
            }
          }}
        />
      )}

      {/* Ledger Column & Export Studio Modal */}
      {isStudioOpen && currentWorker && (
        <LedgerStudioModal
          isOpen={isStudioOpen}
          onClose={() => setIsStudioOpen(false)}
          ledgerName={currentWorker.name}
          ledgerSubtitle={`${currentWorker.workType} · Wages & Labour Ledger`}
          columnConfig={colConfig}
          onUpdateColumnConfig={handleUpdateColConfig}
          companyName={companyName}
          activeBalance={getWorkerDues(currentWorker)}
          sampleRows={buildCurrentWorkerExportRows()}
          onExportCSV={cfg => handleExportCSV(cfg)}
          onExportPDF={(cfg, docCfg) => handleExportPDF(cfg, docCfg)}
          onExportJPG={(cfg, docCfg) => handleExportJPG(cfg, docCfg)}
        />
      )}
      {smsModalOpen && currentWorker && (() => {
        const d = workerDetailsMap.get(currentWorker.name) || computeWorkerLedgerDetails(currentWorker);
        return (
          <LedgerSmsQuickModal
            isOpen={smsModalOpen}
            onClose={() => setSmsModalOpen(false)}
            title="Labour Wage Slip SMS"
            recipientName={currentWorker.name}
            initialPhone={currentWorker.phone || ''}
            ledgerCategory="labour"
            ledgerLabel="Labour Wage Ledger"
            initialMessage={formatWorkerLabourSmsMessage({
              companyName,
              workerName: currentWorker.name,
              workType: currentWorker.workType,
              rateType: currentWorker.rateType,
              totalEarned: d.totalEarned,
              totalPaid: d.totalPaid,
              netPayable: d.netPayable,
              presentDays: d.presentDays,
              halfDays: d.halfDays,
              recentEntries: currentWorker.entries,
              includeRecentEntries: true
            })}
          />
        );
      })()}
    </div>
  );
};
