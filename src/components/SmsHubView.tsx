import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookUser,
  Brush,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  CreditCard,
  Download,
  Edit2,
  Factory as FactoryIcon,
  FileText,
  History,
  Landmark,
  Layers,
  MessageCircle,
  MessageSquare,
  Package,
  Phone,
  Plus,
  Receipt,
  Recycle,
  RefreshCw,
  Search,
  Send,
  Settings,
  Smartphone,
  Trash2,
  Upload,
  User,
  UserPlus,
  Users,
  Wallet,
  X
} from 'lucide-react';
import { AppLanguage, AppState } from '../types';
import { downloadCSV, fmt, todayISO } from '../utils/helpers';
import {
  computeCustomerLedgerDetails,
  computePainterLedgerDetails,
  computeSupplierLedgerDetails,
  computeSystemFinancials,
  computeWorkerLedgerDetails
} from '../utils/mathEngine';
import { extractAllCheques } from '../utils/chequeManager';
import { computeInvestmentPortfolioSummary } from '../utils/investmentMath';
import { openExternalUrl } from '../utils/openExternalUrl';
import { buildWhatsAppShareUrl, formatWhatsAppPhone } from '../utils/whatsappShare';
import {
  appendSmsDispatchHistory,
  applyLedgerSmsTemplate,
  formatCustomLedgerSmsMessage,
  formatCustomerAccountSmsMessage,
  formatPainterSmsMessage,
  formatRawStockSmsMessage,
  formatRawSupplierSmsMessage,
  formatScrapBuyerSmsMessage,
  formatSmsRecipient,
  formatWorkerLabourSmsMessage,
  LedgerSmsTemplate,
  loadLedgerSmsTemplates,
  loadSmsDispatchHistory,
  saveLedgerSmsTemplates,
  shareCustomTextViaSms,
  SMS_CUSTOMER_TYPES,
  SmsDeliveryStatus,
  SmsDispatchLogItem,
  SmsLedgerCategory,
  updateSmsDispatchStatus
} from '../utils/smsShare';
import {
  buildUnifiedContactsDirectory,
  CONTACT_GROUP_LABELS,
  ContactGroupType,
  getContactGroupKey,
  isNativeWebContactPickerSupported,
  loadContactGroupAssignments,
  loadSavedMobileContacts,
  MobileContactRecord,
  normalizeSmsPhoneEntry,
  parseVCardContacts,
  pickContactsFromMobileDevice,
  resolveContactGroup,
  saveContactGroupAssignments,
  saveMobileContacts
} from '../utils/mobileContacts';

interface SmsHubViewProps {
  state: AppState;
  onUpdateState?: React.Dispatch<React.SetStateAction<AppState>>;
  language: AppLanguage;
  companyName?: string;
  onNavigate?: (view: any) => void;
}

type HubSubTab = 'compose' | 'contacts' | 'templates_history';

type HistoryCategoryFilter =
  | 'all'
  | 'customer'
  | 'factory'
  | 'raw_material'
  | 'labour'
  | 'scrap';

const LEDGER_CATEGORY_ITEMS: Array<{
  id: SmsLedgerCategory;
  label: string;
  urdu: string;
  icon: React.ReactNode;
}> = [
  { id: 'factories', label: 'Factories / Customers', urdu: 'فیکٹریاں / کسٹمرز', icon: <FactoryIcon size={14} /> },
  { id: 'raw_material', label: 'Raw Material', urdu: 'خام مال / سپلائرز', icon: <Layers size={14} /> },
  { id: 'labour', label: 'Labour Wages', urdu: 'مزدوری لیجر', icon: <Users size={14} /> },
  { id: 'paint', label: 'Paint Ledger', urdu: 'رنگ لیجر', icon: <Brush size={14} /> },
  { id: 'scrap', label: 'Scrap Ledger', urdu: 'سکریپ لیجر', icon: <Recycle size={14} /> },
  { id: 'custom_ledger', label: 'Custom Ledgers', urdu: 'کسٹم لیجرز', icon: <FileText size={14} /> },
  { id: 'withdrawal', label: 'Withdrawals', urdu: 'نکاسی لیجر', icon: <Wallet size={14} /> },
  { id: 'expenses', label: 'Expenses', urdu: 'اخراجات', icon: <Receipt size={14} /> },
  { id: 'cheques', label: 'Cheques', urdu: 'چیک رجسٹری', icon: <CreditCard size={14} /> },
  { id: 'investors', label: 'Investors', urdu: 'سرمایہ کاری', icon: <Landmark size={14} /> },
  { id: 'stock', label: 'Finished Stock', urdu: 'تیار مال اسٹاک', icon: <Package size={14} /> }
];

export const SmsHubView: React.FC<SmsHubViewProps> = ({
  state,
  onUpdateState,
  language,
  companyName
}) => {
  const brand = (companyName || state.companyName || 'Falcon Rod Maker').trim();

  // Workspace Sub-tab
  const [activeSubTab, setActiveSubTab] = useState<HubSubTab>('compose');

  // Mobile Contacts State
  const [savedMobileContacts, setSavedMobileContacts] = useState<MobileContactRecord[]>(() =>
    loadSavedMobileContacts()
  );
  const [hubSearchQuery, setHubSearchQuery] = useState('');
  const [contactGroupFilter, setContactGroupFilter] = useState<'all' | ContactGroupType>('all');
  const [contactGroupAssignments, setContactGroupAssignments] = useState<Record<string, ContactGroupType>>(() =>
    loadContactGroupAssignments()
  );
  const [contactSearch, setContactSearch] = useState('');
  const [contactFilterSource, setContactFilterSource] = useState<'all' | 'mobile' | 'erp'>('all');
  const [pickingContacts, setPickingContacts] = useState(false);
  const [contactNotice, setContactNotice] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const vcfInputRef = useRef<HTMLInputElement>(null);

  // Manual Add / Edit Contact State
  const [showAddContactForm, setShowAddContactForm] = useState(false);
  const [editingContactTarget, setEditingContactTarget] = useState<MobileContactRecord | null>(null);
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactRole, setNewContactRole] = useState('Customer / Party');
  const [newContactLocation, setNewContactLocation] = useState('');
  const [newContactGroup, setNewContactGroup] = useState<ContactGroupType | 'general'>('vip_customers');

  // Composer: Recipient(s)
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientQueue, setRecipientQueue] = useState<Array<{ name: string; phone: string; sent?: boolean }>>([]);
  const [quickRecipientSearch, setQuickRecipientSearch] = useState('');
  const [quickContactPickerOpen, setQuickContactPickerOpen] = useState(false);
  const [quickModalSearch, setQuickModalSearch] = useState('');

  // Composer: Ledger Source & Mode
  const [ledgerCategory, setLedgerCategory] = useState<SmsLedgerCategory>('factories');
  const [selectedAccountKey, setSelectedAccountKey] = useState<string>('__first__');
  const [ledgerMode, setLedgerMode] = useState<'summary' | 'pending_or_stock' | 'all_overview'>('summary');
  const [includeRecentEntries, setIncludeRecentEntries] = useState(true);
  const [isMessageEditedManually, setIsMessageEditedManually] = useState(false);
  const [messageBody, setMessageBody] = useState('');
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  const [dispatchBanner, setDispatchBanner] = useState<string | null>(null);

  // Templates & History State
  const [templates, setTemplates] = useState<LedgerSmsTemplate[]>(() => loadLedgerSmsTemplates());
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('raw_summary');
  const [templateEditorOpen, setTemplateEditorOpen] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [tplLabel, setTplLabel] = useState('');
  const [tplCategory, setTplCategory] = useState<SmsLedgerCategory | 'all'>('all');
  const [tplCustomerType, setTplCustomerType] = useState<string>(SMS_CUSTOMER_TYPES[0]);
  const [tplBody, setTplBody] = useState('');
  const [dispatchHistory, setDispatchHistory] = useState<SmsDispatchLogItem[]>(() => loadSmsDispatchHistory());
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<HistoryCategoryFilter>('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | SmsDeliveryStatus>('all');

  const contactsPickerSupported = useMemo(() => isNativeWebContactPickerSupported(), []);

  // Unified Contacts Directory (Device Mobile + ERP Directories)
  const unifiedContacts = useMemo(
    () => buildUnifiedContactsDirectory(state, savedMobileContacts),
    [state, savedMobileContacts]
  );

  const factoryNameSet = useMemo(
    () => new Set((state.factories || []).map(f => f.name.trim().toLowerCase()).filter(Boolean)),
    [state.factories]
  );

  const customerNameSet = useMemo(() => {
    const names = new Set<string>();
    (state.customerLedgers || []).forEach(cl => {
      if (cl.name?.trim()) names.add(cl.name.trim().toLowerCase());
    });
    (state.inquiries || []).forEach(inq => {
      if (inq.party?.trim()) names.add(inq.party.trim().toLowerCase());
    });
    return names;
  }, [state.customerLedgers, state.inquiries]);

  const matchesHistoryCategory = (log: SmsDispatchLogItem, category: HistoryCategoryFilter): boolean => {
    if (category === 'all') return true;
    if (category === 'raw_material') return log.ledgerCategory === 'raw_material';
    if (category === 'labour') return log.ledgerCategory === 'labour';
    if (category === 'scrap') return log.ledgerCategory === 'scrap';

    const partyLower = (log.recipientName || '').trim().toLowerCase();
    const labelLower = (log.ledgerLabel || '').toLowerCase();
    const msgLower = (log.message || '').toLowerCase();
    const isKnownFactory = factoryNameSet.has(partyLower);
    const isKnownCustomer = customerNameSet.has(partyLower);

    if (category === 'factory') {
      return (
        isKnownFactory ||
        log.ledgerCategory === 'factories' ||
        labelLower.includes('factory') ||
        labelLower.includes('factories') ||
        msgLower.includes('factories')
      );
    }

    if (category === 'customer') {
      return (
        isKnownCustomer ||
        log.ledgerCategory === 'factories' ||
        log.ledgerCategory === 'stock' ||
        labelLower.includes('customer') ||
        labelLower.includes('khata')
      );
    }

    return true;
  };

  const matchesNameOrPhoneQuery = (
    query: string,
    name: string,
    phone: string,
    extraFields: string[] = []
  ): boolean => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    if (
      name.toLowerCase().includes(q) ||
      phone.toLowerCase().includes(q) ||
      extraFields.some(f => f.toLowerCase().includes(q))
    ) {
      return true;
    }
    const qDigits = q.replace(/\D+/g, '');
    if (qDigits.length >= 3) {
      const phoneDigits = phone.replace(/\D+/g, '');
      const normalizedQ = qDigits.startsWith('0') ? qDigits.slice(1) : qDigits;
      const normalizedPhone = phoneDigits.startsWith('92')
        ? phoneDigits.slice(2)
        : phoneDigits.startsWith('0')
        ? phoneDigits.slice(1)
        : phoneDigits;
      if (
        phoneDigits.includes(qDigits) ||
        (normalizedQ.length >= 3 && normalizedPhone.includes(normalizedQ))
      ) {
        return true;
      }
    }
    return false;
  };

  const searchedDispatchHistory = useMemo(
    () =>
      dispatchHistory.filter(log =>
        matchesNameOrPhoneQuery(hubSearchQuery, log.recipientName, log.recipientPhone)
      ),
    [dispatchHistory, hubSearchQuery]
  );

  const categoryFilteredHistory = useMemo(
    () => searchedDispatchHistory.filter(log => matchesHistoryCategory(log, historyCategoryFilter)),
    [searchedDispatchHistory, historyCategoryFilter, factoryNameSet, customerNameSet]
  );

  const visibleHistoryLogs = useMemo(
    () =>
      categoryFilteredHistory.filter(
        log => historyStatusFilter === 'all' || (log.deliveryStatus || 'sent') === historyStatusFilter
      ),
    [categoryFilteredHistory, historyStatusFilter]
  );

  const getContactIndustrialBadge = (
    c: MobileContactRecord
  ): { label: 'Customer' | 'Factory' | 'Raw Material' | 'Labour' | 'Scrap'; cls: string } => {
    const roleLower = (c.roleLabel || '').toLowerCase();
    const nameLower = (c.name || '').trim().toLowerCase();
    const group = resolveContactGroup(c, contactGroupAssignments);

    if (c.source === 'scrap' || roleLower.includes('scrap')) {
      return {
        label: 'Scrap',
        cls: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/40'
      };
    }
    if (
      group === 'raw_material_suppliers' ||
      roleLower.includes('raw') ||
      roleLower.includes('supplier') ||
      roleLower.includes('vendor') ||
      roleLower.includes('wire') ||
      roleLower.includes('copper')
    ) {
      return {
        label: 'Raw Material',
        cls: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
      };
    }
    if (
      c.source === 'worker' ||
      group === 'factory_supervisors' ||
      roleLower.includes('labour') ||
      roleLower.includes('worker') ||
      roleLower.includes('supervisor') ||
      roleLower.includes('foreman')
    ) {
      return {
        label: 'Labour',
        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
      };
    }
    if (
      c.source === 'factory' ||
      factoryNameSet.has(nameLower) ||
      roleLower.includes('factory') ||
      roleLower.includes('workshop')
    ) {
      return {
        label: 'Factory',
        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
      };
    }
    return {
      label: 'Customer',
      cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40'
    };
  };

  const contactGroupCounts = useMemo(() => {
    const counts: Record<ContactGroupType, number> = {
      vip_customers: 0,
      factory_supervisors: 0,
      raw_material_suppliers: 0
    };
    unifiedContacts.forEach(c => {
      const grp = resolveContactGroup(c, contactGroupAssignments);
      if (grp !== 'general') counts[grp] += 1;
    });
    return counts;
  }, [unifiedContacts, contactGroupAssignments]);

  const globalSearchedContacts = useMemo(
    () =>
      unifiedContacts.filter(c => {
        if (
          contactGroupFilter !== 'all' &&
          resolveContactGroup(c, contactGroupAssignments) !== contactGroupFilter
        ) {
          return false;
        }
        return matchesNameOrPhoneQuery(hubSearchQuery, c.name, c.phone, [
          c.roleLabel || '',
          c.locationOrDetail || ''
        ]);
      }),
    [unifiedContacts, hubSearchQuery, contactGroupFilter, contactGroupAssignments]
  );

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim();
    return globalSearchedContacts.filter(c => {
      if (contactFilterSource === 'mobile' && c.source !== 'mobile' && c.source !== 'manual') return false;
      if (contactFilterSource === 'erp' && (c.source === 'mobile' || c.source === 'manual')) return false;
      if (!q) return true;
      return matchesNameOrPhoneQuery(q, c.name, c.phone, [
        c.roleLabel || '',
        c.locationOrDetail || ''
      ]);
    });
  }, [globalSearchedContacts, contactSearch, contactFilterSource]);

  const quickPickContacts = useMemo(() => {
    const q = quickRecipientSearch.trim();
    const list = q
      ? globalSearchedContacts.filter(c =>
          matchesNameOrPhoneQuery(q, c.name, c.phone, [c.roleLabel || ''])
        )
      : globalSearchedContacts;
    return list.slice(0, 12);
  }, [globalSearchedContacts, quickRecipientSearch]);

  // Account choices for the chosen ledger category
  const accountOptions = useMemo(() => {
    if (ledgerCategory === 'factories') {
      const names = new Set<string>();
      (state.factories || []).forEach(f => names.add(f.name));
      (state.customerLedgers || []).forEach(cl => names.add(cl.name));
      return Array.from(names).map(name => ({ key: name, label: name }));
    }
    if (ledgerCategory === 'raw_material') {
      return (state.rawSuppliers || []).map(s => ({ key: s.name, label: s.name }));
    }
    if (ledgerCategory === 'labour') {
      return (state.workers || []).map(w => ({ key: w.name, label: `${w.name} (${w.workType || w.rateType})` }));
    }
    if (ledgerCategory === 'paint') {
      return (state.painters || []).map(p => ({ key: p.name, label: p.name }));
    }
    if (ledgerCategory === 'scrap') {
      return (state.scrapBuyers || []).map(b => ({ key: b.name, label: b.name }));
    }
    if (ledgerCategory === 'custom_ledger') {
      return (state.customLedgersList || []).map(cl => ({ key: cl.id || cl.name, label: cl.name }));
    }
    if (ledgerCategory === 'investors') {
      return (state.investors || []).map(inv => ({ key: inv.id, label: inv.name }));
    }
    return [];
  }, [ledgerCategory, state]);

  const resolvedAccountKey = useMemo(() => {
    if (selectedAccountKey === '__first__' || !accountOptions.some(o => o.key === selectedAccountKey)) {
      return accountOptions[0]?.key || '';
    }
    return selectedAccountKey;
  }, [selectedAccountKey, accountOptions]);

  // Auto-resolve matched ERP party phone when browsing a ledger account
  const matchedLedgerContact = useMemo<{ name: string; phone: string } | null>(() => {
    const keyLower = resolvedAccountKey.trim().toLowerCase();
    if (!keyLower) return null;

    if (ledgerCategory === 'factories' && ledgerMode !== 'all_overview') {
      const f = (state.factories || []).find(item => item.name.trim().toLowerCase() === keyLower && item.contact?.trim());
      if (f) return { name: f.name, phone: f.contact };
    }
    if (ledgerCategory === 'labour' && ledgerMode !== 'all_overview') {
      const w = (state.workers || []).find(item => item.name.trim().toLowerCase() === keyLower && item.phone?.trim());
      if (w && w.phone) return { name: w.name, phone: w.phone };
    }
    if (ledgerCategory === 'scrap' && ledgerMode !== 'all_overview') {
      const sb = (state.scrapBuyers || []).find(item => item.name.trim().toLowerCase() === keyLower && item.phone?.trim());
      if (sb && sb.phone) return { name: sb.name, phone: sb.phone };
    }
    if (ledgerCategory === 'investors' && ledgerMode !== 'all_overview') {
      const inv = (state.investors || []).find(item => item.id === resolvedAccountKey && item.phone?.trim());
      if (inv && inv.phone) return { name: inv.name, phone: inv.phone };
    }
    // Check saved mobile contacts by partial name match
    const mob = savedMobileContacts.find(c => c.name.trim().toLowerCase() === keyLower);
    if (mob) return { name: mob.name, phone: mob.phone };
    return null;
  }, [ledgerCategory, ledgerMode, resolvedAccountKey, state, savedMobileContacts]);

  // Build structured SMS summary payload from live state
  const generatedLedgerData = useMemo(() => {
    let partyName = 'All Accounts';
    let ledgerTitle = 'LEDGER SUMMARY';
    let rawSummary = '';
    let balanceLabel = '';

    if (ledgerCategory === 'factories') {
      ledgerTitle = 'Customer Khata Ledger';
      if (ledgerMode === 'all_overview') {
        const accounts = Array.from(
          new Set([
            ...(state.factories || []).map(f => f.name),
            ...(state.customerLedgers || []).map(c => c.name)
          ])
        );
        const rows = accounts.map(name => {
          const cl = (state.customerLedgers || []).find(c => c.name === name);
          const det = computeCustomerLedgerDetails(cl?.entries || []);
          return { name, net: det.netBalance, debits: det.totalDebits, credits: det.totalCredits };
        });
        const dueRows = rows.filter(r => r.net > 0).sort((a, b) => b.net - a.net);
        const totalReceivable = dueRows.reduce((s, r) => s + r.net, 0);
        balanceLabel = fmt(totalReceivable);
        const lines = [
          `${brand.toUpperCase()} - FACTORIES & CUSTOMERS SUMMARY`,
          `Total Receivable Due: ${fmt(totalReceivable)} (${dueRows.length} accounts)`,
          ...dueRows.slice(0, 6).map(r => `• ${r.name}: ${fmt(r.net)}`)
        ];
        if (dueRows.length > 6) lines.push(`+${dueRows.length - 6} more accounts`);
        rawSummary = lines.join('\n');
      } else {
        partyName = resolvedAccountKey || 'Customer';
        const cl = (state.customerLedgers || []).find(c => c.name === partyName);
        const det = computeCustomerLedgerDetails(cl?.entries || []);
        balanceLabel = fmt(Math.abs(det.netBalance));
        rawSummary = formatCustomerAccountSmsMessage({
          factoryName: partyName,
          totalDebits: det.totalDebits,
          totalCredits: det.totalCredits,
          netBalance: det.netBalance,
          ledgerEntries: cl?.entries || [],
          transactions: state.transactions || [],
          customerPayments: state.customerPayments || [],
          companyName: brand,
          mode: ledgerMode === 'pending_or_stock' ? 'pending_orders' : 'account'
        });
      }
    } else if (ledgerCategory === 'raw_material') {
      ledgerTitle = 'Raw Material Ledger';
      if (ledgerMode === 'pending_or_stock') {
        partyName = 'Raw Material Store';
        rawSummary = formatRawStockSmsMessage({
          companyName: brand,
          rawStock: state.rawStock || []
        });
        balanceLabel = `${(state.rawStock || []).length} items`;
      } else if (ledgerMode === 'all_overview') {
        const rows = (state.rawSuppliers || []).map(sup => {
          const det = computeSupplierLedgerDetails(sup.entries || []);
          return { name: sup.name, net: det.netPayable, purchased: det.totalPurchased };
        });
        const totalPayable = rows.reduce((s, r) => s + Math.max(0, r.net), 0);
        balanceLabel = fmt(totalPayable);
        rawSummary = [
          `${brand.toUpperCase()} - ALL RAW SUPPLIERS SUMMARY`,
          `Total Payable: ${fmt(totalPayable)} (${rows.length} suppliers)`,
          ...rows.slice(0, 6).map(r => `• ${r.name}: ${fmt(r.net)}`)
        ].join('\n');
      } else {
        partyName = resolvedAccountKey || 'Supplier';
        const sup = (state.rawSuppliers || []).find(s => s.name === partyName);
        const det = computeSupplierLedgerDetails(sup?.entries || []);
        balanceLabel = fmt(Math.abs(det.netPayable));
        rawSummary = formatRawSupplierSmsMessage({
          companyName: brand,
          supplierName: partyName,
          totalPurchased: det.totalPurchased,
          totalPaid: det.totalPaid,
          netPayable: det.netPayable,
          entries: sup?.entries || [],
          includeRecentEntries
        });
      }
    } else if (ledgerCategory === 'labour') {
      ledgerTitle = 'Labour Wage Ledger';
      if (ledgerMode === 'all_overview') {
        const rows = (state.workers || []).map(w => {
          const d = computeWorkerLedgerDetails(w);
          return { name: w.name, net: d.netPayable, earned: d.totalEarned };
        });
        const totalPayable = rows.reduce((s, r) => s + Math.max(0, r.net), 0);
        balanceLabel = fmt(totalPayable);
        rawSummary = [
          `${brand.toUpperCase()} - LABOUR PAYROLL SUMMARY`,
          `Workers: ${rows.length} · Total Payable Wages: ${fmt(totalPayable)}`,
          ...rows
            .filter(r => r.net !== 0)
            .slice(0, 6)
            .map(r => `• ${r.name}: ${r.net >= 0 ? `Due ${fmt(r.net)}` : `Adv ${fmt(Math.abs(r.net))}`}`)
        ].join('\n');
      } else {
        const w = (state.workers || []).find(item => item.name === resolvedAccountKey) || state.workers?.[0];
        partyName = w?.name || 'Worker';
        if (w) {
          const d = computeWorkerLedgerDetails(w);
          balanceLabel = fmt(Math.abs(d.netPayable));
          rawSummary = formatWorkerLabourSmsMessage({
            companyName: brand,
            workerName: w.name,
            workType: w.workType,
            rateType: w.rateType,
            totalEarned: d.totalEarned,
            totalPaid: d.totalPaid,
            netPayable: d.netPayable,
            presentDays: d.presentDays,
            halfDays: d.halfDays,
            totalItemPieces: d.totalItemPieces,
            recentEntries: w.entries || [],
            includeRecentEntries
          });
        } else {
          rawSummary = `${brand.toUpperCase()} - LABOUR LEDGER\nNo worker records available.`;
        }
      }
    } else if (ledgerCategory === 'paint') {
      ledgerTitle = 'Paint Ledger';
      if (ledgerMode === 'all_overview') {
        const rows = (state.painters || []).map(p => {
          const d = computePainterLedgerDetails(p.entries || []);
          return { name: p.name, net: d.netPayable };
        });
        const totalPayable = rows.reduce((s, r) => s + Math.max(0, r.net), 0);
        balanceLabel = fmt(totalPayable);
        rawSummary = [
          `${brand.toUpperCase()} - PAINT LEDGER SUMMARY`,
          `Total Payable to Painters: ${fmt(totalPayable)}`,
          ...rows.slice(0, 6).map(r => `• ${r.name}: ${fmt(r.net)}`)
        ].join('\n');
      } else {
        const p = (state.painters || []).find(item => item.name === resolvedAccountKey) || state.painters?.[0];
        partyName = p?.name || 'Painter';
        if (p) {
          const d = computePainterLedgerDetails(p.entries || []);
          let outQty = 0;
          let inQty = 0;
          let rejQty = 0;
          (p.entries || []).forEach(e => {
            if (e.entryType === 'dispatch_outward' || e.desc.includes('[JOB-OUT]')) {
              outQty += e.dispatchedQty || parseFloat(e.itemCount || '0') || 0;
            } else if (e.entryType === 'receive_inward' || e.desc.includes('[JOB-IN]')) {
              inQty += e.receivedQty || parseFloat(e.itemCount || '0') || 0;
              rejQty += e.rejectedQty || 0;
            }
          });
          balanceLabel = fmt(Math.abs(d.netPayable));
          rawSummary = formatPainterSmsMessage({
            companyName: brand,
            painterName: p.name,
            totalWork: d.totalWork,
            totalPaid: d.totalPaid,
            netPayable: d.netPayable,
            dispatchedPcs: outQty,
            receivedPcs: inQty,
            activeWipPcs: Math.max(0, outQty - inQty),
            rejectedPcs: rejQty,
            recentEntries: p.entries || [],
            includeRecentEntries
          });
        } else {
          rawSummary = `${brand.toUpperCase()} - PAINT LEDGER\nNo painter accounts available.`;
        }
      }
    } else if (ledgerCategory === 'scrap') {
      ledgerTitle = 'Scrap Ledger';
      if (ledgerMode === 'all_overview') {
        const rows = (state.scrapBuyers || []).map(b => {
          const billed = (b.entries || []).reduce((s, e) => s + (Number(e.debit) || 0), 0);
          const col = (b.entries || []).reduce((s, e) => s + (Number(e.credit) || 0), 0);
          return { name: b.name, net: billed - col };
        });
        const totalDue = rows.reduce((s, r) => s + Math.max(0, r.net), 0);
        balanceLabel = fmt(totalDue);
        rawSummary = [
          `${brand.toUpperCase()} - SCRAP BUYERS SUMMARY`,
          `Total Receivable: ${fmt(totalDue)}`,
          ...rows.slice(0, 6).map(r => `• ${r.name}: ${fmt(r.net)}`)
        ].join('\n');
      } else {
        const b = (state.scrapBuyers || []).find(item => item.name === resolvedAccountKey) || state.scrapBuyers?.[0];
        partyName = b?.name || 'Scrap Buyer';
        if (b) {
          const totalBilled = (b.entries || []).reduce((s, e) => s + (Number(e.debit) || 0), 0);
          const totalCollected = (b.entries || []).reduce((s, e) => s + (Number(e.credit) || 0), 0);
          const totalWeightKg = (b.entries || []).reduce((s, e) => s + (Number(e.weight) || 0), 0);
          const netBalance = totalBilled - totalCollected;
          balanceLabel = fmt(Math.abs(netBalance));
          rawSummary = formatScrapBuyerSmsMessage({
            companyName: brand,
            buyerName: b.name,
            totalBilled,
            totalCollected,
            netBalance,
            totalWeightKg,
            recentEntries: b.entries || [],
            includeRecentEntries
          });
        } else {
          rawSummary = `${brand.toUpperCase()} - SCRAP LEDGER\nNo scrap buyer accounts available.`;
        }
      }
    } else if (ledgerCategory === 'custom_ledger') {
      ledgerTitle = 'Custom Ledgers';
      const cl =
        (state.customLedgersList || []).find(c => (c.id || c.name) === resolvedAccountKey) ||
        state.customLedgersList?.[0];
      partyName = cl?.name || 'Custom Ledger';
      if (cl) {
        const totalDebit = (cl.entries || []).reduce((s, e) => s + (Number(e.debit) || 0), 0);
        const totalCredit = (cl.entries || []).reduce((s, e) => s + (Number(e.credit) || 0), 0);
        const netBalance = totalDebit - totalCredit;
        balanceLabel = fmt(Math.abs(netBalance));
        rawSummary = formatCustomLedgerSmsMessage({
          companyName: brand,
          ledgerName: cl.name,
          totalDebit,
          totalCredit,
          netBalance,
          selfWeightStock: cl.selfWeightStock,
          recentEntries: cl.entries || [],
          includeRecentEntries
        });
      } else {
        rawSummary = `${brand.toUpperCase()} - CUSTOM LEDGERS\nNo custom ledgers created yet.`;
      }
    } else if (ledgerCategory === 'withdrawal') {
      ledgerTitle = 'Withdrawal Ledger';
      partyName = 'Management / Partners';
      const activeList = (state.withdrawals || []).filter(w => !w.isReversed);
      const totalWithdrawn = activeList.reduce((s, w) => s + (Number(w.amount) || 0), 0);
      balanceLabel = fmt(totalWithdrawn);
      const lines = [
        `${brand.toUpperCase()} - WITHDRAWAL LEDGER`,
        `Total Active Withdrawals: ${fmt(totalWithdrawn)} (${activeList.length} entries)`
      ];
      if (includeRecentEntries && activeList.length > 0) {
        lines.push('Recent Entries:');
        activeList.slice(-4).forEach(w => {
          lines.push(`• ${w.date}: ${w.desc.slice(0, 26)} (${fmt(w.amount)})`);
        });
      }
      rawSummary = lines.join('\n');
    } else if (ledgerCategory === 'expenses') {
      ledgerTitle = 'Daily Expenses';
      partyName = 'Workshop Expenses';
      const list = state.expenses || [];
      const totalExp = list.reduce((s, e) => s + (Number(e.amount) || 0), 0);
      balanceLabel = fmt(totalExp);
      const lines = [
        `${brand.toUpperCase()} - DAILY EXPENSES SUMMARY`,
        `Total Recorded Expenses: ${fmt(totalExp)} (${list.length} entries)`
      ];
      if (includeRecentEntries && list.length > 0) {
        lines.push('Latest Expenses:');
        list.slice(-4).forEach(e => {
          lines.push(`• ${e.date} [${e.category}]: ${e.desc.slice(0, 22)} (${fmt(e.amount)})`);
        });
      }
      rawSummary = lines.join('\n');
    } else if (ledgerCategory === 'cheques') {
      ledgerTitle = 'Cheques Registry';
      partyName = 'Cheques Accounts';
      const allCheques = extractAllCheques(state);
      const pending = allCheques.filter(c => c.status === 'pending' || c.status === 'presented');
      const overdueOrBounced = allCheques.filter(c => c.status === 'overdue' || c.status === 'bounced');
      const pendingAmt = pending.reduce((s, c) => s + c.amount, 0);
      const riskAmt = overdueOrBounced.reduce((s, c) => s + c.amount, 0);
      balanceLabel = fmt(pendingAmt + riskAmt);
      const lines = [
        `${brand.toUpperCase()} - CHEQUES REGISTRY`,
        `Total Tracked: ${allCheques.length} cheques`,
        `Pending/Presented: ${pending.length} (${fmt(pendingAmt)})`,
        `Overdue/Bounced: ${overdueOrBounced.length} (${fmt(riskAmt)})`
      ];
      if (includeRecentEntries && (overdueOrBounced.length > 0 || pending.length > 0)) {
        const preview = [...overdueOrBounced, ...pending].slice(0, 3);
        preview.forEach(c => {
          lines.push(`• #${c.chequeNo} (${c.bankName}): ${fmt(c.amount)} · Due ${c.chequeDate} [${c.status.toUpperCase()}]`);
        });
      }
      rawSummary = lines.join('\n');
    } else if (ledgerCategory === 'investors') {
      ledgerTitle = 'Investments & Payback';
      const sysFin = computeSystemFinancials(state, 'all', 'all');
      const summary = computeInvestmentPortfolioSummary({
        investors: state.investors || [],
        investments: state.investments || [],
        operatingProfitBeforeInvestments: sysFin.periodOperatingProfitBeforeInvestments
      });
      if (ledgerMode === 'all_overview' || !resolvedAccountKey) {
        partyName = 'All Investors';
        balanceLabel = fmt(summary.totalRemainingOwed);
        rawSummary = [
          `${brand.toUpperCase()} - INVESTMENTS PORTFOLIO`,
          `Total Invested: ${fmt(summary.totalInvestedCapital)}`,
          `Principal Returned: ${fmt(summary.totalPrincipalPayback)}`,
          `Profit Distributed: ${fmt(summary.totalProfitPayouts)}`,
          `Outstanding Principal: ${fmt(summary.totalRemainingOwed)}`
        ].join('\n');
      } else {
        const inv = summary.investorSummaries.find(b => b.investor.id === resolvedAccountKey);
        partyName = inv?.investor.name || 'Investor';
        if (inv) {
          balanceLabel = fmt(inv.remainingPrincipalOwed);
          rawSummary = [
            `${brand.toUpperCase()} - INVESTOR ACCOUNT`,
            `Investor: ${inv.investor.name}`,
            `Invested: ${fmt(inv.totalInvested)}`,
            `Principal Paid Back: ${fmt(inv.totalPrincipalPayback)}`,
            `Profit Payouts: ${fmt(inv.totalProfitPayout)}`,
            `Outstanding Principal: ${fmt(inv.remainingPrincipalOwed)}`
          ].join('\n');
        } else {
          rawSummary = `${brand.toUpperCase()} - INVESTORS\nNo investor account found.`;
        }
      }
    } else if (ledgerCategory === 'stock') {
      ledgerTitle = 'Finished Rod Stock';
      partyName = 'Product Stock Store';
      const prods = state.products || [];
      const totalPcs = prods.reduce((s, p) => s + (p.stock || 0), 0);
      const totalVal = prods.reduce((s, p) => s + (p.stock || 0) * (p.price || 0), 0);
      balanceLabel = `${totalPcs} pcs (${fmt(totalVal)})`;
      rawSummary = [
        `${brand.toUpperCase()} - FINISHED PRODUCT STOCK`,
        `Total Ready Stock: ${totalPcs} pcs (${fmt(totalVal)})`,
        ...prods.slice(0, 6).map(p => `• ${p.name}: ${p.stock ?? 0} pcs @ ${fmt(p.price)}`)
      ].join('\n');
    }

    return { partyName, ledgerTitle, rawSummary, balanceLabel };
  }, [ledgerCategory, ledgerMode, resolvedAccountKey, includeRecentEntries, brand, state]);

  // Apply chosen template wrapper when user has not hand-edited
  useEffect(() => {
    if (isMessageEditedManually) return;
    if (selectedTemplateId === 'raw_summary') {
      setMessageBody(generatedLedgerData.rawSummary);
      return;
    }
    const tpl = templates.find(t => t.id === selectedTemplateId);
    if (!tpl) {
      setMessageBody(generatedLedgerData.rawSummary);
      return;
    }
    setMessageBody(
      applyLedgerSmsTemplate(tpl.body, {
        brand,
        party: generatedLedgerData.partyName,
        ledgerTitle: generatedLedgerData.ledgerTitle,
        summary: generatedLedgerData.rawSummary,
        balance: generatedLedgerData.balanceLabel,
        date: todayISO()
      })
    );
  }, [generatedLedgerData, selectedTemplateId, templates, brand, isMessageEditedManually]);

  const smsMetrics = useMemo(() => {
    const text = messageBody || '';
    const isUnicode = /[^\x00-\x7F]/.test(text);
    const limitPerSeg = isUnicode ? 70 : 160;
    const segments = text.length === 0 ? 0 : Math.ceil(text.length / limitPerSeg);
    return { chars: text.length, isUnicode, limitPerSeg, segments };
  }, [messageBody]);

  // Handlers
  const handlePickFromMobileContacts = async () => {
    setPickingContacts(true);
    setContactNotice(null);
    try {
      const res = await pickContactsFromMobileDevice();
      if (res.unsupportedReason) {
        setContactNotice({ type: 'info', text: res.unsupportedReason });
        setQuickModalSearch('');
        setQuickContactPickerOpen(true);
        return;
      }
      if (res.cancelled || res.contacts.length === 0) {
        setContactNotice({ type: 'info', text: 'Contact selection cancelled.' });
        return;
      }

      // Persist newly picked mobile contacts into Phonebook
      const existingKeys = new Set(
        savedMobileContacts.map(c => `${c.name.toLowerCase()}__${c.smsTarget || c.phone}`)
      );
      const added = res.contacts.filter(
        c => !existingKeys.has(`${c.name.toLowerCase()}__${c.smsTarget || c.phone}`)
      );
      if (added.length > 0) {
        const merged = [...added, ...savedMobileContacts];
        setSavedMobileContacts(merged);
        saveMobileContacts(merged);
      }

      const first = res.contacts[0];
      setRecipientName(first.name);
      setRecipientPhone(first.phone);
      setActiveSubTab('compose');
      if (res.contacts.length > 1) {
        setRecipientQueue(
          res.contacts.map(c => ({ name: c.name, phone: c.phone, sent: false }))
        );
      }
      setContactNotice({
        type: 'success',
        text: `Selected ${first.name} (${first.phone})${
          res.contacts.length > 1 ? ` + ${res.contacts.length - 1} more queued` : ''
        } from mobile contacts.`
      });
    } finally {
      setPickingContacts(false);
    }
  };

  const handleVcfFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = parseVCardContacts(txt);
      if (parsed.length === 0) {
        setContactNotice({ type: 'error', text: 'No phone numbers found inside that .vcf file.' });
        return;
      }
      const existingKeys = new Set(
        savedMobileContacts.map(c => `${c.name.toLowerCase()}__${c.smsTarget || c.phone}`)
      );
      const fresh = parsed.filter(
        c => !existingKeys.has(`${c.name.toLowerCase()}__${c.smsTarget || c.phone}`)
      );
      const merged = [...fresh, ...savedMobileContacts];
      setSavedMobileContacts(merged);
      saveMobileContacts(merged);

      if (!recipientPhone && parsed[0]) {
        setRecipientName(parsed[0].name);
        setRecipientPhone(parsed[0].phone);
      }
      setContactNotice({
        type: 'success',
        text: `Loaded ${parsed.length} mobile contacts from ${file.name} (${fresh.length} new saved).`
      });
    } catch {
      setContactNotice({ type: 'error', text: 'Could not read the selected .vcf contacts file.' });
    }
  };

  const handleAssignContactGroup = (
    contact: Pick<MobileContactRecord, 'name' | 'phone' | 'smsTarget'>,
    group: ContactGroupType | 'general'
  ) => {
    const key = getContactGroupKey(contact);
    const next = { ...contactGroupAssignments };
    if (group === 'general') {
      delete next[key];
    } else {
      next[key] = group;
    }
    setContactGroupAssignments(next);
    saveContactGroupAssignments(next);
  };

  const resetContactForm = () => {
    setEditingContactTarget(null);
    setNewContactName('');
    setNewContactPhone('');
    setNewContactRole('Customer / Party');
    setNewContactLocation('');
    setNewContactGroup('vip_customers');
    setShowAddContactForm(false);
  };

  const openAddContactForm = () => {
    setEditingContactTarget(null);
    setNewContactName('');
    setNewContactPhone('');
    setNewContactRole('Customer / Party');
    setNewContactLocation('');
    setNewContactGroup(contactGroupFilter !== 'all' ? contactGroupFilter : 'vip_customers');
    setShowAddContactForm(true);
  };

  const openEditContact = (contact: MobileContactRecord) => {
    setEditingContactTarget(contact);
    setNewContactName(contact.name);
    setNewContactPhone(contact.phone);
    setNewContactRole(contact.roleLabel || 'Saved Contact');
    setNewContactLocation(contact.locationOrDetail || '');
    setNewContactGroup(resolveContactGroup(contact, contactGroupAssignments));
    setShowAddContactForm(true);
  };

  const handleSaveManualContact = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newContactName.trim();
    const cleanPhone = newContactPhone.trim();
    if (!cleanName || !cleanPhone) return;
    const norm = normalizeSmsPhoneEntry(cleanPhone);

    // Editing an existing contact
    if (editingContactTarget) {
      if (editingContactTarget.source === 'mobile' || editingContactTarget.source === 'manual') {
        const updatedRec: MobileContactRecord = {
          ...editingContactTarget,
          name: cleanName,
          phone: norm.cleanDisplay,
          smsTarget: norm.smsTarget || norm.cleanDisplay,
          roleLabel: newContactRole.trim() || editingContactTarget.roleLabel || 'Saved Contact',
          locationOrDetail: newContactLocation.trim() || undefined
        };
        const next = savedMobileContacts.map(c =>
          c.id === editingContactTarget.id ? updatedRec : c
        );
        setSavedMobileContacts(next);
        saveMobileContacts(next);
        handleAssignContactGroup(updatedRec, newContactGroup);
        if (recipientPhone === editingContactTarget.phone && recipientName === editingContactTarget.name) {
          setRecipientName(cleanName);
          setRecipientPhone(norm.cleanDisplay);
        }
        resetContactForm();
        setContactNotice({ type: 'success', text: `Updated ${cleanName} in Contacts Book.` });
        return;
      }

      // Editing an ERP-sourced contact (Factory, Worker, Scrap Buyer, Investor, Inquiry)
      if (onUpdateState) {
        const target = editingContactTarget;
        onUpdateState(prev => {
          if (target.source === 'factory') {
            return {
              ...prev,
              factories: (prev.factories || []).map(f =>
                f.name === target.name
                  ? {
                      ...f,
                      contact: norm.cleanDisplay,
                      location: newContactLocation.trim() || f.location
                    }
                  : f
              )
            };
          }
          if (target.source === 'worker') {
            return {
              ...prev,
              workers: (prev.workers || []).map(w =>
                w.name === target.name ? { ...w, phone: norm.cleanDisplay } : w
              )
            };
          }
          if (target.source === 'scrap') {
            return {
              ...prev,
              scrapBuyers: (prev.scrapBuyers || []).map(sb =>
                sb.name === target.name
                  ? {
                      ...sb,
                      phone: norm.cleanDisplay,
                      defaultGrade: newContactLocation.trim() || sb.defaultGrade
                    }
                  : sb
              )
            };
          }
          if (target.source === 'investor') {
            return {
              ...prev,
              investors: (prev.investors || []).map(inv =>
                inv.name === target.name
                  ? {
                      ...inv,
                      phone: norm.cleanDisplay,
                      roleOrRelation: newContactRole.trim() || inv.roleOrRelation
                    }
                  : inv
              )
            };
          }
          if (target.source === 'inquiry') {
            return {
              ...prev,
              inquiries: (prev.inquiries || []).map(inq =>
                inq.party === target.name && inq.phone === target.phone
                  ? { ...inq, party: cleanName, phone: norm.cleanDisplay }
                  : inq
              )
            };
          }
          return prev;
        });
        handleAssignContactGroup(
          {
            name: target.source === 'inquiry' ? cleanName : target.name,
            phone: norm.cleanDisplay,
            smsTarget: norm.smsTarget || norm.cleanDisplay
          },
          newContactGroup
        );
        if (recipientPhone === target.phone && recipientName === target.name) {
          setRecipientName(target.source === 'inquiry' ? cleanName : target.name);
          setRecipientPhone(norm.cleanDisplay);
        }
        resetContactForm();
        setContactNotice({ type: 'success', text: `Updated ${target.name} contact details.` });
        return;
      }
    }

    // Creating a new saved contact
    const newRec: MobileContactRecord = {
      id: `manual_${Date.now()}`,
      name: cleanName,
      phone: norm.cleanDisplay,
      smsTarget: norm.smsTarget || norm.cleanDisplay,
      source: 'manual',
      roleLabel: newContactRole.trim() || 'Saved Contact',
      locationOrDetail: newContactLocation.trim() || undefined,
      savedAt: new Date().toISOString()
    };
    const next = [newRec, ...savedMobileContacts];
    setSavedMobileContacts(next);
    saveMobileContacts(next);
    handleAssignContactGroup(newRec, newContactGroup);
    setRecipientName(newRec.name);
    setRecipientPhone(newRec.phone);
    resetContactForm();
    setContactNotice({ type: 'success', text: `Saved ${newRec.name} to Contacts Book.` });
  };

  const handleDeleteSavedContact = (id: string) => {
    const next = savedMobileContacts.filter(c => c.id !== id);
    setSavedMobileContacts(next);
    saveMobileContacts(next);
    if (editingContactTarget?.id === id) {
      resetContactForm();
    }
  };

  const selectRecipient = (contact: { name: string; phone: string }) => {
    setRecipientName(contact.name);
    setRecipientPhone(contact.phone);
    setActiveSubTab('compose');
  };

  const addToRecipientQueue = (contact: { name: string; phone: string }) => {
    const norm = normalizeSmsPhoneEntry(contact.phone);
    const target = norm.smsTarget || norm.cleanDisplay;
    if (!target) return;
    setRecipientQueue(prev => {
      if (prev.some(item => normalizeSmsPhoneEntry(item.phone).smsTarget === target)) {
        return prev;
      }
      return [...prev, { name: contact.name, phone: contact.phone, sent: false }];
    });
  };

  const handleDispatchSms = async (targetName?: string, targetPhone?: string, queueIdx?: number) => {
    const text = messageBody.trim();
    if (!text) return;
    const phoneToUse = (targetPhone !== undefined ? targetPhone : recipientPhone).trim();
    const nameToUse = (targetName !== undefined ? targetName : recipientName).trim() || 'Recipient';
    const norm = normalizeSmsPhoneEntry(phoneToUse);
    const smsTarget = norm.smsTarget || formatSmsRecipient(norm.phoneDigits, phoneToUse);

    let deliveryStatus: SmsDeliveryStatus = 'sent';
    try {
      await shareCustomTextViaSms({
        message: text,
        smsTarget
      });
    } catch {
      deliveryStatus = 'failed';
    }

    const updatedLog = appendSmsDispatchHistory({
      recipientName: nameToUse,
      recipientPhone: smsTarget || phoneToUse || 'No Number (Selected in SMS App)',
      ledgerCategory,
      ledgerLabel: generatedLedgerData.ledgerTitle,
      message: text,
      deliveryStatus
    });
    setDispatchHistory(updatedLog);

    if (typeof queueIdx === 'number' && deliveryStatus !== 'failed') {
      setRecipientQueue(prev =>
        prev.map((q, idx) => (idx === queueIdx ? { ...q, sent: true } : q))
      );
    }

    setDispatchBanner(
      deliveryStatus === 'failed'
        ? `Failed to open SMS app for ${nameToUse}. Marked as Failed in log.`
        : smsTarget
        ? `Opened SMS app for ${nameToUse} (${smsTarget}).`
        : 'Opened SMS app — choose your recipient inside Messages.'
    );
    window.setTimeout(() => setDispatchBanner(null), 4500);
  };

  const handleChangeLogStatus = (logId: string, nextStatus: SmsDeliveryStatus) => {
    setDispatchHistory(updateSmsDispatchStatus(logId, nextStatus));
  };

  const handleDispatchWhatsApp = async () => {
    const text = messageBody.trim();
    if (!text) return;
    const phoneDigits = formatWhatsAppPhone(recipientPhone);
    const url = buildWhatsAppShareUrl(text, phoneDigits);
    await openExternalUrl(url, 'whatsapp');
  };

  const handleCopyText = async () => {
    if (!messageBody.trim()) return;
    try {
      await navigator.clipboard.writeText(messageBody);
      setCopiedSuccess(true);
      window.setTimeout(() => setCopiedSuccess(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  // Template CRUD
  const openCreateTemplate = () => {
    setEditingTemplateId(null);
    setTplLabel('');
    setTplCategory(ledgerCategory);
    setTplCustomerType(SMS_CUSTOMER_TYPES[0]);
    setTplBody('{brand} - {ledger}\nAccount: {party}\n{summary}');
    setTemplateEditorOpen(true);
  };

  const openEditTemplate = (tpl: LedgerSmsTemplate) => {
    setEditingTemplateId(tpl.id);
    setTplLabel(tpl.label);
    setTplCategory(tpl.category);
    setTplCustomerType(tpl.customerType);
    setTplBody(tpl.body);
    setTemplateEditorOpen(true);
  };

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplLabel.trim() || !tplBody.trim()) return;
    const entry: LedgerSmsTemplate = {
      id: editingTemplateId || `tpl_${Date.now()}`,
      label: tplLabel.trim(),
      category: tplCategory,
      customerType: tplCustomerType,
      body: tplBody.trim(),
      isCustom: true
    };
    const next = editingTemplateId
      ? templates.map(t => (t.id === editingTemplateId ? entry : t))
      : [...templates, entry];
    setTemplates(next);
    saveLedgerSmsTemplates(next);
    setSelectedTemplateId(entry.id);
    setIsMessageEditedManually(false);
    setTemplateEditorOpen(false);
  };

  const handleDeleteTemplate = (id: string) => {
    const next = templates.filter(t => t.id !== id);
    const safeNext = next.length > 0 ? next : loadLedgerSmsTemplates();
    setTemplates(safeNext);
    saveLedgerSmsTemplates(safeNext);
    if (selectedTemplateId === id) {
      setSelectedTemplateId('raw_summary');
    }
  };

  const handleDownloadSmsCsv = () => {
    const logsToExport = visibleHistoryLogs;
    const contactsToExport = filteredContacts;

    const headers = [
      'Record Type',
      'Date / Time',
      'Name',
      'Phone Number',
      'Category / Role',
      'Ledger / Location',
      'Delivery Status / Source',
      'Message'
    ];

    const logRows: (string | number)[][] = logsToExport.map(log => [
      'SMS Log',
      new Date(log.timestamp).toLocaleString(),
      log.recipientName,
      log.recipientPhone,
      log.ledgerCategory,
      log.ledgerLabel,
      (log.deliveryStatus || 'sent').toUpperCase(),
      log.message
    ]);

    const contactRows: (string | number)[][] = contactsToExport.map(c => [
      'Contact',
      c.savedAt ? new Date(c.savedAt).toLocaleString() : '-',
      c.name,
      c.phone,
      c.roleLabel || c.source,
      c.locationOrDetail || '-',
      c.source === 'mobile' || c.source === 'manual'
        ? 'Phone / Saved Contact'
        : `ERP Directory (${c.source})`,
      ''
    ]);

    const allRows = [...logRows, ...contactRows];
    if (allRows.length === 0) {
      setContactNotice({
        type: 'info',
        text: 'No SMS logs or contacts match the current filters to export.'
      });
      return;
    }

    downloadCSV(
      `sms_logs_and_contacts_${todayISO()}.csv`,
      headers,
      allRows,
      `Exported ${logRows.length} SMS logs and ${contactRows.length} contacts on ${todayISO()}`
    );

    setContactNotice({
      type: 'success',
      text: `Exported ${logRows.length} SMS logs and ${contactRows.length} contacts to CSV.`
    });
  };

  return (
    <div className="sms-hub-view max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 pb-24">
      {/* Hidden vCard (.vcf) file input */}
      <input
        ref={vcfInputRef}
        type="file"
        accept=".vcf,text/vcard,text/x-vcard"
        onChange={handleVcfFileImport}
        className="hidden"
      />

      {/* Page Header & Segmented Sub-Tab Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-[var(--steel-line)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--text-dim)] mb-1">
            <span>Cellular Messaging</span>
            <span aria-hidden="true">·</span>
            <span>{unifiedContacts.length} Contacts Indexed</span>
            <span aria-hidden="true">·</span>
            <span>{dispatchHistory.length} Sent Logs</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text)] flex items-center gap-2.5">
            <MessageSquare className="text-[var(--yellow)] shrink-0" size={22} />
            <span>
              {language === 'ur' ? 'ایس ایم ایس مینجمنٹ اور موبائل روابط' : 'SMS Management & Mobile Contacts Hub'}
            </span>
          </h1>
        </div>

        {/* Sub-tab Switcher + Quick Open Mobile Contacts Action */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
            <button
              type="button"
              onClick={() => setActiveSubTab('compose')}
              className={`px-3 py-2 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeSubTab === 'compose'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Compose & Send
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('contacts')}
              className={`px-3 py-2 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeSubTab === 'contacts'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Contacts Book ({unifiedContacts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('templates_history')}
              className={`px-3 py-2 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                activeSubTab === 'templates_history'
                  ? 'bg-[var(--yellow)] text-black shadow-xs'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              Templates & Log ({dispatchHistory.length})
            </button>
          </div>

          <button
            type="button"
            id="sms-hub-pick-mobile-contacts-btn"
            onClick={handlePickFromMobileContacts}
            disabled={pickingContacts}
            className="h-10 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-2 transition active:scale-95 cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-60"
          >
            <Smartphone size={15} />
            <span>{pickingContacts ? 'Opening Contacts...' : 'Pick from Mobile Contacts'}</span>
          </button>

          <button
            type="button"
            id="sms-hub-download-csv-btn"
            onClick={handleDownloadSmsCsv}
            disabled={visibleHistoryLogs.length === 0 && filteredContacts.length === 0}
            className="h-10 px-3.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] text-xs font-bold flex items-center gap-2 transition active:scale-95 cursor-pointer whitespace-nowrap shadow-xs disabled:opacity-50"
          >
            <Download size={15} className="text-[var(--yellow)]" />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {/* Real-Time Global Search Bar (Contacts & SMS Logs by Name or Phone) */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] pointer-events-none"
          />
          <input
            id="sms-hub-realtime-search"
            type="search"
            value={hubSearchQuery}
            onChange={e => setHubSearchQuery(e.target.value)}
            placeholder="Search contacts and SMS logs in real time by name or phone number..."
            aria-label="Search contacts and SMS logs by name or phone number"
            className="w-full h-10 pl-10 pr-9 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] placeholder:text-[var(--text-dim)] focus:outline-none focus:border-[var(--yellow)]"
          />
          {hubSearchQuery && (
            <button
              type="button"
              onClick={() => setHubSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <select
              id="sms-hub-contact-group-select"
              aria-label="Organize and filter contacts by group"
              value={contactGroupFilter}
              onChange={e => setContactGroupFilter(e.target.value as 'all' | ContactGroupType)}
              className="h-9 px-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--yellow)] tabular-nums"
            >
              <option value="all">All Contact Groups ({unifiedContacts.length})</option>
              <option value="vip_customers">VIP Customers ({contactGroupCounts.vip_customers})</option>
              <option value="factory_supervisors">
                Factory Supervisors ({contactGroupCounts.factory_supervisors})
              </option>
              <option value="raw_material_suppliers">
                Raw Material Suppliers ({contactGroupCounts.raw_material_suppliers})
              </option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-semibold tabular-nums">
            <button
              type="button"
              onClick={() => setActiveSubTab('contacts')}
              className={`px-2.5 py-1.5 rounded-lg border transition cursor-pointer flex items-center gap-1.5 ${
                activeSubTab === 'contacts'
                  ? 'bg-[var(--panel-raised)] border-[var(--yellow)] text-[var(--text)]'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <BookUser size={13} className="text-[var(--yellow)]" />
              <span>Contacts ({globalSearchedContacts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('templates_history')}
              className={`px-2.5 py-1.5 rounded-lg border transition cursor-pointer flex items-center gap-1.5 ${
                activeSubTab === 'templates_history'
                  ? 'bg-[var(--panel-raised)] border-[var(--yellow)] text-[var(--text)]'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <History size={13} className="text-[var(--yellow)]" />
              <span>Logs ({searchedDispatchHistory.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Contact Picker / Import Status Banner */}
      {contactNotice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border text-xs ${
            contactNotice.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
              : contactNotice.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-300'
              : 'bg-sky-500/10 border-sky-500/35 text-sky-700 dark:text-sky-300'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {contactNotice.type === 'success' ? (
              <CheckCircle2 size={15} className="shrink-0" />
            ) : (
              <AlertCircle size={15} className="shrink-0" />
            )}
            <span>{contactNotice.text}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => vcfInputRef.current?.click()}
              className="px-3 py-1.5 rounded-md bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] font-semibold hover:border-[var(--yellow)] transition cursor-pointer flex items-center gap-1.5"
            >
              <Upload size={13} />
              <span>Import .vcf File</span>
            </button>
            <button
              type="button"
              onClick={() => setContactNotice(null)}
              className="p-1 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: COMPOSE & DISPATCH SMS ==================== */}
      {activeSubTab === 'compose' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT 7 COLS: Ledger Data Selection + Message Composer */}
          <div className="lg:col-span-7 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 space-y-5">
            {/* Step 1: Select Any Ledger Topic */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text)]">
                  1. Select Ledger Data to Send
                </h2>
                <span className="text-xs text-[var(--text-dim)]">
                  Tap any ledger category below
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {LEDGER_CATEGORY_ITEMS.map(item => {
                  const active = ledgerCategory === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setLedgerCategory(item.id);
                        setSelectedAccountKey('__first__');
                        setLedgerMode('summary');
                        setIsMessageEditedManually(false);
                      }}
                      className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-left text-xs font-semibold transition cursor-pointer min-h-[42px] ${
                        active
                          ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold shadow-xs'
                          : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)]/60'
                      }`}
                    >
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Account / Scope & Mode Selectors */}
            <div className="pt-4 border-t border-[var(--steel-line)] grid grid-cols-1 sm:grid-cols-2 gap-3">
              {accountOptions.length > 0 && ledgerMode !== 'all_overview' && !(ledgerCategory === 'raw_material' && ledgerMode === 'pending_or_stock') && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-dim)] mb-1.5">
                    Select Account / Party
                  </label>
                  <select
                    value={resolvedAccountKey}
                    onChange={e => {
                      setSelectedAccountKey(e.target.value);
                      setIsMessageEditedManually(false);
                    }}
                    className="w-full h-10 px-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  >
                    {accountOptions.map(opt => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--text-dim)] mb-1.5">
                  Report Format
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLedgerMode('summary');
                      setIsMessageEditedManually(false);
                    }}
                    className={`flex-1 h-10 px-2.5 rounded-lg border text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      ledgerMode === 'summary'
                        ? 'bg-sky-500/15 border-sky-500 text-sky-700 dark:text-sky-300'
                        : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    Account Summary
                  </button>

                  {(ledgerCategory === 'factories' || ledgerCategory === 'raw_material') && (
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerMode('pending_or_stock');
                        setIsMessageEditedManually(false);
                      }}
                      className={`flex-1 h-10 px-2.5 rounded-lg border text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        ledgerMode === 'pending_or_stock'
                          ? 'bg-sky-500/15 border-sky-500 text-sky-700 dark:text-sky-300'
                          : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      {ledgerCategory === 'factories' ? 'Pending Orders' : 'Store Stock'}
                    </button>
                  )}

                  {(ledgerCategory === 'factories' ||
                    ledgerCategory === 'raw_material' ||
                    ledgerCategory === 'labour' ||
                    ledgerCategory === 'paint' ||
                    ledgerCategory === 'scrap' ||
                    ledgerCategory === 'investors') && (
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerMode('all_overview');
                        setIsMessageEditedManually(false);
                      }}
                      className={`flex-1 h-10 px-2.5 rounded-lg border text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        ledgerMode === 'all_overview'
                          ? 'bg-sky-500/15 border-sky-500 text-sky-700 dark:text-sky-300'
                          : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      All Accounts
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Matched Party Phone Shortcut + Options Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 px-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs">
              <label className="flex items-center gap-2 cursor-pointer select-none text-[var(--text)] font-medium">
                <input
                  type="checkbox"
                  checked={includeRecentEntries}
                  onChange={e => {
                    setIncludeRecentEntries(e.target.checked);
                    setIsMessageEditedManually(false);
                  }}
                  className="accent-[var(--yellow)] w-4 h-4 rounded"
                />
                <span>Include recent ledger entries</span>
              </label>

              <div className="flex items-center gap-2">
                <span className="text-[var(--text-dim)]">Template:</span>
                <select
                  value={selectedTemplateId}
                  onChange={e => {
                    setSelectedTemplateId(e.target.value);
                    setIsMessageEditedManually(false);
                  }}
                  className="h-8 px-2.5 rounded-md bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)]"
                >
                  <option value="raw_summary">Standard Ledger Summary</option>
                  {templates.map(tpl => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.label} ({tpl.customerType})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('templates_history')}
                  className="h-8 px-2.5 rounded-md bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text-dim)] hover:text-[var(--yellow)] font-semibold transition cursor-pointer flex items-center gap-1"
                  title="Manage SMS Templates"
                >
                  <Settings size={13} />
                  <span>Templates</span>
                </button>
              </div>
            </div>

            {/* Matched Saved Phone Number Prompt */}
            {matchedLedgerContact && matchedLedgerContact.phone !== recipientPhone && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs">
                <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                  Saved number found for <strong>{matchedLedgerContact.name}</strong>:{' '}
                  <span className="font-mono tabular-nums">{matchedLedgerContact.phone}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRecipientName(matchedLedgerContact.name);
                    setRecipientPhone(matchedLedgerContact.phone);
                  }}
                  className="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition cursor-pointer whitespace-nowrap"
                >
                  Use Number
                </button>
              </div>
            )}

            {/* Step 3: Live Editable SMS Message */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-[var(--text)]">
                  2. SMS Message Preview (Editable)
                </label>
                <div className="flex items-center gap-3 text-xs text-[var(--text-dim)] font-mono tabular-nums">
                  <span>
                    {smsMetrics.chars} chars · {smsMetrics.segments} SMS{' '}
                    {smsMetrics.isUnicode ? '(Unicode)' : '(Standard)'}
                  </span>
                  {isMessageEditedManually && (
                    <button
                      type="button"
                      onClick={() => setIsMessageEditedManually(false)}
                      className="text-amber-600 dark:text-amber-400 hover:underline font-sans font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw size={12} />
                      <span>Reset from Ledger</span>
                    </button>
                  )}
                </div>
              </div>

              <textarea
                rows={9}
                value={messageBody}
                onChange={e => {
                  setMessageBody(e.target.value);
                  setIsMessageEditedManually(true);
                }}
                placeholder="Select a ledger category above or type any custom SMS update..."
                className="w-full p-3.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] focus:outline-none text-xs sm:text-sm font-mono leading-relaxed text-[var(--text)] resize-y"
              />
            </div>

            {dispatchBanner && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={15} className="shrink-0" />
                <span>{dispatchBanner}</span>
              </div>
            )}

            {/* Dispatch Action Bar */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => handleDispatchSms()}
                disabled={!messageBody.trim()}
                className="flex-1 min-w-[200px] h-11 px-5 rounded-lg bg-[var(--yellow)] hover:brightness-105 text-black font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer shadow-xs disabled:opacity-50"
              >
                <Send size={15} />
                <span>
                  {recipientPhone.trim()
                    ? `Send via Cellular SMS (${recipientName || recipientPhone})`
                    : 'Open Cellular SMS App'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDispatchWhatsApp}
                disabled={!messageBody.trim()}
                className="h-11 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <MessageCircle size={15} />
                <span>WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleCopyText}
                disabled={!messageBody.trim()}
                className="h-11 px-4 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {copiedSuccess ? <Check size={14} className="text-emerald-500" /> : <ClipboardCopy size={14} />}
                <span>{copiedSuccess ? 'Copied' : 'Copy Text'}</span>
              </button>
            </div>
          </div>

          {/* RIGHT 5 COLS: Mobile Contact Picker, Recipient Input & Batch Queue */}
          <div className="lg:col-span-5 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text)] flex items-center gap-2">
                <BookUser size={16} className="text-sky-500" />
                <span>3. Select Recipient (Anyone)</span>
              </h2>
              <button
                type="button"
                onClick={() => setActiveSubTab('contacts')}
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
              >
                Full Directory →
              </button>
            </div>

            {/* Direct Device Contacts Launcher */}
            <div className="p-3.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handlePickFromMobileContacts}
                  disabled={pickingContacts}
                  className="flex-1 min-w-[165px] h-10 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap"
                >
                  <Smartphone size={15} />
                  <span>{pickingContacts ? 'Opening...' : 'Pick from Mobile Contacts'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => vcfInputRef.current?.click()}
                  className="h-10 px-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  title="Import phone contacts exported as .vcf file"
                >
                  <Upload size={13} />
                  <span>Import .vcf</span>
                </button>
              </div>
              <p className="text-[11px] text-[var(--text-dim)] leading-snug">
                {contactsPickerSupported
                  ? 'Tap to open your phone Contacts app directly and load any person or number for SMS.'
                  : 'Use Mobile Chrome/APK for direct phone contacts, import a .vcf file, or type/pick any number below.'}
              </p>
            </div>

            {/* Active Recipient Name & Phone Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-dim)] mb-1">
                  Recipient Name (Optional)
                </label>
                <input
                  type="text"
                  value={recipientName}
                  onChange={e => setRecipientName(e.target.value)}
                  placeholder="e.g. Tariq / Dealer"
                  className="w-full h-10 px-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-dim)] mb-1">
                  Mobile Number (+92 / 03...)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="tel"
                    value={recipientPhone}
                    onChange={e => setRecipientPhone(e.target.value)}
                    placeholder="0300-1234567"
                    className="w-full h-10 px-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                  {recipientPhone.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        addToRecipientQueue({
                          name: recipientName.trim() || recipientPhone.trim(),
                          phone: recipientPhone.trim()
                        })
                      }
                      title="Add to Multi-Recipient SMS Queue"
                      className="h-10 px-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] text-xs font-bold cursor-pointer shrink-0"
                    >
                      <Plus size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Multi-Recipient SMS Dispatch Queue (if populated) */}
            {recipientQueue.length > 0 && (
              <div className="pt-3 border-t border-[var(--steel-line)] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--text)]">
                    Multi-Recipient Queue ({recipientQueue.filter(q => q.sent).length}/{recipientQueue.length} sent)
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecipientQueue([])}
                    className="text-rose-500 hover:underline font-semibold cursor-pointer"
                  >
                    Clear Queue
                  </button>
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {recipientQueue.map((q, idx) => (
                    <div
                      key={`${q.phone}_${idx}`}
                      className="sms-contact-item flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)]/60 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text)] truncate">{q.name}</div>
                        <div className="text-[11px] font-mono tabular-nums text-[var(--text-dim)]">{q.phone}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDispatchSms(q.name, q.phone, idx)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                            q.sent
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                              : 'bg-[var(--yellow)] text-black'
                          }`}
                        >
                          {q.sent ? 'Resend' : 'Send SMS'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRecipientQueue(prev => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-[var(--text-dim)] hover:text-rose-500 cursor-pointer"
                          aria-label="Remove from queue"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Pick Contacts List (ERP Parties + Saved Mobile Contacts) */}
            <div className="pt-3 border-t border-[var(--steel-line)] space-y-2.5">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="text"
                  value={quickRecipientSearch}
                  onChange={e => setQuickRecipientSearch(e.target.value)}
                  placeholder="Search saved mobile or ledger numbers..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
              </div>

              {quickPickContacts.length === 0 ? (
                <div className="py-5 text-center text-xs text-[var(--text-dim)] space-y-2">
                  <p>No matching contacts with phone numbers.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubTab('contacts');
                      setShowAddContactForm(true);
                    }}
                    className="px-3 py-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-semibold cursor-pointer"
                  >
                    + Add New Contact
                  </button>
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--steel-line)]/60 border border-[var(--steel-line)] rounded-lg">
                  {quickPickContacts.map(c => {
                    const isSelected = recipientPhone === c.phone && recipientName === c.name;
                    const badge = getContactIndustrialBadge(c);
                    return (
                      <div
                        key={c.id}
                        className={`sms-contact-item flex items-center justify-between gap-2 px-3 py-2 text-xs ${
                          isSelected ? 'bg-[var(--yellow)]/12' : 'hover:bg-[var(--panel-raised)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectRecipient({ name: c.name, phone: c.phone })}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-[var(--text)] truncate">{c.name}</span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded-full border text-[10px] font-bold tracking-wide uppercase shrink-0 whitespace-nowrap ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-dim)] truncate mt-0.5">
                            <span className="font-mono tabular-nums text-[var(--text)]">{c.phone}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{c.roleLabel || c.source}</span>
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => addToRecipientQueue({ name: c.name, phone: c.phone })}
                            title="Add to batch queue"
                            className="p-1.5 rounded-md hover:bg-[var(--panel)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                          >
                            <Plus size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => selectRecipient({ name: c.name, phone: c.phone })}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                              isSelected
                                ? 'bg-[var(--yellow)] text-black'
                                : 'bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)]'
                            }`}
                          >
                            {isSelected ? 'Active' : 'Select'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: MOBILE CONTACTS & ERP DIRECTORY ==================== */}
      {activeSubTab === 'contacts' && (
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--text)]">
                Mobile & Business Contacts Directory
              </h2>
              <p className="text-xs text-[var(--text-dim)] mt-0.5">
                Open your phone Contacts app, import a .vcf export, or pick any Factory, Labour Worker, Scrap Buyer, or Investor.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePickFromMobileContacts}
                disabled={pickingContacts}
                className="h-10 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center gap-2 transition cursor-pointer whitespace-nowrap"
              >
                <Smartphone size={14} />
                <span>{pickingContacts ? 'Opening...' : 'Pick from Mobile Contacts'}</span>
              </button>
              <button
                type="button"
                onClick={() => vcfInputRef.current?.click()}
                className="h-10 px-3.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <Upload size={14} />
                <span>Import .vcf</span>
              </button>
              <button
                type="button"
                onClick={() => (showAddContactForm && !editingContactTarget ? resetContactForm() : openAddContactForm())}
                className="h-10 px-3.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <UserPlus size={14} />
                <span>Add Contact</span>
              </button>
            </div>
          </div>

          {showAddContactForm && (
            <form
              onSubmit={handleSaveManualContact}
              className="p-3.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--text)]">
                  {editingContactTarget
                    ? `Edit Contact Details — ${editingContactTarget.name}`
                    : 'Add New Contact'}
                </span>
                {editingContactTarget &&
                  editingContactTarget.source !== 'mobile' &&
                  editingContactTarget.source !== 'manual' && (
                    <span className="text-[11px] text-[var(--text-dim)]">
                      Updates linked ERP ledger record directly
                    </span>
                  )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                <input
                  type="text"
                  required
                  value={newContactName}
                  onChange={e => setNewContactName(e.target.value)}
                  disabled={
                    Boolean(editingContactTarget) &&
                    editingContactTarget?.source !== 'mobile' &&
                    editingContactTarget?.source !== 'manual' &&
                    editingContactTarget?.source !== 'inquiry'
                  }
                  placeholder="Contact / Party Name"
                  className="h-10 px-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] disabled:opacity-65"
                />
                <input
                  type="tel"
                  required
                  value={newContactPhone}
                  onChange={e => setNewContactPhone(e.target.value)}
                  placeholder="Mobile Number (e.g. 03001234567)"
                  className="h-10 px-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)]"
                />
                <select
                  aria-label="Contact group"
                  value={newContactGroup}
                  onChange={e => setNewContactGroup(e.target.value as ContactGroupType | 'general')}
                  className="h-10 px-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] cursor-pointer"
                >
                  <option value="vip_customers">{CONTACT_GROUP_LABELS.vip_customers}</option>
                  <option value="factory_supervisors">{CONTACT_GROUP_LABELS.factory_supervisors}</option>
                  <option value="raw_material_suppliers">{CONTACT_GROUP_LABELS.raw_material_suppliers}</option>
                  <option value="general">General / Unassigned</option>
                </select>
                <input
                  type="text"
                  value={newContactRole}
                  onChange={e => setNewContactRole(e.target.value)}
                  disabled={
                    Boolean(editingContactTarget) &&
                    editingContactTarget?.source !== 'mobile' &&
                    editingContactTarget?.source !== 'manual' &&
                    editingContactTarget?.source !== 'investor'
                  }
                  placeholder="Role / Tag (e.g. Customer, Broker)"
                  className="h-10 px-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] disabled:opacity-65"
                />
                <input
                  type="text"
                  value={newContactLocation}
                  onChange={e => setNewContactLocation(e.target.value)}
                  placeholder="City / Location / Note (optional)"
                  className="h-10 px-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)]"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 h-10 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer whitespace-nowrap"
                  >
                    {editingContactTarget ? 'Update Contact' : 'Save Contact'}
                  </button>
                  <button
                    type="button"
                    onClick={resetContactForm}
                    className="h-10 px-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
              <input
                type="text"
                value={contactSearch}
                onChange={e => setContactSearch(e.target.value)}
                placeholder="Search contacts by name, phone number, or role..."
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
              />
            </div>

            <div className="inline-flex items-center p-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
              {[
                { id: 'all', label: 'All Contacts' },
                { id: 'mobile', label: 'Phone / Saved' },
                { id: 'erp', label: 'ERP Accounts' }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setContactFilterSource(tab.id as any)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    contactFilterSource === tab.id
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs border border-[var(--steel-line)]'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* High-Density Directory Table */}
          {filteredContacts.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-[var(--steel-line)] rounded-lg space-y-2.5">
              <Phone size={28} className="mx-auto text-[var(--text-dim)]" />
              <p className="text-sm font-semibold text-[var(--text)]">No contacts found</p>
              <p className="text-xs text-[var(--text-dim)] max-w-md mx-auto">
                Tap "Pick from Mobile Contacts" to pull numbers directly from your phone, import a .vcf file, or add a contact manually.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-[var(--steel-line)] rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--panel-raised)] border-b border-[var(--steel-line)] text-[var(--text-dim)]">
                    <th className="py-2.5 px-3.5 font-semibold">Contact Name</th>
                    <th className="py-2.5 px-3.5 font-semibold">Phone Number</th>
                    <th className="py-2.5 px-3.5 font-semibold">Contact Group</th>
                    <th className="py-2.5 px-3.5 font-semibold">Category / Role</th>
                    <th className="py-2.5 px-3.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--steel-line)]/60">
                  {filteredContacts.map(c => {
                    const currentGroup = resolveContactGroup(c, contactGroupAssignments);
                    const badge = getContactIndustrialBadge(c);
                    return (
                      <tr key={c.id} className="sms-contact-item hover:bg-[var(--panel-raised)]/80">
                        <td className="py-2.5 px-3.5 font-semibold text-[var(--text)]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{c.name}</span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold tracking-wide uppercase shrink-0 whitespace-nowrap ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 font-mono tabular-nums text-[var(--text)]">{c.phone}</td>
                        <td className="py-2.5 px-3.5">
                          <select
                            aria-label={`Assign group for ${c.name}`}
                            value={currentGroup}
                            onChange={e =>
                              handleAssignContactGroup(c, e.target.value as ContactGroupType | 'general')
                            }
                            className="h-8 px-2 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px] font-semibold text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--yellow)]"
                          >
                            <option value="vip_customers">{CONTACT_GROUP_LABELS.vip_customers}</option>
                            <option value="factory_supervisors">
                              {CONTACT_GROUP_LABELS.factory_supervisors}
                            </option>
                            <option value="raw_material_suppliers">
                              {CONTACT_GROUP_LABELS.raw_material_suppliers}
                            </option>
                            <option value="general">General</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3.5 text-[var(--text-dim)]">
                          {c.roleLabel || c.source}
                          {c.locationOrDetail ? ` · ${c.locationOrDetail}` : ''}
                        </td>
                      <td className="py-2.5 px-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              addToRecipientQueue({ name: c.name, phone: c.phone });
                              setActiveSubTab('compose');
                            }}
                            className="px-2.5 py-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            + Queue
                          </button>
                          <button
                            type="button"
                            onClick={() => selectRecipient({ name: c.name, phone: c.phone })}
                            className="px-3 py-1.5 rounded-md bg-[var(--yellow)] text-black font-bold cursor-pointer whitespace-nowrap flex items-center gap-1"
                          >
                            <Send size={12} />
                            <span>Send SMS</span>
                          </button>
                          {(c.source === 'mobile' || c.source === 'manual' || Boolean(onUpdateState)) && (
                            <button
                              type="button"
                              onClick={() => openEditContact(c)}
                              title="Edit contact details"
                              aria-label={`Edit ${c.name}`}
                              className="p-1.5 rounded-md text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)] cursor-pointer"
                            >
                              <Edit2 size={13} />
                            </button>
                          )}
                          {(c.source === 'mobile' || c.source === 'manual') && (
                            <button
                              type="button"
                              onClick={() => handleDeleteSavedContact(c.id)}
                              title="Remove saved contact"
                              aria-label={`Delete ${c.name}`}
                              className="p-1.5 rounded-md text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: TEMPLATES & DISPATCH HISTORY ==================== */}
      {activeSubTab === 'templates_history' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Templates Column */}
          <div className="lg:col-span-6 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--text)]">Custom Ledger SMS Templates</h2>
                <p className="text-xs text-[var(--text-dim)]">
                  Create reusable message formats for reminders, wages, raw suppliers & stock updates.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateTemplate}
                className="h-9 px-3.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus size={14} />
                <span>New Template</span>
              </button>
            </div>

            {templateEditorOpen && (
              <form
                onSubmit={handleSaveTemplate}
                className="p-4 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-dim)] mb-1">
                      Template Title
                    </label>
                    <input
                      type="text"
                      required
                      value={tplLabel}
                      onChange={e => setTplLabel(e.target.value)}
                      placeholder="e.g. Monthly Factory Reminder"
                      className="w-full h-9 px-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-dim)] mb-1">
                      Customer / Audience Type
                    </label>
                    <select
                      value={tplCustomerType}
                      onChange={e => setTplCustomerType(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)]"
                    >
                      {SMS_CUSTOMER_TYPES.map(ct => (
                        <option key={ct} value={ct}>
                          {ct}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-semibold text-[var(--text-dim)]">
                      Message Body with Dynamic Tokens
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {['{brand}', '{party}', '{ledger}', '{summary}', '{balance}', '{date}'].map(tok => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => setTplBody(prev => `${prev}${prev.endsWith('\n') || !prev ? '' : ' '}${tok}`)}
                          className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] font-mono text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                        >
                          +{tok}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    required
                    value={tplBody}
                    onChange={e => setTplBody(e.target.value)}
                    className="w-full p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setTemplateEditorOpen(false)}
                    className="h-9 px-3 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text-dim)] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer"
                  >
                    Save Template
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-[var(--steel-line)]/60 border border-[var(--steel-line)] rounded-lg">
              {templates.map(tpl => (
                <div key={tpl.id} className="p-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-bold text-[var(--text)]">{tpl.label}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--text-dim)]">{tpl.customerType}</span>
                    </div>
                    <p className="text-[11px] font-mono text-[var(--text-dim)] whitespace-pre-line line-clamp-3">
                      {tpl.body}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTemplateId(tpl.id);
                        setIsMessageEditedManually(false);
                        setActiveSubTab('compose');
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-[var(--yellow)] text-black font-bold text-[11px] cursor-pointer"
                    >
                      Use
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditTemplate(tpl)}
                      title="Edit template"
                      className="p-1.5 rounded-md text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <Edit2 size={13} />
                    </button>
                    {templates.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        title="Delete template"
                        className="p-1.5 rounded-md text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Dispatch Log Column */}
          <div className="lg:col-span-6 bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History size={16} className="text-[var(--yellow)]" />
                <div>
                  <h2 className="text-sm font-bold text-[var(--text)]">SMS Delivery History Log</h2>
                  <p className="text-xs text-[var(--text-dim)] tabular-nums">
                    {dispatchHistory.length} recorded SMS dispatches
                  </p>
                </div>
              </div>
              {dispatchHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem('falcon_sms_dispatch_history_v1');
                    setDispatchHistory([]);
                  }}
                  className="text-xs text-rose-500 hover:underline font-semibold cursor-pointer"
                >
                  Clear Log
                </button>
              )}
            </div>

            {/* Quick Category Filter Pill Bar */}
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter SMS logs by category"
            >
              {(
                [
                  { id: 'all', label: 'All', icon: <History size={12} /> },
                  { id: 'customer', label: 'Customer', icon: <User size={12} /> },
                  { id: 'factory', label: 'Factory', icon: <FactoryIcon size={12} /> },
                  { id: 'raw_material', label: 'Raw Material', icon: <Layers size={12} /> },
                  { id: 'labour', label: 'Labour', icon: <Users size={12} /> },
                  { id: 'scrap', label: 'Scrap', icon: <Recycle size={12} /> }
                ] as const
              ).map(pill => {
                const count =
                  pill.id === 'all'
                    ? searchedDispatchHistory.length
                    : searchedDispatchHistory.filter(l => matchesHistoryCategory(l, pill.id)).length;
                const active = historyCategoryFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setHistoryCategoryFilter(pill.id)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap tabular-nums ${
                      active
                        ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold shadow-xs'
                        : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)]/60'
                    }`}
                  >
                    {pill.icon}
                    <span>{pill.label}</span>
                    <span className={active ? 'text-black/75' : 'text-[var(--text-dim)]'}>
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Delivery Status Filter Strip */}
            {dispatchHistory.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center p-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'sent', label: 'Sent' },
                      { id: 'delivered', label: 'Delivered' },
                      { id: 'failed', label: 'Failed' }
                    ] as const
                  ).map(tab => {
                    const count =
                      tab.id === 'all'
                        ? categoryFilteredHistory.length
                        : categoryFilteredHistory.filter(l => (l.deliveryStatus || 'sent') === tab.id).length;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setHistoryStatusFilter(tab.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap tabular-nums ${
                          historyStatusFilter === tab.id
                            ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs border border-[var(--steel-line)]'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        {tab.label} ({count})
                      </button>
                    );
                  })}
                </div>
                {(historyCategoryFilter !== 'all' || historyStatusFilter !== 'all' || hubSearchQuery.trim() !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryCategoryFilter('all');
                      setHistoryStatusFilter('all');
                      setHubSearchQuery('');
                    }}
                    className="text-[11px] font-semibold text-[var(--yellow)] hover:underline cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            )}

            {dispatchHistory.length === 0 ? (
              <div className="py-12 text-center border border-dashed border-[var(--steel-line)] rounded-lg space-y-2">
                <Clock size={26} className="mx-auto text-[var(--text-dim)]" />
                <p className="text-xs font-semibold text-[var(--text)]">No SMS dispatches logged yet</p>
                <p className="text-[11px] text-[var(--text-dim)]">
                  Messages dispatched via Compose & Send will appear here with Sent, Delivered, or Failed status.
                </p>
              </div>
            ) : visibleHistoryLogs.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-[var(--steel-line)] rounded-lg space-y-2">
                <Search size={24} className="mx-auto text-[var(--text-dim)]" />
                <p className="text-xs font-semibold text-[var(--text)]">
                  No SMS logs match the active search or filters
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setHistoryCategoryFilter('all');
                    setHistoryStatusFilter('all');
                    setHubSearchQuery('');
                  }}
                  className="px-3 py-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] font-semibold text-[var(--text)] cursor-pointer"
                >
                  Show All Logs
                </button>
              </div>
            ) : (
              <div className="max-h-[520px] overflow-auto border border-[var(--steel-line)] rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] text-[var(--text-dim)]">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Recipient</th>
                      <th className="py-2.5 px-3 font-semibold">Ledger & Message</th>
                      <th className="py-2.5 px-3 font-semibold">Delivery Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--steel-line)]/60">
                    {visibleHistoryLogs.map(log => {
                        const status: SmsDeliveryStatus = log.deliveryStatus || 'sent';
                        const statusMeta =
                          status === 'delivered'
                            ? {
                                label: 'Delivered',
                                textCls: 'text-emerald-700 dark:text-emerald-400',
                                icon: <CheckCircle2 size={13} className="shrink-0" />
                              }
                            : status === 'failed'
                            ? {
                                label: 'Failed',
                                textCls: 'text-rose-600 dark:text-rose-400',
                                icon: <AlertCircle size={13} className="shrink-0" />
                              }
                            : {
                                label: 'Sent',
                                textCls: 'text-sky-700 dark:text-sky-400',
                                icon: <Check size={13} className="shrink-0" />
                              };

                        return (
                          <tr
                            key={log.id}
                            className="align-top hover:bg-[var(--panel-raised)]/50 transition-colors"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-bold text-[var(--text)]">{log.recipientName}</div>
                              <div className="text-[11px] font-mono tabular-nums text-[var(--text-dim)]">
                                {log.recipientPhone}
                              </div>
                              <div className="text-[10px] text-[var(--text-dim)] tabular-nums mt-0.5">
                                {new Date(log.timestamp).toLocaleString()}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 min-w-[180px] max-w-[260px]">
                              <div className="text-[11px] font-semibold text-[var(--text)] mb-0.5">
                                {log.ledgerLabel}
                              </div>
                              <p className="text-[11px] font-mono text-[var(--text-dim)] whitespace-pre-line line-clamp-2">
                                {log.message}
                              </p>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="space-y-1.5">
                                <div
                                  className={`inline-flex items-center gap-1.5 font-bold text-xs ${statusMeta.textCls}`}
                                >
                                  {statusMeta.icon}
                                  <span>{statusMeta.label}</span>
                                </div>
                                <div>
                                  <select
                                    aria-label={`Delivery status for ${log.recipientName}`}
                                    value={status}
                                    onChange={e =>
                                      handleChangeLogStatus(log.id, e.target.value as SmsDeliveryStatus)
                                    }
                                    className="h-7 px-2 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px] font-semibold text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--yellow)]"
                                  >
                                    <option value="sent">Sent</option>
                                    <option value="delivered">Delivered</option>
                                    <option value="failed">Failed</option>
                                  </select>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setRecipientName(log.recipientName);
                                  setRecipientPhone(
                                    log.recipientPhone === 'No Number (Selected in SMS App)'
                                      ? ''
                                      : log.recipientPhone
                                  );
                                  setMessageBody(log.message);
                                  setIsMessageEditedManually(true);
                                  setActiveSubTab('compose');
                                }}
                                className="px-2.5 py-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] font-semibold text-[var(--text)] cursor-pointer"
                              >
                                Load & Resend
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Mobile / Saved Contacts Picker Modal (Fallback & Instant Selector) */}
      {quickContactPickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-lg bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-4 py-3.5 border-b border-[var(--steel-line)] flex items-center justify-between gap-2 bg-[var(--panel-raised)]">
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone size={17} className="text-sky-500 shrink-0" />
                <h3 className="text-sm font-bold text-[var(--text)] truncate">
                  Pick Recipient Contact
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickContactPickerOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                aria-label="Close contact picker"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
                  <input
                    type="text"
                    value={quickModalSearch}
                    onChange={e => setQuickModalSearch(e.target.value)}
                    placeholder="Search contact name or number..."
                    className="w-full h-10 pl-9 pr-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => vcfInputRef.current?.click()}
                  className="h-10 px-3 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Upload size={13} />
                  <span>Import .vcf</span>
                </button>
              </div>

              <div className="divide-y divide-[var(--steel-line)]/60 border border-[var(--steel-line)] rounded-lg max-h-80 overflow-y-auto">
                {unifiedContacts
                  .filter(c => {
                    const q = quickModalSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      c.name.toLowerCase().includes(q) ||
                      c.phone.toLowerCase().includes(q) ||
                      (c.roleLabel || '').toLowerCase().includes(q)
                    );
                  })
                  .map(c => {
                    const badge = getContactIndustrialBadge(c);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          selectRecipient({ name: c.name, phone: c.phone });
                          setQuickContactPickerOpen(false);
                        }}
                        className="sms-contact-item w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--panel-raised)] cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-bold text-[var(--text)] truncate">{c.name}</span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded-full border text-[10px] font-bold tracking-wide uppercase shrink-0 whitespace-nowrap ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-dim)] truncate mt-0.5">
                            <span className="font-mono tabular-nums text-[var(--text)]">{c.phone}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{c.roleLabel || c.source}</span>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-md bg-[var(--yellow)] text-black text-[11px] font-bold shrink-0">
                          Select
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
