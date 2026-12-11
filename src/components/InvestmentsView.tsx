import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Calculator,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  CreditCard,
  Download,
  Edit2,
  Eye,
  FileText,
  History,
  Image as ImageIcon,
  Info,
  Landmark,
  Loader2,
  Pause,
  PenTool,
  Phone,
  PieChart as PieChartIcon,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  Wallet,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import {
  AppLanguage,
  AppState,
  DividendBasisMode,
  DividendPoolSource,
  DividendSchedule,
  InvestmentEntryType,
  InvestmentProofAttachment,
  InvestmentRecord,
  InvestorProfile
} from '../types';
import { fmt, todayISO, downloadCSV, exportTablePDF } from '../utils/helpers';
import { computeSystemFinancials } from '../utils/mathEngine';
import {
  computeCapitalProfitSplit,
  computeDividendScheduleDistribution,
  computeInvestmentPortfolioSummary,
  computeInvestorCumulativeTimeline,
  computeInvestorRunningPassbook,
  getMonthlyScheduleStatus,
  InvestorFinancialSummary,
  ProfitShareBasis
} from '../utils/investmentMath';
import {
  captureVideoFrameAsDataUrl,
  compressProductImageFile
} from '../utils/productImage';
import { getDocumentFromVault, saveDocumentToVault } from '../utils/documentVault';
import { CustomerSignaturePad } from './CustomerSignaturePad';
import { generateInvestorStatementPdf } from '../utils/investorStatementPdf';

interface InvestmentsViewProps {
  state: AppState;
  language: AppLanguage;
  companyName: string;
  onSaveInvestor: (investor: Omit<InvestorProfile, 'id' | 'createdAt'>, existingId?: string) => string;
  onDeleteInvestor: (investorId: string) => void;
  onAddInvestmentRecord: (record: Omit<InvestmentRecord, 'id'>) => void;
  onUpdateInvestmentRecord: (recordId: string, updated: Partial<InvestmentRecord>) => void;
  onToggleReverseInvestment: (recordId: string) => void;
  onDeleteInvestmentRecord: (recordId: string) => void;
  onSaveDividendSchedule: (schedule: Omit<DividendSchedule, 'id' | 'createdAt'>, existingId?: string) => void;
  onDeleteDividendSchedule: (scheduleId: string) => void;
  onToggleDividendScheduleActive: (scheduleId: string) => void;
  onRunDividendScheduleNow: (scheduleId: string) => { executed: boolean; totalPaid: number };
  onSavePortfolioMemo?: (memo: string) => void;
}

const PARTNER_PALETTE = [
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#0EA5E9', // Sky
  '#8B5CF6', // Violet
  '#EC4899', // Pink
  '#14B8A6', // Teal
  '#F97316', // Orange
  '#6366F1'  // Indigo
];

const TYPE_META: Record<
  InvestmentEntryType,
  { label: string; colorClass: string; bgClass: string; borderClass: string }
> = {
  investment: {
    label: 'Investment Inflow',
    colorClass: 'text-emerald-600 dark:text-emerald-400',
    bgClass: 'bg-emerald-500/12',
    borderClass: 'border-emerald-500/35'
  },
  payback: {
    label: 'Principal Payback',
    colorClass: 'text-amber-600 dark:text-amber-400',
    bgClass: 'bg-amber-500/12',
    borderClass: 'border-amber-500/35'
  },
  profit_payout: {
    label: 'Profit Payout',
    colorClass: 'text-sky-600 dark:text-sky-400',
    bgClass: 'bg-sky-500/12',
    borderClass: 'border-sky-500/35'
  }
};

function getInitials(name: string): string {
  const parts = (name || 'IN').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export const InvestmentsView: React.FC<InvestmentsViewProps> = ({
  state,
  companyName,
  onSaveInvestor,
  onDeleteInvestor,
  onAddInvestmentRecord,
  onUpdateInvestmentRecord,
  onToggleReverseInvestment,
  onDeleteInvestmentRecord,
  onSaveDividendSchedule,
  onDeleteDividendSchedule,
  onToggleDividendScheduleActive,
  onRunDividendScheduleNow,
  onSavePortfolioMemo
}) => {
  const investors = state.investors || [];
  const investments = state.investments || [];
  const dividendSchedules = state.dividendSchedules || [];

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | InvestmentEntryType>('all');
  const [investorFilter, setInvestorFilter] = useState<string>('all');
  const [ledgerTab, setLedgerTab] = useState<'ledger' | 'proof_gallery'>('ledger');
  const [galleryFileFilter, setGalleryFileFilter] = useState<'all' | 'image' | 'pdf'>('all');
  const [galleryModeFilter, setGalleryModeFilter] = useState<'all' | 'full' | 'installment'>('all');
  const [proofVaultDataMap, setProofVaultDataMap] = useState<Record<string, string>>({});
  const [periodView, setPeriodView] = useState<'all' | 'monthly' | 'yearly'>('all');
  const [profitBasis, setProfitBasis] = useState<ProfitShareBasis>('net_after_deductions');
  const [secondaryChartMode, setSecondaryChartMode] = useState<'monthly_flow' | 'pool_split'>('monthly_flow');
  const [allocationBarMode, setAllocationBarMode] = useState<'capital' | 'profit_share'>('capital');
  const [timelineInvestorId, setTimelineInvestorId] = useState<string>('all');
  const [timelineViewMode, setTimelineViewMode] = useState<'cumulative' | 'periodic'>('cumulative');
  const [timelineGranularity, setTimelineGranularity] = useState<'auto' | 'daily' | 'monthly'>('auto');

  // Capital-Based Profit-Split Calculator State
  const [calcCustomProfit, setCalcCustomProfit] = useState<string | null>(null);
  const [calcOwnerRetainedPct, setCalcOwnerRetainedPct] = useState<number>(0);
  const [calcExcludedInvestorIds, setCalcExcludedInvestorIds] = useState<string[]>([]);
  const [calcPayoutMode, setCalcPayoutMode] = useState<'remaining_due' | 'full_share'>('remaining_due');
  const [calcDeductFromProfit, setCalcDeductFromProfit] = useState<boolean>(true);
  const [calcBatchMethod, setCalcBatchMethod] = useState<string>('Bank');
  const [calcNotice, setCalcNotice] = useState<string | null>(null);
  const [generatingPdfInvestorId, setGeneratingPdfInvestorId] = useState<string | null>(null);
  const [quickStatementInvestorId, setQuickStatementInvestorId] = useState<string>('');

  // Monthly Dividend Scheduler State
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<DividendSchedule | null>(null);
  const [schedName, setSchedName] = useState('Monthly Partner Dividend');
  const [schedDay, setSchedDay] = useState<number>(1);
  const [schedStartMonth, setSchedStartMonth] = useState<string>(() => todayISO().slice(0, 7));
  const [schedPoolSource, setSchedPoolSource] = useState<DividendPoolSource>('live_net_profit');
  const [schedFixedAmount, setSchedFixedAmount] = useState<string>('50000');
  const [schedBasisMode, setSchedBasisMode] = useState<DividendBasisMode>('capital_pro_rata');
  const [schedOwnerRetainedPct, setSchedOwnerRetainedPct] = useState<number>(0);
  const [schedIncludeAllInvestors, setSchedIncludeAllInvestors] = useState<boolean>(true);
  const [schedSelectedIds, setSchedSelectedIds] = useState<string[]>([]);
  const [schedMethod, setSchedMethod] = useState<string>('Bank');
  const [schedSubtractFromProfit, setSchedSubtractFromProfit] = useState<boolean>(true);
  const [schedAutoExecute, setSchedAutoExecute] = useState<boolean>(true);
  const [schedIsActive, setSchedIsActive] = useState<boolean>(true);
  const [schedNotice, setSchedNotice] = useState<string | null>(null);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<string[]>([]);
  const [confirmDeleteScheduleId, setConfirmDeleteScheduleId] = useState<string | null>(null);

  // Quick-Action Profit Payout Distribution Modal State
  const [isQuickPayoutModalOpen, setIsQuickPayoutModalOpen] = useState(false);
  const [qpMode, setQpMode] = useState<'distribution' | 'single'>('distribution');
  const [qpPoolAmount, setQpPoolAmount] = useState<string>('');
  const [qpSplitBasis, setQpSplitBasis] = useState<
    'capital_pro_rata' | 'agreed_share' | 'equal_split' | 'custom'
  >('capital_pro_rata');
  const [qpExcludedIds, setQpExcludedIds] = useState<string[]>([]);
  const [qpCustomAmounts, setQpCustomAmounts] = useState<Record<string, string>>({});
  const [qpSingleInvestorId, setQpSingleInvestorId] = useState<string>('');
  const [qpSingleAmount, setQpSingleAmount] = useState<string>('');
  const [qpDate, setQpDate] = useState<string>(todayISO());
  const [qpMethod, setQpMethod] = useState<string>('Bank');
  const [qpRefNo, setQpRefNo] = useState<string>('');
  const [qpNote, setQpNote] = useState<string>('');
  const [qpSubtractFromProfit, setQpSubtractFromProfit] = useState<boolean>(true);
  const [quickPayoutNotice, setQuickPayoutNotice] = useState<string | null>(null);

  // Inline Executive Memo / Portfolio Note State
  const savedPortfolioMemo = state.investmentPortfolioMemo || '';
  const [memoDraft, setMemoDraft] = useState<string>(savedPortfolioMemo);
  const [memoJustSaved, setMemoJustSaved] = useState(false);

  useEffect(() => {
    setMemoDraft(state.investmentPortfolioMemo || '');
  }, [state.investmentPortfolioMemo]);

  const handleSaveMemoDraft = useCallback(
    (nextVal?: string) => {
      const valueToSave = (nextVal !== undefined ? nextVal : memoDraft).trim();
      if (valueToSave === savedPortfolioMemo.trim()) {
        setMemoDraft(savedPortfolioMemo);
        return;
      }
      onSavePortfolioMemo?.(valueToSave);
      setMemoDraft(valueToSave);
      setMemoJustSaved(true);
      window.setTimeout(() => setMemoJustSaved(false), 2000);
    },
    [memoDraft, savedPortfolioMemo, onSavePortfolioMemo]
  );

  const handleClearMemoDraft = useCallback(() => {
    setMemoDraft('');
    if (savedPortfolioMemo) {
      onSavePortfolioMemo?.('');
    }
    setMemoJustSaved(false);
  }, [savedPortfolioMemo, onSavePortfolioMemo]);

  // Modals & Drawers
  const [isInvestorModalOpen, setIsInvestorModalOpen] = useState(false);
  const [editingInvestor, setEditingInvestor] = useState<InvestorProfile | null>(null);
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<InvestmentRecord | null>(null);
  const [inspectedInvestorId, setInspectedInvestorId] = useState<string | null>(null);
  const [previewSignatureData, setPreviewSignatureData] = useState<{
    title: string;
    signatureUrl: string;
    subtitle?: string;
  } | null>(null);

  // Investor Profile Form State
  const [invName, setInvName] = useState('');
  const [invPhone, setInvPhone] = useState('');
  const [invCnic, setInvCnic] = useState('');
  const [invAddress, setInvAddress] = useState('');
  const [invRole, setInvRole] = useState('Capital Partner');
  const [invSharePct, setInvSharePct] = useState('');
  const [invAgreementDate, setInvAgreementDate] = useState(todayISO());
  const [invNotes, setInvNotes] = useState('');
  const [invPhotoUrl, setInvPhotoUrl] = useState<string | undefined>(undefined);
  const [invSignatureUrl, setInvSignatureUrl] = useState<string | undefined>(undefined);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const photoFileRef = useRef<HTMLInputElement>(null);
  const signFileRef = useRef<HTMLInputElement>(null);

  // Transaction Record Form State
  const [recInvestorId, setRecInvestorId] = useState('');
  const [recType, setRecType] = useState<InvestmentEntryType>('investment');
  const [recDate, setRecDate] = useState(todayISO());
  const [recAmount, setRecAmount] = useState('');
  const [recMethod, setRecMethod] = useState('Cash');
  const [recRefNo, setRecRefNo] = useState('');
  const [recNote, setRecNote] = useState('');
  const [recSubtractFromProfit, setRecSubtractFromProfit] = useState(true);
  const [recSignatureUrl, setRecSignatureUrl] = useState<string | undefined>(undefined);
  const [recPaymentMode, setRecPaymentMode] = useState<'full' | 'installment'>('full');
  const [recInstallmentLabel, setRecInstallmentLabel] = useState('');
  const [recProofAttachment, setRecProofAttachment] = useState<InvestmentProofAttachment | undefined>(
    undefined
  );
  const [recProofError, setRecProofError] = useState<string | null>(null);
  const [isProcessingProof, setIsProcessingProof] = useState(false);
  const recProofInputRef = useRef<HTMLInputElement>(null);

  // Proof of Investment Viewer Modal State
  const [viewingProofRecord, setViewingProofRecord] = useState<InvestmentRecord | null>(null);
  const [viewerProofDataUrl, setViewerProofDataUrl] = useState<string>('');
  const [viewerPdfBlobUrl, setViewerPdfBlobUrl] = useState<string | null>(null);
  const [isLoadingProofDoc, setIsLoadingProofDoc] = useState(false);
  const [proofZoomIdx, setProofZoomIdx] = useState(1); // 0:75%, 1:100%, 2:125%, 3:150%, 4:200%
  const [proofRotationDeg, setProofRotationDeg] = useState<0 | 90 | 180 | 270>(0);

  useEffect(() => {
    if (!viewingProofRecord?.proofAttachment) {
      setViewerProofDataUrl('');
      setIsLoadingProofDoc(false);
      return;
    }
    setProofZoomIdx(1);
    setProofRotationDeg(0);
    const direct = viewingProofRecord.proofAttachment.fileData || '';
    if (direct) {
      setViewerProofDataUrl(direct);
      setIsLoadingProofDoc(false);
      return;
    }
    const vaultId = viewingProofRecord.proofAttachment.docVaultId;
    if (vaultId) {
      setIsLoadingProofDoc(true);
      getDocumentFromVault(vaultId)
        .then(blob => {
          setViewerProofDataUrl(blob || '');
          setIsLoadingProofDoc(false);
        })
        .catch(() => {
          setViewerProofDataUrl('');
          setIsLoadingProofDoc(false);
        });
    } else {
      setViewerProofDataUrl('');
    }
  }, [viewingProofRecord]);

  useEffect(() => {
    const isPdf =
      viewingProofRecord?.proofAttachment?.fileType === 'pdf' ||
      viewerProofDataUrl.startsWith('data:application/pdf');
    if (!isPdf || !viewerProofDataUrl) {
      setViewerPdfBlobUrl(null);
      return;
    }
    let objectUrl: string | null = null;
    try {
      const commaIdx = viewerProofDataUrl.indexOf(',');
      if (commaIdx !== -1 && viewerProofDataUrl.slice(0, commaIdx).includes('base64')) {
        const b64 = viewerProofDataUrl.slice(commaIdx + 1);
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: 'application/pdf' });
        objectUrl = URL.createObjectURL(blob);
        setViewerPdfBlobUrl(objectUrl);
      } else {
        setViewerPdfBlobUrl(viewerProofDataUrl);
      }
    } catch {
      setViewerPdfBlobUrl(viewerProofDataUrl);
    }
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [viewingProofRecord, viewerProofDataUrl]);

  useEffect(() => {
    if (!viewingProofRecord && !isQuickPayoutModalOpen && !isRecordModalOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (viewingProofRecord) {
        setViewingProofRecord(null);
      } else if (isQuickPayoutModalOpen) {
        setIsQuickPayoutModalOpen(false);
      } else if (isRecordModalOpen) {
        setEditingRecord(null);
        setIsRecordModalOpen(false);
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [viewingProofRecord, isQuickPayoutModalOpen, isRecordModalOpen]);

  const allProofRecords = useMemo(
    () =>
      investments
        .filter(rec => !!rec.proofAttachment && !rec.isReversed)
        .slice()
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [investments]
  );

  const filteredProofRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allProofRecords.filter(rec => {
      if (investorFilter !== 'all' && rec.investorId !== investorFilter) return false;
      if (galleryFileFilter !== 'all' && rec.proofAttachment?.fileType !== galleryFileFilter) {
        return false;
      }
      if (galleryModeFilter === 'full' && rec.paymentMode === 'installment') return false;
      if (galleryModeFilter === 'installment' && rec.paymentMode !== 'installment') return false;
      if (q) {
        const hay = `${rec.investorName} ${rec.purposeOrNote} ${rec.method} ${rec.referenceNo || ''} ${rec.installmentLabel || ''} ${rec.proofAttachment?.fileName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allProofRecords, searchQuery, investorFilter, galleryFileFilter, galleryModeFilter]);

  useEffect(() => {
    if (ledgerTab !== 'proof_gallery' || allProofRecords.length === 0) return;
    let cancelled = false;
    const missing = allProofRecords.filter(
      r => r.proofAttachment && !r.proofAttachment.fileData && r.proofAttachment.docVaultId && !proofVaultDataMap[r.proofAttachment.docVaultId]
    );
    if (missing.length === 0) return;
    Promise.all(
      missing.map(async r => {
        const vid = r.proofAttachment!.docVaultId!;
        const data = await getDocumentFromVault(vid);
        return { vid, data };
      })
    ).then(results => {
      if (cancelled) return;
      const updates: Record<string, string> = {};
      for (const item of results) {
        if (item.data) updates[item.vid] = item.data;
      }
      if (Object.keys(updates).length > 0) {
        setProofVaultDataMap(prev => ({ ...prev, ...updates }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ledgerTab, allProofRecords, proofVaultDataMap]);

  // Stop live webcam cleanly on unmount or modal close
  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {}
      });
      cameraStreamRef.current = null;
    }
    setIsCameraOpen(false);
  };

  useEffect(() => {
    if (!isInvestorModalOpen) {
      stopCamera();
    }
    return () => stopCamera();
  }, [isInvestorModalOpen]);

  useEffect(() => {
    if (!isCameraOpen || !cameraStreamRef.current || !videoRef.current) return;
    videoRef.current.srcObject = cameraStreamRef.current;
    videoRef.current.play().catch(() => {});
  }, [isCameraOpen]);

  // Real-time financial accounting
  const sysFin = useMemo(
    () => computeSystemFinancials(state, periodView, periodView),
    [state, periodView]
  );

  const monthlySysFin = useMemo(
    () => computeSystemFinancials(state, 'monthly', 'monthly'),
    [state]
  );

  const portfolio = useMemo(
    () =>
      computeInvestmentPortfolioSummary({
        investors,
        investments,
        operatingProfitBeforeInvestments: sysFin.periodOperatingProfitBeforeInvestments,
        profitShareBasis: profitBasis
      }),
    [investors, investments, sysFin.periodOperatingProfitBeforeInvestments, profitBasis]
  );

  const [isGrowthTooltipOpen, setIsGrowthTooltipOpen] = useState(false);
  const growthTooltipRef = useRef<HTMLDivElement>(null);
  const heroStatsRef = useRef<HTMLDivElement>(null);

  const handleHeroStatsMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = heroStatsRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const ry = ((px - 0.5) * 3.2).toFixed(2);
    const rx = ((0.5 - py) * 3.2).toFixed(2);
    el.style.setProperty('--hero-rx', `${rx}deg`);
    el.style.setProperty('--hero-ry', `${ry}deg`);
    el.style.setProperty('--hero-gx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--hero-gy', `${(py * 100).toFixed(1)}%`);
  }, []);

  const handleHeroStatsMouseLeave = useCallback(() => {
    const el = heroStatsRef.current;
    if (!el) return;
    el.style.setProperty('--hero-rx', '0deg');
    el.style.setProperty('--hero-ry', '0deg');
    el.style.setProperty('--hero-gx', '50%');
    el.style.setProperty('--hero-gy', '50%');
  }, []);

  useEffect(() => {
    if (!isGrowthTooltipOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (growthTooltipRef.current && !growthTooltipRef.current.contains(e.target as Node)) {
        setIsGrowthTooltipOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsGrowthTooltipOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isGrowthTooltipOpen]);

  const portfolioReturnValue =
    portfolio.totalProfitPayouts + portfolio.totalRemainingProfitPayableAll;
  const portfolioGrowthRatePct =
    portfolio.totalInvestedCapital > 0
      ? Math.round((portfolioReturnValue / portfolio.totalInvestedCapital) * 1000) / 10
      : 0;

  const momPortfolioStats = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const prevDate = new Date(curYear, curMonth - 2, 1);
    const curKey = `${curYear}-${String(curMonth).padStart(2, '0')}`;
    const prevKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    let prevBase = 0;
    let curDelta = 0;
    let curMonthInvested = 0;
    let curMonthProfitPayout = 0;
    let earliestMonthKey: string | null = null;

    for (const pt of portfolio.monthlyFlows) {
      if (!pt.monthKey || pt.monthKey === 'Other') continue;
      if (!earliestMonthKey || pt.monthKey < earliestMonthKey) {
        earliestMonthKey = pt.monthKey;
      }
      const inv = pt.invested || 0;
      const payout = pt.profitPayout || 0;
      const netAddition = inv + payout;
      if (pt.monthKey <= prevKey) {
        prevBase += netAddition;
      } else if (pt.monthKey <= curKey) {
        curDelta += netAddition;
        if (pt.monthKey === curKey) {
          curMonthInvested += inv;
          curMonthProfitPayout += payout;
        }
      }
    }

    const curTotal = prevBase + curDelta;
    const growthPct =
      prevBase > 0
        ? Math.round((curDelta / prevBase) * 1000) / 10
        : curDelta > 0
        ? 100
        : 0;

    let monthsElapsed = 1;
    if (earliestMonthKey) {
      const [ey, em] = earliestMonthKey.split('-').map(Number);
      if (ey && em) {
        monthsElapsed = Math.max(1, (curYear - ey) * 12 + (curMonth - em) + 1);
      }
    }

    const totalRatio =
      portfolio.totalInvestedCapital > 0
        ? Math.max(-0.99, portfolioReturnValue / portfolio.totalInvestedCapital)
        : 0;
    const cmgrRatio = Math.pow(1 + totalRatio, 1 / monthsElapsed) - 1;
    const cmgrPct = Math.round(cmgrRatio * 10000) / 100;
    const cagrRatio = Math.pow(1 + cmgrRatio, 12) - 1;
    const cagrPct =
      Math.abs(cagrRatio) > 99
        ? Math.round(cagrRatio * 100)
        : Math.round(cagrRatio * 1000) / 10;

    return {
      curKey,
      prevKey,
      prevBase,
      curDelta,
      curTotal,
      curMonthInvested,
      curMonthProfitPayout,
      earliestMonthKey: earliestMonthKey || curKey,
      monthsElapsed,
      cmgrPct,
      cagrPct,
      growthPct
    };
  }, [portfolio.monthlyFlows, portfolio.totalInvestedCapital, portfolioReturnValue]);

  const [hoveredSparkIdx, setHoveredSparkIdx] = useState<number | null>(null);

  const sixMonthSparkline = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const monthKeys: { key: string; label: string }[] = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(curYear, curMonth - 1 - offset, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = `${monthNames[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`;
      monthKeys.push({ key, label });
    }

    const monthlyAddMap = new Map<string, number>();
    let baselineBeforeWindow = 0;
    const firstWindowKey = monthKeys[0].key;

    for (const pt of portfolio.monthlyFlows) {
      if (!pt.monthKey || pt.monthKey === 'Other') continue;
      const addVal = (pt.invested || 0) + (pt.profitPayout || 0);
      if (pt.monthKey < firstWindowKey) {
        baselineBeforeWindow += addVal;
      } else {
        monthlyAddMap.set(pt.monthKey, (monthlyAddMap.get(pt.monthKey) || 0) + addVal);
      }
    }

    let running = baselineBeforeWindow;
    const rawPoints = monthKeys.map(({ key, label }) => {
      const monthDelta = monthlyAddMap.get(key) || 0;
      running += monthDelta;
      return {
        key,
        label,
        value: running,
        delta: monthDelta
      };
    });

    const values = rawPoints.map(p => p.value);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const span = maxVal - minVal;

    const width = 220;
    const height = 36;
    const padX = 6;
    const padY = 5;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;

    const points = rawPoints.map((pt, idx) => {
      const x = padX + (idx / (rawPoints.length - 1)) * usableW;
      const y =
        span > 0
          ? padY + usableH - ((pt.value - minVal) / span) * usableH
          : maxVal > 0
          ? height / 2
          : height - padY;
      return {
        ...pt,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10
      };
    });

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
      .join(' ');
    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`
        : '';

    const startVal = rawPoints[0]?.value || 0;
    const endVal = rawPoints[rawPoints.length - 1]?.value || 0;
    const sixMonthChangePct =
      startVal > 0
        ? Math.round(((endVal - startVal) / startVal) * 1000) / 10
        : endVal > 0
        ? 100
        : 0;

    return {
      points,
      linePath,
      areaPath,
      width,
      height,
      startVal,
      endVal,
      sixMonthChangePct,
      hasData: endVal > 0 || startVal > 0
    };
  }, [portfolio.monthlyFlows]);

  const [isCompoundingDrilldownOpen, setIsCompoundingDrilldownOpen] = useState(false);
  const [selectedCompoundingMonthKey, setSelectedCompoundingMonthKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isCompoundingDrilldownOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCompoundingDrilldownOpen(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isCompoundingDrilldownOpen]);

  const monthlyCompoundingFactors = useMemo(() => {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const curKey = `${curYear}-${String(curMonth).padStart(2, '0')}`;

    const investorLookup = new Map<string, string>();
    for (const inv of investors) {
      investorLookup.set(inv.id, inv.name);
    }

    const byMonth = new Map<
      string,
      {
        invested: number;
        principalPayback: number;
        profitPayout: number;
        txCount: number;
        byInvestor: Map<
          string,
          {
            investorId: string;
            investorName: string;
            invested: number;
            principalPayback: number;
            profitPayout: number;
            txCount: number;
          }
        >;
      }
    >();
    let earliestKey: string | null = null;

    for (const pt of portfolio.monthlyFlows) {
      if (!pt.monthKey || pt.monthKey === 'Other') continue;
      if (!earliestKey || pt.monthKey < earliestKey) {
        earliestKey = pt.monthKey;
      }
      const existing = byMonth.get(pt.monthKey) || {
        invested: 0,
        principalPayback: 0,
        profitPayout: 0,
        txCount: 0,
        byInvestor: new Map()
      };
      byMonth.set(pt.monthKey, {
        ...existing,
        invested: existing.invested + (pt.invested || 0),
        principalPayback: existing.principalPayback + (pt.principalPayback || 0),
        profitPayout: existing.profitPayout + (pt.profitPayout || 0)
      });
    }

    for (const rec of investments) {
      if (rec.isReversed) continue;
      const ymMatch = (rec.date || '').trim().match(/^(\d{4})-(\d{2})/);
      if (!ymMatch) continue;
      const mKey = `${ymMatch[1]}-${ymMatch[2]}`;
      if (!earliestKey || mKey < earliestKey) earliestKey = mKey;
      const bucket = byMonth.get(mKey);
      if (!bucket) continue;
      bucket.txCount += 1;
      const invId = rec.investorId || rec.investorName || 'unknown';
      const invName = investorLookup.get(invId) || rec.investorName || 'Investor';
      const entry = bucket.byInvestor.get(invId) || {
        investorId: invId,
        investorName: invName,
        invested: 0,
        principalPayback: 0,
        profitPayout: 0,
        txCount: 0
      };
      const amt = Number(rec.amount) || 0;
      if (rec.type === 'investment') entry.invested += amt;
      else if (rec.type === 'payback') entry.principalPayback += amt;
      else if (rec.type === 'profit_payout') entry.profitPayout += amt;
      entry.txCount += 1;
      bucket.byInvestor.set(invId, entry);
    }

    const startKey = earliestKey || curKey;
    const [sy, sm] = startKey.split('-').map(Number);
    const startYear = sy || curYear;
    const startMonth = sm || curMonth;

    const allKeys: string[] = [];
    let y = startYear;
    let m = startMonth;
    let guard = 0;
    while ((y < curYear || (y === curYear && m <= curMonth)) && guard < 120) {
      allKeys.push(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      guard += 1;
    }
    if (allKeys.length === 0) {
      allKeys.push(curKey);
    }

    let runningPortfolio = 0;
    let seedBase = 0;
    let cumulativeInvested = 0;
    let cumulativeProfitPaid = 0;
    let cumulativePayback = 0;

    const rows = allKeys.map(key => {
      const [ky, km] = key.split('-').map(Number);
      const label = `${monthNames[Math.max(0, Math.min(11, (km || 1) - 1))]} '${String(ky || curYear).slice(2)}`;
      const rec = byMonth.get(key) || {
        invested: 0,
        principalPayback: 0,
        profitPayout: 0,
        txCount: 0,
        byInvestor: new Map()
      };
      const openingValue = runningPortfolio;
      const monthlyAddition = rec.invested + rec.profitPayout;
      const closingValue = openingValue + monthlyAddition;
      runningPortfolio = closingValue;

      cumulativeInvested += rec.invested;
      cumulativeProfitPaid += rec.profitPayout;
      cumulativePayback += rec.principalPayback;
      const closingActivePrincipal = Math.max(0, cumulativeInvested - cumulativePayback);
      const netCapitalDelta = rec.invested - rec.principalPayback;

      if (seedBase === 0 && closingValue > 0) {
        seedBase = closingValue;
      }

      const isSeedMonth = openingValue === 0 && closingValue > 0;
      const capitalFactor = openingValue > 0 ? rec.invested / openingValue : 0;
      const yieldFactor = openingValue > 0 ? rec.profitPayout / openingValue : 0;
      const monthlyFactor = openingValue > 0 ? closingValue / openingValue : null;
      const momPct =
        openingValue > 0
          ? Math.round(((closingValue - openingValue) / openingValue) * 10000) / 100
          : closingValue > 0
          ? 100
          : 0;
      const cumulativeMultiplier = seedBase > 0 ? closingValue / seedBase : 1;
      const annualizedMonthRatePct =
        monthlyFactor !== null && monthlyFactor > 0
          ? (Math.pow(monthlyFactor, 12) - 1) * 100
          : 0;
      const paybackRatioPct =
        cumulativeInvested > 0
          ? Math.min(100, Math.round((cumulativePayback / cumulativeInvested) * 1000) / 10)
          : 0;
      const profitYieldOnActivePct =
        closingActivePrincipal > 0
          ? Math.round((rec.profitPayout / closingActivePrincipal) * 10000) / 100
          : 0;

      const investorBreakdowns = Array.from(rec.byInvestor.values())
        .map(item => {
          const totalFlow = item.invested + item.profitPayout;
          return {
            ...item,
            totalFlow,
            shareOfMonthAdditionPct:
              monthlyAddition > 0 ? Math.round((totalFlow / monthlyAddition) * 1000) / 10 : 0
          };
        })
        .sort((a, b) => b.totalFlow + b.principalPayback - (a.totalFlow + a.principalPayback));

      return {
        monthKey: key,
        monthLabel: label,
        openingValue,
        invested: rec.invested,
        profitPayout: rec.profitPayout,
        principalPayback: rec.principalPayback,
        netCapitalDelta,
        monthlyAddition,
        closingValue,
        cumulativeInvested,
        cumulativeProfitPaid,
        cumulativePayback,
        closingActivePrincipal,
        capitalFactor,
        yieldFactor,
        monthlyFactor,
        momPct,
        cumulativeMultiplier,
        annualizedMonthRatePct,
        paybackRatioPct,
        profitYieldOnActivePct,
        txCount: rec.txCount,
        investorBreakdowns,
        isSeedMonth
      };
    });

    const latestRow = rows[rows.length - 1];
    const latestClosing = latestRow?.closingValue || 0;
    const latestActivePrincipal = latestRow?.closingActivePrincipal || 0;
    const totalPrincipalRepaid = latestRow?.cumulativePayback || 0;
    const overallMultiplier = seedBase > 0 ? latestClosing / seedBase : 1;

    return {
      rows,
      seedBase,
      latestClosing,
      latestActivePrincipal,
      totalPrincipalRepaid,
      overallMultiplier,
      monthsCount: rows.length
    };
  }, [portfolio.monthlyFlows, investments, investors]);

  const activeCompoundingRow = useMemo(() => {
    if (monthlyCompoundingFactors.rows.length === 0) return null;
    if (selectedCompoundingMonthKey) {
      const found = monthlyCompoundingFactors.rows.find(
        r => r.monthKey === selectedCompoundingMonthKey
      );
      if (found) return found;
    }
    return monthlyCompoundingFactors.rows[monthlyCompoundingFactors.rows.length - 1];
  }, [monthlyCompoundingFactors.rows, selectedCompoundingMonthKey]);

  const monthlyPortfolio = useMemo(
    () =>
      computeInvestmentPortfolioSummary({
        investors,
        investments,
        operatingProfitBeforeInvestments: monthlySysFin.periodOperatingProfitBeforeInvestments,
        profitShareBasis: 'operating_before_deductions'
      }),
    [investors, investments, monthlySysFin.periodOperatingProfitBeforeInvestments]
  );

  const investorMap = useMemo(() => {
    const map = new Map<string, InvestorProfile>();
    investors.forEach(inv => map.set(inv.id, inv));
    return map;
  }, [investors]);

  const summaryByInvestorId = useMemo(() => {
    const map = new Map<string, InvestorFinancialSummary>();
    portfolio.investorSummaries.forEach(s => map.set(s.investor.id, s));
    return map;
  }, [portfolio.investorSummaries]);

  const inspectedSummary = useMemo(
    () => (inspectedInvestorId ? summaryByInvestorId.get(inspectedInvestorId) || null : null),
    [inspectedInvestorId, summaryByInvestorId]
  );

  const inspectedPassbook = useMemo(
    () => (inspectedInvestorId ? computeInvestorRunningPassbook(investments, inspectedInvestorId) : []),
    [investments, inspectedInvestorId]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return investments
      .filter(rec => {
        if (typeFilter !== 'all' && rec.type !== typeFilter) return false;
        if (investorFilter !== 'all' && rec.investorId !== investorFilter) return false;
        if (q) {
          const hit =
            rec.investorName.toLowerCase().includes(q) ||
            (rec.purposeOrNote || '').toLowerCase().includes(q) ||
            (rec.referenceNo || '').toLowerCase().includes(q) ||
            (rec.method || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dCmp = (b.date || '').localeCompare(a.date || '');
        if (dCmp !== 0) return dCmp;
        return (b.time || '').localeCompare(a.time || '');
      });
  }, [investments, typeFilter, investorFilter, searchQuery]);

  const investorChartData = useMemo(() => {
    return portfolio.investorSummaries.map((s, idx) => ({
      name: s.investor.name.length > 15 ? `${s.investor.name.slice(0, 13)}…` : s.investor.name,
      fullName: s.investor.name,
      color: PARTNER_PALETTE[idx % PARTNER_PALETTE.length],
      Invested: s.totalInvested,
      PrincipalPaid: s.totalPrincipalPayback,
      ProfitPaid: s.totalProfitPayout,
      PrincipalDue: s.remainingPrincipalOwed,
      ProfitEntitled: s.estimatedProfitShareEntitlement,
      ProfitDue: s.remainingProfitShareOwed,
      CapitalPct: s.capitalContributionPct,
      EffectiveSharePct: s.effectiveSharePct
    }));
  }, [portfolio.investorSummaries]);

  const timelineData = useMemo(
    () =>
      computeInvestorCumulativeTimeline({
        investors,
        investments,
        selectedInvestorId: timelineInvestorId,
        granularity: timelineGranularity
      }),
    [investors, investments, timelineInvestorId, timelineGranularity]
  );

  const timelinePartnersMeta = useMemo(() => {
    return portfolio.investorSummaries.map((s, idx) => ({
      id: s.investor.id,
      name: s.investor.name,
      color: PARTNER_PALETTE[idx % PARTNER_PALETTE.length],
      totalInvested: s.totalInvested,
      totalPayout: s.totalReturned
    }));
  }, [portfolio.investorSummaries]);

  const selectedTimelinePartner = useMemo(
    () =>
      timelineInvestorId !== 'all'
        ? portfolio.investorSummaries.find(s => s.investor.id === timelineInvestorId) || null
        : null,
    [timelineInvestorId, portfolio.investorSummaries]
  );

  const allocationSegments = useMemo(() => {
    const partnerSegments = portfolio.investorSummaries
      .map((s, idx) => {
        const pct =
          allocationBarMode === 'capital'
            ? s.capitalContributionPct
            : s.agreedSharePct > 0
            ? s.agreedSharePct
            : s.capitalContributionPct;
        const amount =
          allocationBarMode === 'capital'
            ? s.totalInvested
            : s.estimatedProfitShareEntitlement;
        return {
          id: s.investor.id,
          name: s.investor.name,
          pct,
          amount,
          color: PARTNER_PALETTE[idx % PARTNER_PALETTE.length],
          modeLabel: allocationBarMode === 'capital' ? 'Capital Weight' : s.shareMode === 'agreed' ? 'Agreed Share' : 'Pro-Rata Share'
        };
      })
      .filter(seg => seg.pct > 0 || seg.amount > 0);

    return partnerSegments;
  }, [portfolio.investorSummaries, allocationBarMode]);

  const syncedDefaultProfit = Math.max(0, Math.round(sysFin.periodNetProfit));
  const calcPoolAmount = useMemo(() => {
    if (calcCustomProfit !== null) {
      const parsed = parseFloat(calcCustomProfit);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    }
    return syncedDefaultProfit;
  }, [calcCustomProfit, syncedDefaultProfit]);

  const calcDisplayInput = calcCustomProfit !== null ? calcCustomProfit : String(syncedDefaultProfit);

  const includedCalcIds = useMemo(() => {
    const excluded = new Set(calcExcludedInvestorIds);
    return portfolio.investorSummaries
      .map(s => s.investor.id)
      .filter(id => !excluded.has(id));
  }, [portfolio.investorSummaries, calcExcludedInvestorIds]);

  const splitResult = useMemo(
    () =>
      computeCapitalProfitSplit({
        investorSummaries: portfolio.investorSummaries,
        distributableProfit: calcPoolAmount,
        ownerRetainedPct: calcOwnerRetainedPct,
        includedInvestorIds: includedCalcIds
      }),
    [portfolio.investorSummaries, calcPoolAmount, calcOwnerRetainedPct, includedCalcIds]
  );

  const batchPayoutItems = useMemo(() => {
    return splitResult.rows
      .filter(r => r.included)
      .map(r => {
        const payAmount =
          calcPayoutMode === 'full_share' ? r.calculatedProfitShare : r.netPayableAfterPaid;
        return {
          ...r,
          payAmount
        };
      })
      .filter(r => r.payAmount > 0);
  }, [splitResult.rows, calcPayoutMode]);

  const batchPayoutTotal = useMemo(
    () => batchPayoutItems.reduce((sum, item) => sum + item.payAmount, 0),
    [batchPayoutItems]
  );

  const toggleCalcInvestor = (investorId: string) => {
    setCalcExcludedInvestorIds(prev =>
      prev.includes(investorId) ? prev.filter(id => id !== investorId) : [...prev, investorId]
    );
  };

  const handleToggleAllCalcInvestors = () => {
    if (calcExcludedInvestorIds.length > 0) {
      setCalcExcludedInvestorIds([]);
    } else {
      setCalcExcludedInvestorIds(portfolio.investorSummaries.map(s => s.investor.id));
    }
  };

  const handleBatchDistributeProfit = () => {
    if (batchPayoutItems.length === 0) return;
    const nowTime = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const today = todayISO();

    batchPayoutItems.forEach(item => {
      const invProfile = investorMap.get(item.investorId);
      onAddInvestmentRecord({
        investorId: item.investorId,
        investorName: item.investorName,
        type: 'profit_payout',
        date: today,
        time: nowTime,
        amount: item.payAmount,
        method: calcBatchMethod,
        purposeOrNote: `Pro-Rata Profit Split (${item.capitalWeightPct.toFixed(2)}% of ${fmt(
          splitResult.investorPoolAmount
        )} partner pool)`,
        subtractFromProfit: calcDeductFromProfit,
        attachmentSignatureUrl: invProfile?.signatureUrl
      });
    });

    setCalcNotice(
      `Recorded ${batchPayoutItems.length} profit payout${
        batchPayoutItems.length === 1 ? '' : 's'
      } totaling ${fmt(batchPayoutTotal)}.`
    );
    window.setTimeout(() => setCalcNotice(null), 5000);
  };

  // Monthly Dividend Schedule Handlers & Draft Preview
  const showScheduleNotice = (msg: string) => {
    setSchedNotice(msg);
    window.setTimeout(() => setSchedNotice(null), 5500);
  };

  const openScheduleModal = (existing?: DividendSchedule) => {
    if (existing) {
      setEditingSchedule(existing);
      setSchedName(existing.name);
      setSchedDay(existing.dayOfMonth || 1);
      setSchedStartMonth(existing.startMonth || todayISO().slice(0, 7));
      setSchedPoolSource(existing.profitPoolSource);
      setSchedFixedAmount(String(existing.fixedPoolOrAmount || 50000));
      setSchedBasisMode(existing.basisMode);
      setSchedOwnerRetainedPct(existing.ownerRetainedPct || 0);
      const hasSubset = Boolean(existing.includedInvestorIds && existing.includedInvestorIds.length > 0);
      setSchedIncludeAllInvestors(!hasSubset);
      setSchedSelectedIds(existing.includedInvestorIds || []);
      setSchedMethod(existing.method || 'Bank');
      setSchedSubtractFromProfit(existing.subtractFromProfit);
      setSchedAutoExecute(existing.autoExecuteOnDueDate);
      setSchedIsActive(existing.isActive);
    } else {
      setEditingSchedule(null);
      setSchedName(
        dividendSchedules.length === 0
          ? 'Monthly Partner Dividend'
          : `Monthly Dividend Plan #${dividendSchedules.length + 1}`
      );
      setSchedDay(1);
      setSchedStartMonth(todayISO().slice(0, 7));
      setSchedPoolSource('live_net_profit');
      setSchedFixedAmount('50000');
      setSchedBasisMode('capital_pro_rata');
      setSchedOwnerRetainedPct(0);
      setSchedIncludeAllInvestors(true);
      setSchedSelectedIds(portfolio.investorSummaries.map(s => s.investor.id));
      setSchedMethod('Bank');
      setSchedSubtractFromProfit(true);
      setSchedAutoExecute(true);
      setSchedIsActive(true);
    }
    setIsScheduleModalOpen(true);
  };

  const draftScheduleObject: DividendSchedule = useMemo(
    () => ({
      id: editingSchedule?.id || 'draft_sched',
      name: schedName.trim() || 'Monthly Partner Dividend',
      dayOfMonth: Math.max(1, Math.min(31, Number(schedDay) || 1)),
      basisMode: schedBasisMode,
      profitPoolSource: schedPoolSource,
      fixedPoolOrAmount: Math.max(0, Number(schedFixedAmount) || 0),
      ownerRetainedPct: Math.max(0, Math.min(100, Number(schedOwnerRetainedPct) || 0)),
      includedInvestorIds: schedIncludeAllInvestors ? [] : schedSelectedIds,
      method: schedMethod || 'Bank',
      subtractFromProfit: schedSubtractFromProfit,
      autoExecuteOnDueDate: schedAutoExecute,
      isActive: schedIsActive,
      startMonth: schedStartMonth || todayISO().slice(0, 7),
      lastExecutedMonth: editingSchedule?.lastExecutedMonth,
      lastExecutedAt: editingSchedule?.lastExecutedAt,
      executionHistory: editingSchedule?.executionHistory || [],
      createdAt: editingSchedule?.createdAt || new Date().toISOString()
    }),
    [
      editingSchedule,
      schedName,
      schedDay,
      schedBasisMode,
      schedPoolSource,
      schedFixedAmount,
      schedOwnerRetainedPct,
      schedIncludeAllInvestors,
      schedSelectedIds,
      schedMethod,
      schedSubtractFromProfit,
      schedAutoExecute,
      schedIsActive,
      schedStartMonth
    ]
  );

  const draftSchedulePreview = useMemo(
    () =>
      computeDividendScheduleDistribution({
        schedule: draftScheduleObject,
        investorSummaries: monthlyPortfolio.investorSummaries,
        monthlyNetProfit: monthlySysFin.periodNetProfit,
        operatingProfitBeforeInvestments: monthlySysFin.periodOperatingProfitBeforeInvestments
      }),
    [
      draftScheduleObject,
      monthlyPortfolio.investorSummaries,
      monthlySysFin.periodNetProfit,
      monthlySysFin.periodOperatingProfitBeforeInvestments
    ]
  );

  const handleSaveScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedIncludeAllInvestors && schedSelectedIds.length === 0) return;

    const payload: Omit<DividendSchedule, 'id' | 'createdAt'> = {
      name: schedName.trim() || 'Monthly Partner Dividend',
      dayOfMonth: Math.max(1, Math.min(31, Number(schedDay) || 1)),
      basisMode: schedBasisMode,
      profitPoolSource: schedPoolSource,
      fixedPoolOrAmount: Math.max(0, Number(schedFixedAmount) || 0),
      ownerRetainedPct: Math.max(0, Math.min(100, Number(schedOwnerRetainedPct) || 0)),
      includedInvestorIds: schedIncludeAllInvestors ? [] : schedSelectedIds,
      method: schedMethod || 'Bank',
      subtractFromProfit: schedSubtractFromProfit,
      autoExecuteOnDueDate: schedAutoExecute,
      isActive: schedIsActive,
      startMonth: schedStartMonth || todayISO().slice(0, 7),
      lastExecutedMonth: editingSchedule?.lastExecutedMonth,
      lastExecutedAt: editingSchedule?.lastExecutedAt,
      executionHistory: editingSchedule?.executionHistory || []
    };

    onSaveDividendSchedule(payload, editingSchedule?.id);
    setIsScheduleModalOpen(false);
    showScheduleNotice(
      editingSchedule
        ? `Updated monthly schedule "${payload.name}".`
        : `Saved monthly schedule "${payload.name}" (Day ${payload.dayOfMonth}).`
    );
  };

  const handleManualRunSchedule = (sched: DividendSchedule, projectedTotal: number, currentMonthKey: string) => {
    if (sched.lastExecutedMonth === currentMonthKey) {
      showScheduleNotice(`Already executed for ${currentMonthKey}. Duplicate payout prevented.`);
      return;
    }
    if (projectedTotal <= 0) {
      showScheduleNotice(`Projected pool for "${sched.name}" is Rs 0 right now — nothing distributed.`);
      return;
    }
    onRunDividendScheduleNow(sched.id);
    showScheduleNotice(
      `Executed "${sched.name}" for ${currentMonthKey}: distributed ${fmt(projectedTotal)} across eligible investors.`
    );
  };

  const toggleScheduleHistory = (id: string) => {
    setExpandedHistoryIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const toggleDraftScheduleInvestor = (investorId: string) => {
    setSchedSelectedIds(prev =>
      prev.includes(investorId) ? prev.filter(id => id !== investorId) : [...prev, investorId]
    );
  };

  const handleExportSplitCsv = () => {
    const headers = [
      'Investor',
      'Included',
      'Capital Contributed (Rs)',
      'Capital Weight (%)',
      'Effective Profit Pool Share (%)',
      'Calculated Profit Share (Rs)',
      'Already Paid Profit (Rs)',
      'Net Remaining Payable (Rs)',
      'Agreed Profile Share (%)',
      'Variance vs Agreed (Rs)'
    ];
    const rows = splitResult.rows.map(r => [
      r.investorName,
      r.included ? 'Included' : 'Excluded',
      r.capitalContributed,
      `${r.capitalWeightPct.toFixed(2)}%`,
      `${r.effectiveShareOfProfitPct.toFixed(2)}%`,
      r.calculatedProfitShare,
      r.alreadyPaidProfit,
      r.netPayableAfterPaid,
      r.agreedSharePct > 0 ? `${r.agreedSharePct.toFixed(2)}%` : 'Pro-Rata',
      r.agreedSharePct > 0 ? r.varianceVsAgreedAmount : 0
    ]);
    downloadCSV(
      `profit_split_calculator_${todayISO()}`,
      headers,
      rows,
      `Distributable Profit: ${fmt(splitResult.distributableProfit)} | Business Retained (${splitResult.ownerRetainedPct}%): ${fmt(splitResult.ownerRetainedAmount)} | Partner Pool (${splitResult.investorPoolPct}%): ${fmt(splitResult.investorPoolAmount)}`
    );
  };

  const handleExportSplitPdf = () => {
    const headers = [
      'Partner',
      'Capital (Rs)',
      'Cap %',
      'Share %',
      'Calculated Rs',
      'Paid Rs',
      'Net Due Rs'
    ];
    const rows = splitResult.rows
      .filter(r => r.included)
      .map(r => [
        r.investorName,
        fmt(r.capitalContributed),
        `${r.capitalWeightPct.toFixed(2)}%`,
        `${r.effectiveShareOfProfitPct.toFixed(2)}%`,
        fmt(r.calculatedProfitShare),
        fmt(r.alreadyPaidProfit),
        fmt(r.netPayableAfterPaid)
      ]);
    exportTablePDF(
      'Capital-Based Profit-Split Distribution Sheet',
      headers,
      rows,
      `profit_split_sheet_${todayISO()}.pdf`,
      'landscape',
      companyName || 'Falcon Rod Maker',
      `Distributable Pool: ${fmt(splitResult.distributableProfit)} | Retained: ${splitResult.ownerRetainedPct}% (${fmt(splitResult.ownerRetainedAmount)}) | Partner Pool: ${fmt(splitResult.investorPoolAmount)}`,
      `Included Capital: ${fmt(splitResult.includedCapitalTotal)} | Allocated: ${fmt(splitResult.totalAllocatedToInvestors)} | Net Remaining Payable: ${fmt(splitResult.totalNetPayableAfterPaid)}`
    );
  };

  // Open Investor Profile Modal (Create or Edit)
  const openInvestorModal = (profile?: InvestorProfile) => {
    setMediaError(null);
    if (profile) {
      setEditingInvestor(profile);
      setInvName(profile.name);
      setInvPhone(profile.phone || '');
      setInvCnic(profile.cnic || '');
      setInvAddress(profile.address || '');
      setInvRole(profile.roleOrRelation || 'Capital Partner');
      setInvSharePct(profile.profitSharePct !== undefined ? String(profile.profitSharePct) : '');
      setInvAgreementDate(profile.agreementDate || todayISO());
      setInvNotes(profile.notes || '');
      setInvPhotoUrl(profile.photoUrl);
      setInvSignatureUrl(profile.signatureUrl);
    } else {
      setEditingInvestor(null);
      setInvName('');
      setInvPhone('');
      setInvCnic('');
      setInvAddress('');
      setInvRole('Capital Partner');
      setInvSharePct('');
      setInvAgreementDate(todayISO());
      setInvNotes('');
      setInvPhotoUrl(undefined);
      setInvSignatureUrl(undefined);
    }
    setIsInvestorModalOpen(true);
  };

  // Open Investment / Payback Entry Modal (Create or Edit)
  const openRecordModal = (
    presetInvestorId?: string,
    presetType: InvestmentEntryType = 'investment',
    presetAmount?: number,
    existingRec?: InvestmentRecord
  ) => {
    setRecProofError(null);
    setIsProcessingProof(false);
    if (existingRec) {
      setEditingRecord(existingRec);
      setRecInvestorId(existingRec.investorId);
      setRecType(existingRec.type);
      setRecDate(existingRec.date || todayISO());
      setRecAmount(String(existingRec.amount || ''));
      setRecMethod(existingRec.method || 'Cash');
      setRecRefNo(existingRec.referenceNo || '');
      setRecNote(existingRec.purposeOrNote || '');
      setRecSubtractFromProfit(existingRec.subtractFromProfit !== false);
      setRecSignatureUrl(existingRec.attachmentSignatureUrl);
      setRecPaymentMode(existingRec.paymentMode || 'full');
      setRecInstallmentLabel(existingRec.installmentLabel || '');
      setRecProofAttachment(existingRec.proofAttachment);
      if (existingRec.proofAttachment && !existingRec.proofAttachment.fileData && existingRec.proofAttachment.docVaultId) {
        getDocumentFromVault(existingRec.proofAttachment.docVaultId).then(blob => {
          if (blob) {
            setRecProofAttachment(prev => (prev ? { ...prev, fileData: blob } : prev));
          }
        });
      }
    } else {
      setEditingRecord(null);
      const defaultId = presetInvestorId || investors[0]?.id || '';
      setRecInvestorId(defaultId);
      setRecType(presetType);
      setRecDate(todayISO());
      setRecAmount(presetAmount && presetAmount > 0 ? String(Math.round(presetAmount)) : '');
      setRecMethod('Cash');
      setRecRefNo('');
      setRecNote('');
      setRecSubtractFromProfit(true);
      setRecSignatureUrl(undefined);
      setRecPaymentMode('full');
      setRecInstallmentLabel('');
      setRecProofAttachment(undefined);
    }
    setIsRecordModalOpen(true);
  };

  // Open Quick-Action Profit Payout Distribution Modal
  const openQuickPayoutModal = () => {
    const defaultPool =
      portfolio.totalRemainingProfitPayableAll > 0
        ? Math.round(portfolio.totalRemainingProfitPayableAll)
        : Math.max(0, Math.round(sysFin.periodNetProfit));
    const firstSummary = portfolio.investorSummaries[0];

    const customMap: Record<string, string> = {};
    portfolio.investorSummaries.forEach(s => {
      customMap[s.investor.id] =
        s.remainingProfitShareOwed > 0 ? String(Math.round(s.remainingProfitShareOwed)) : '';
    });

    setQpMode(portfolio.investorSummaries.length > 1 ? 'distribution' : 'single');
    setQpPoolAmount(defaultPool > 0 ? String(defaultPool) : '');
    setQpSplitBasis('capital_pro_rata');
    setQpExcludedIds([]);
    setQpCustomAmounts(customMap);
    setQpSingleInvestorId(firstSummary?.investor.id || investors[0]?.id || '');
    setQpSingleAmount(
      firstSummary && firstSummary.remainingProfitShareOwed > 0
        ? String(Math.round(firstSummary.remainingProfitShareOwed))
        : defaultPool > 0
        ? String(defaultPool)
        : ''
    );
    setQpDate(todayISO());
    setQpMethod('Bank');
    setQpRefNo('');
    setQpNote('');
    setQpSubtractFromProfit(true);
    setIsQuickPayoutModalOpen(true);
  };

  const quickPayoutPreviewRows = useMemo(() => {
    if (qpMode === 'single') {
      const target = summaryByInvestorId.get(qpSingleInvestorId);
      if (!target) return [];
      const amt = Math.max(0, Math.round(parseFloat(qpSingleAmount) || 0));
      return [
        {
          investorId: target.investor.id,
          investorName: target.investor.name,
          sharePct: 100,
          remainingDue: target.remainingProfitShareOwed,
          payoutAmount: amt
        }
      ];
    }

    const excludedSet = new Set(qpExcludedIds);
    const includedSummaries = portfolio.investorSummaries.filter(
      s => !excludedSet.has(s.investor.id)
    );
    if (includedSummaries.length === 0) return [];

    if (qpSplitBasis === 'custom') {
      const amounts = includedSummaries.map(s =>
        Math.max(0, Math.round(parseFloat(qpCustomAmounts[s.investor.id] || '0') || 0))
      );
      const total = amounts.reduce((sum, a) => sum + a, 0);
      return includedSummaries.map((s, idx) => ({
        investorId: s.investor.id,
        investorName: s.investor.name,
        sharePct: total > 0 ? Math.round((amounts[idx] / total) * 10000) / 100 : 0,
        remainingDue: s.remainingProfitShareOwed,
        payoutAmount: amounts[idx]
      }));
    }

    const poolNum = Math.max(0, Math.round(parseFloat(qpPoolAmount) || 0));
    const preview = computeDividendScheduleDistribution({
      schedule: {
        id: 'quick_payout_draft',
        name: 'Quick Payout',
        dayOfMonth: 1,
        basisMode: qpSplitBasis,
        profitPoolSource: 'fixed_pool',
        fixedPoolOrAmount: poolNum,
        ownerRetainedPct: 0,
        includedInvestorIds: includedSummaries.map(s => s.investor.id),
        method: qpMethod,
        subtractFromProfit: qpSubtractFromProfit,
        autoExecuteOnDueDate: false,
        isActive: true,
        startMonth: todayISO().slice(0, 7),
        createdAt: ''
      },
      investorSummaries: portfolio.investorSummaries,
      monthlyNetProfit: poolNum,
      operatingProfitBeforeInvestments: poolNum
    });

    return preview.rows.map(r => ({
      investorId: r.investorId,
      investorName: r.investorName,
      sharePct: r.sharePct,
      remainingDue: summaryByInvestorId.get(r.investorId)?.remainingProfitShareOwed || 0,
      payoutAmount: r.payoutAmount
    }));
  }, [
    qpMode,
    qpSingleInvestorId,
    qpSingleAmount,
    qpExcludedIds,
    qpSplitBasis,
    qpCustomAmounts,
    qpPoolAmount,
    qpMethod,
    qpSubtractFromProfit,
    portfolio.investorSummaries,
    summaryByInvestorId
  ]);

  const quickPayoutPayableRows = useMemo(
    () => quickPayoutPreviewRows.filter(r => r.payoutAmount > 0),
    [quickPayoutPreviewRows]
  );

  const quickPayoutTotal = useMemo(
    () => quickPayoutPayableRows.reduce((sum, r) => sum + r.payoutAmount, 0),
    [quickPayoutPayableRows]
  );

  const handleToggleQuickPayoutInvestor = (investorId: string) => {
    setQpExcludedIds(prev =>
      prev.includes(investorId) ? prev.filter(id => id !== investorId) : [...prev, investorId]
    );
  };

  const handleQuickPayoutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (quickPayoutPayableRows.length === 0) return;

    const nowTime = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const entryDate = qpDate || todayISO();

    quickPayoutPayableRows.forEach(row => {
      const invProfile = investorMap.get(row.investorId);
      const defaultNote =
        qpMode === 'single'
          ? 'Instant Profit Payout'
          : qpSplitBasis === 'custom'
          ? `Instant Profit Distribution (${row.sharePct}%)`
          : `Instant Profit Split (${row.sharePct}% · ${
              qpSplitBasis === 'capital_pro_rata'
                ? 'Pro-Rata Capital'
                : qpSplitBasis === 'agreed_share'
                ? 'Agreed Share'
                : 'Equal Split'
            })`;

      onAddInvestmentRecord({
        investorId: row.investorId,
        investorName: row.investorName,
        type: 'profit_payout',
        date: entryDate,
        time: nowTime,
        amount: row.payoutAmount,
        method: qpMethod || 'Bank',
        referenceNo: qpRefNo.trim() || undefined,
        purposeOrNote: qpNote.trim() || defaultNote,
        subtractFromProfit: qpSubtractFromProfit,
        attachmentSignatureUrl: invProfile?.signatureUrl
      });
    });

    setIsQuickPayoutModalOpen(false);
    setQuickPayoutNotice(
      `Recorded ${quickPayoutPayableRows.length} profit payout${
        quickPayoutPayableRows.length === 1 ? '' : 's'
      } totaling ${fmt(quickPayoutTotal)}${qpSubtractFromProfit ? ' (deducted from Net Profit)' : ''}.`
    );
    window.setTimeout(() => setQuickPayoutNotice(null), 5500);
  };

  const handleStartCamera = async () => {
    setMediaError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaError('Live camera unavailable on this browser. Please upload a photo file.');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      cameraStreamRef.current = stream;
      setIsCameraOpen(true);
    } catch {
      setMediaError('Camera permission denied or unavailable. Use Upload Photo instead.');
    }
  };

  const handleSnapPhoto = () => {
    if (!videoRef.current) return;
    try {
      const captured = captureVideoFrameAsDataUrl(videoRef.current, 360, 0.78);
      setInvPhotoUrl(captured);
      stopCamera();
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Unable to capture photo frame.');
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError(null);
    try {
      const compressed = await compressProductImageFile(file, 360, 0.78);
      setInvPhotoUrl(compressed);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Failed to process photo.');
    }
  };

  const handleSignatureImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError(null);
    try {
      const reader = new FileReader();
      reader.onload = ev => {
        const result = ev.target?.result;
        if (typeof result === 'string') {
          setInvSignatureUrl(result);
        }
      };
      reader.readAsDataURL(file);
    } catch {
      setMediaError('Could not load signature image.');
    }
  };

  const handleSaveInvestorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!invName.trim()) return;
    onSaveInvestor(
      {
        name: invName.trim(),
        phone: invPhone.trim() || undefined,
        cnic: invCnic.trim() || undefined,
        address: invAddress.trim() || undefined,
        roleOrRelation: invRole.trim() || 'Capital Partner',
        profitSharePct: invSharePct ? Math.max(0, Math.min(100, parseFloat(invSharePct) || 0)) : undefined,
        agreementDate: invAgreementDate || undefined,
        notes: invNotes.trim() || undefined,
        photoUrl: invPhotoUrl,
        signatureUrl: invSignatureUrl
      },
      editingInvestor?.id
    );
    stopCamera();
    setIsInvestorModalOpen(false);
  };

  const handleProofFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRecProofError(null);

    const lowerName = file.name.toLowerCase();
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
    const isImg =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|bmp|heic|heif)$/i.test(lowerName);

    if (!isPdf && !isImg) {
      setRecProofError('Please upload a valid JPG, PNG, or PDF proof of investment file.');
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setRecProofError('Proof file size exceeds 8 MB. Please select a smaller JPG or PDF.');
      return;
    }

    setIsProcessingProof(true);
    try {
      const vaultId = `inv_proof_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (isPdf) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Failed to read PDF file.'));
          reader.onload = ev => {
            const res = ev.target?.result;
            if (typeof res === 'string' && res.startsWith('data:')) resolve(res);
            else reject(new Error('Invalid PDF data.'));
          };
          reader.readAsDataURL(file);
        });
        await saveDocumentToVault(vaultId, dataUrl);
        setRecProofAttachment({
          fileData: dataUrl,
          fileName: file.name,
          fileType: 'pdf',
          fileSize: file.size,
          uploadedAt: new Date().toISOString(),
          docVaultId: vaultId
        });
      } else {
        const compressed = await compressProductImageFile(file, 1400, 0.84);
        await saveDocumentToVault(vaultId, compressed);
        setRecProofAttachment({
          fileData: compressed,
          fileName: file.name,
          fileType: 'image',
          fileSize: compressed.length,
          uploadedAt: new Date().toISOString(),
          docVaultId: vaultId
        });
      }
    } catch (err) {
      setRecProofError(
        err instanceof Error ? err.message : 'Unable to attach proof file. Please try again.'
      );
    } finally {
      setIsProcessingProof(false);
    }
  };

  const handleSaveRecordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = parseFloat(recAmount) || 0;
    const selectedInvestor = investors.find(i => i.id === recInvestorId);
    if (!selectedInvestor || numericAmt <= 0) return;

    if (
      recType === 'investment' &&
      (!recProofAttachment || (!recProofAttachment.fileData && !recProofAttachment.docVaultId))
    ) {
      setRecProofError(
        'Proof of investment (JPG/PNG picture or PDF receipt) is required when recording an investment deposit (full amount or installment).'
      );
      return;
    }

    const cleanInstallmentLabel =
      recType === 'investment' && recPaymentMode === 'installment'
        ? recInstallmentLabel.trim() || 'Installment'
        : undefined;

    const payload: Omit<InvestmentRecord, 'id'> = {
      investorId: selectedInvestor.id,
      investorName: selectedInvestor.name,
      type: recType,
      date: recDate || todayISO(),
      time:
        editingRecord?.time ||
        new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      amount: numericAmt,
      method: recMethod,
      referenceNo: recRefNo.trim() || undefined,
      purposeOrNote:
        recNote.trim() ||
        (recType === 'investment'
          ? recPaymentMode === 'installment'
            ? `Capital Investment (${cleanInstallmentLabel})`
            : 'Full Capital Investment Deposit'
          : recType === 'payback'
          ? 'Principal Capital Payback'
          : 'Investor Profit Share Payout'),
      subtractFromProfit: recSubtractFromProfit,
      attachmentSignatureUrl: recSignatureUrl || editingRecord?.attachmentSignatureUrl || selectedInvestor.signatureUrl,
      paymentMode: recType === 'investment' ? recPaymentMode : undefined,
      installmentLabel: cleanInstallmentLabel,
      proofAttachment: recProofAttachment
    };

    if (editingRecord) {
      onUpdateInvestmentRecord(editingRecord.id, payload);
    } else {
      onAddInvestmentRecord(payload);
    }

    setEditingRecord(null);
    setRecProofError(null);
    setIsRecordModalOpen(false);
  };

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Investor',
      'Type',
      'Collection Mode',
      'Method',
      'Reference',
      'Purpose / Note',
      'Proof Attached',
      'Subtract From Profit',
      'Status',
      'Amount (Rs)'
    ];
    const rows = filteredRecords.map(r => [
      r.date,
      r.investorName,
      TYPE_META[r.type].label,
      r.type === 'investment'
        ? r.paymentMode === 'installment'
          ? r.installmentLabel || 'Installment'
          : 'Full Amount at Once'
        : '—',
      r.method,
      r.referenceNo || '—',
      r.purposeOrNote,
      r.proofAttachment
        ? `${r.proofAttachment.fileType.toUpperCase()}: ${r.proofAttachment.fileName}`
        : 'None',
      r.subtractFromProfit !== false ? 'Yes (Deducted)' : 'No',
      r.isReversed ? 'Reversed' : 'Active',
      r.amount
    ]);
    downloadCSV(`Investments_Paybacks_${todayISO()}`, headers, rows);
  };

  const handleExportMultiInvestorMatrixCsv = () => {
    const headers = [
      'Investor',
      'Role',
      'Capital Invested',
      'Pool Weight (%)',
      'Share Mode',
      'Profit Share (%)',
      'Principal Paid Back',
      'Remaining Principal Due',
      'Entitled Profit',
      'Profit Paid Out',
      'Remaining Profit Due',
      'Total Remaining Claim',
      'Profit Subtracted'
    ];
    const rows = portfolio.investorSummaries.map(s => [
      s.investor.name,
      s.investor.roleOrRelation || 'Capital Partner',
      s.totalInvested,
      `${s.capitalContributionPct}%`,
      s.shareMode === 'agreed' ? 'Agreed' : s.shareMode === 'pro_rata' ? 'Pro-Rata' : '—',
      `${s.effectiveSharePct}%`,
      s.totalPrincipalPayback,
      s.remainingPrincipalOwed,
      s.estimatedProfitShareEntitlement,
      s.totalProfitPayout,
      s.remainingProfitShareOwed,
      s.totalRemainingClaim,
      s.totalSubtractedFromProfit
    ]);
    downloadCSV(`Multi_Investor_Breakdown_${todayISO()}`, headers, rows);
  };

  const handleExportFullPdf = () => {
    const headers = ['Investor', 'Invested', 'Pool %', 'Share %', 'Principal Paid', 'Principal Due', 'Profit Entitled', 'Profit Paid', 'Profit Due'];
    const rows = portfolio.investorSummaries.map(s => [
      s.investor.name,
      fmt(s.totalInvested),
      `${s.capitalContributionPct}%`,
      `${s.effectiveSharePct}%`,
      fmt(s.totalPrincipalPayback),
      fmt(s.remainingPrincipalOwed),
      fmt(s.estimatedProfitShareEntitlement),
      fmt(s.totalProfitPayout),
      fmt(s.remainingProfitShareOwed)
    ]);
    exportTablePDF(
      'Multi-Investor Profit, Capital & Payback Matrix',
      headers,
      rows,
      `Multi_Investor_Statement_${todayISO()}`,
      'landscape',
      companyName,
      `Total Capital: ${fmt(portfolio.totalInvestedCapital)} · Principal Paid: ${fmt(portfolio.totalPrincipalPayback)} · Profit Paid: ${fmt(portfolio.totalProfitPayouts)}`,
      `Adjusted Net Profit (${fmt(sysFin.periodNetProfit)}) · Combined Remaining Payable: ${fmt(portfolio.totalCombinedLiability)}`
    );
  };

  const handleExportHeroStatsPdf = () => {
    const headers = ['Category', 'Statistic / Component', 'Value', 'Breakdown & Basis'];
    const rows: (string | number)[][] = [
      [
        'Capital Pool',
        'Pooled Capital Invested',
        fmt(portfolio.totalInvestedCapital),
        `${portfolio.totalInvestors} registered ${portfolio.totalInvestors === 1 ? 'investor' : 'investors'}`
      ],
      [
        'Capital Pool',
        'Principal Paid Back',
        fmt(portfolio.totalPrincipalPayback),
        `${portfolio.overallPaybackPct}% of pooled capital repaid`
      ],
      [
        'Capital Pool',
        'Remaining Principal Payable',
        fmt(portfolio.totalRemainingOwed),
        'Outstanding partner principal liability'
      ],
      [
        'Profit & Returns',
        'Profit Payouts Distributed',
        fmt(portfolio.totalProfitPayouts),
        'Realized profit distributions paid out'
      ],
      [
        'Profit & Returns',
        'Combined Principal & Profit Paid',
        fmt(portfolio.totalPaidBackCombined),
        `Principal (${fmt(portfolio.totalPrincipalPayback)}) + Profit (${fmt(portfolio.totalProfitPayouts)})`
      ],
      [
        'Profit & Returns',
        'Remaining Profit Payable',
        fmt(portfolio.totalRemainingProfitPayableAll),
        `Total Combined Liability: ${fmt(portfolio.totalCombinedLiability)}`
      ],
      [
        'Business P&L',
        'Operating Profit (Before Inv.)',
        fmt(sysFin.periodOperatingProfitBeforeInvestments),
        `Reporting window: ${periodView === 'all' ? 'All Time' : periodView === 'monthly' ? 'Monthly' : 'Yearly'}`
      ],
      [
        'Business P&L',
        'Investment Ledger Deductions',
        `-${fmt(sysFin.periodInvestmentDeductions)}`,
        'Entries flagged to subtract from Net Profit'
      ],
      [
        'Business P&L',
        'Net Profit (After Deductions)',
        fmt(sysFin.periodNetProfit),
        `Estimated Owner Retained Share: ${fmt(portfolio.ownerNetShareEstimate)}`
      ],
      [
        'Growth Metrics',
        'Cumulative Portfolio Return %',
        `${portfolioGrowthRatePct > 0 ? '+' : ''}${portfolioGrowthRatePct.toFixed(1)}%`,
        `${fmt(portfolioReturnValue)} paid + accrued profit on ${fmt(portfolio.totalInvestedCapital)} capital`
      ],
      [
        'Growth Metrics',
        `Month-over-Month (${momPortfolioStats.curKey})`,
        `${momPortfolioStats.growthPct > 0 ? '+' : ''}${momPortfolioStats.growthPct.toFixed(1)}% MoM`,
        `+${fmt(momPortfolioStats.curDelta)} vs ${fmt(momPortfolioStats.prevBase)} prior base (${momPortfolioStats.prevKey})`
      ],
      [
        'Growth Metrics',
        'Compounded Monthly Rate (CMGR)',
        `${momPortfolioStats.cmgrPct > 0 ? '+' : ''}${momPortfolioStats.cmgrPct.toFixed(2)}%/mo`,
        `${momPortfolioStats.monthsElapsed} mo span (${momPortfolioStats.earliestMonthKey} -> ${momPortfolioStats.curKey})`
      ],
      [
        'Growth Metrics',
        'Annualized Run-Rate (CAGR)',
        `${momPortfolioStats.cagrPct > 0 ? '+' : ''}${momPortfolioStats.cagrPct.toFixed(1)}%/yr`,
        'Projected 12-month compounded pace'
      ],
      ...portfolio.investorSummaries.map(s => [
        'Partner Summary',
        `${s.investor.name} (${s.effectiveSharePct}% ${s.shareMode === 'agreed' ? 'Agreed' : 'Pro-Rata'})`,
        fmt(s.totalInvested),
        `Principal Due: ${fmt(s.remainingPrincipalOwed)} | Profit Paid: ${fmt(s.totalProfitPayout)} | Profit Due: ${fmt(s.remainingProfitShareOwed)}`
      ]),
      ...(savedPortfolioMemo.trim()
        ? [
            [
              'Executive Memo',
              'Portfolio Note',
              state.investmentPortfolioMemoUpdatedAt
                ? state.investmentPortfolioMemoUpdatedAt.slice(0, 10)
                : todayISO(),
              savedPortfolioMemo.trim()
            ]
          ]
        : [])
    ];

    exportTablePDF(
      'Portfolio Statistics & Compounding Growth Report',
      headers,
      rows,
      `Portfolio_Statistics_Summary_${todayISO()}`,
      'landscape',
      companyName,
      `Pooled Capital: ${fmt(portfolio.totalInvestedCapital)} · Return: ${portfolioGrowthRatePct > 0 ? '+' : ''}${portfolioGrowthRatePct.toFixed(1)}% · MoM: ${momPortfolioStats.growthPct > 0 ? '+' : ''}${momPortfolioStats.growthPct.toFixed(1)}% · CAGR: ${momPortfolioStats.cagrPct > 0 ? '+' : ''}${momPortfolioStats.cagrPct.toFixed(1)}%/yr`,
      `Net Profit (After Deductions): ${fmt(sysFin.periodNetProfit)} · Total Remaining Payable: ${fmt(portfolio.totalCombinedLiability)} · Generated ${todayISO()}`
    );
  };

  const effectiveStatementSummary = useMemo(
    () =>
      (quickStatementInvestorId ? summaryByInvestorId.get(quickStatementInvestorId) : undefined) ||
      portfolio.investorSummaries[0] ||
      null,
    [quickStatementInvestorId, summaryByInvestorId, portfolio.investorSummaries]
  );

  const handleExportInvestorDossierPdf = async (summary: InvestorFinancialSummary) => {
    if (generatingPdfInvestorId) return;
    setGeneratingPdfInvestorId(summary.investor.id);
    try {
      await generateInvestorStatementPdf({
        companyName,
        summary,
        passbookRows: computeInvestorRunningPassbook(investments, summary.investor.id),
        portfolio,
        periodView,
        profitBasis,
        businessNetProfit: sysFin.periodNetProfit,
        operatingProfitBeforeInvestments: sysFin.periodOperatingProfitBeforeInvestments
      });
    } finally {
      setGeneratingPdfInvestorId(null);
    }
  };

  // Live preview inside Record Modal
  const selectedRecInvestorSummary = useMemo(
    () => (recInvestorId ? summaryByInvestorId.get(recInvestorId) || null : null),
    [recInvestorId, summaryByInvestorId]
  );

  const numericDraftAmt = parseFloat(recAmount) || 0;
  const previousSubtract = editingRecord
    ? !editingRecord.isReversed && editingRecord.subtractFromProfit !== false
      ? Number(editingRecord.amount) || 0
      : 0
    : 0;
  const projectedProfitAfterDraft =
    recSubtractFromProfit && numericDraftAmt > 0
      ? sysFin.periodNetProfit + previousSubtract - numericDraftAmt
      : sysFin.periodNetProfit + previousSubtract;

  return (
    <div id="investments-view" className="space-y-6 max-w-full overflow-x-hidden break-words pb-12">
      {/* Header & Workspace Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[var(--steel-line)] pb-4">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="font-serif font-black text-xl sm:text-2xl text-[var(--text)] tracking-tight">
              Multi-Investor Capital, Profit &amp; Payback Ledger
            </h2>
            <span className="font-serif text-sm text-[var(--yellow)] font-bold">
              متعدد سرمایہ کار، منافع اور ادائیگی حسابات
            </span>
          </div>
          <p className="text-xs text-[var(--text-dim)] mt-0.5">
            Automatic per-partner capital weight, principal recovery, profit share entitlement, digital signatures, and Net Profit deduction.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={periodView}
            onChange={e => setPeriodView(e.target.value as 'all' | 'monthly' | 'yearly')}
            className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs font-mono text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--yellow)]"
            title="Filter business profit window"
          >
            <option value="all">Window: All Time</option>
            <option value="monthly">Window: Monthly</option>
            <option value="yearly">Window: Yearly</option>
          </select>

          {portfolio.investorSummaries.length > 0 && (
            <div className="inline-flex items-center rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] overflow-hidden">
              <select
                value={effectiveStatementSummary?.investor.id || ''}
                onChange={e => setQuickStatementInvestorId(e.target.value)}
                aria-label="Select investor for PDF statement"
                className="bg-transparent px-2.5 py-2 text-xs font-medium text-[var(--text)] focus:outline-none cursor-pointer max-w-[140px] truncate"
              >
                {portfolio.investorSummaries.map(s => (
                  <option key={`stmt_sel_${s.investor.id}`} value={s.investor.id}>
                    {s.investor.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                id="quick-investor-statement-pdf-btn"
                disabled={!effectiveStatementSummary || generatingPdfInvestorId !== null}
                onClick={() =>
                  effectiveStatementSummary &&
                  handleExportInvestorDossierPdf(effectiveStatementSummary)
                }
                className="flex items-center gap-1.5 px-3 py-2 border-l border-[var(--steel-line)] hover:bg-[var(--yellow)] hover:text-black text-xs font-bold text-[var(--yellow)] transition cursor-pointer disabled:opacity-45 whitespace-nowrap"
                title="Download One-Click PDF Statement for Selected Investor"
              >
                <FileText size={14} />
                <span>
                  {generatingPdfInvestorId === effectiveStatementSummary?.investor.id
                    ? 'Generating...'
                    : 'Statement PDF'}
                </span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportFullPdf}
            disabled={portfolio.investorSummaries.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <FileText size={14} />
            <span>Matrix PDF</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const el = document.getElementById('monthly-dividend-scheduler');
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              else openScheduleModal();
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition cursor-pointer whitespace-nowrap tabular-nums"
            title="Jump to Monthly Dividend Payout Scheduler"
          >
            <Calendar size={14} className="text-[var(--yellow)]" />
            <span>Auto Dividends ({dividendSchedules.filter(s => s.isActive).length})</span>
          </button>

          <button
            type="button"
            id="add-investor-btn"
            onClick={() => openInvestorModal()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--yellow)] text-[var(--yellow)] hover:bg-[var(--yellow)] hover:text-black text-xs font-bold transition cursor-pointer whitespace-nowrap"
          >
            <UserPlus size={14} />
            <span>Add Investor</span>
          </button>

          <button
            type="button"
            id="quick-profit-payout-btn"
            onClick={openQuickPayoutModal}
            disabled={investors.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500/15 border border-sky-500/45 text-sky-600 dark:text-sky-400 hover:bg-sky-500 hover:text-white font-bold text-xs transition cursor-pointer disabled:opacity-45 whitespace-nowrap"
            title={investors.length === 0 ? 'Add an investor profile first' : 'Instantly record a profit payout distribution'}
          >
            <Wallet size={14} />
            <span>Quick Payout</span>
          </button>

          <button
            type="button"
            id="log-investment-btn"
            onClick={() => openRecordModal(undefined, 'investment')}
            disabled={investors.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs shadow hover:brightness-110 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            title={investors.length === 0 ? 'Add an investor profile first' : 'Record Investment, Payback, or Profit Payout'}
          >
            <Plus size={14} strokeWidth={2.5} />
            <span>Record Entry</span>
          </button>
        </div>
      </div>

      {quickPayoutNotice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/35 flex items-center justify-between gap-3 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{quickPayoutNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setQuickPayoutNotice(null)}
            className="p-1 rounded hover:bg-emerald-500/15 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* 4-Column Portfolio KPIs (Single Elevation + Hairline Dividers + 3D Hover Tilt) */}
      <div
        ref={heroStatsRef}
        onMouseMove={handleHeroStatsMouseMove}
        onMouseLeave={handleHeroStatsMouseLeave}
        className="investments-hero-stats investments-hero-stats-3d bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--steel-line)]"
      >
        <div className={`p-4 space-y-1 relative ${isGrowthTooltipOpen ? 'z-30' : ''}`} ref={growthTooltipRef}>
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-mono text-[var(--text-dim)] leading-tight pt-0.5">
              Pooled Capital Invested
            </span>

            <div
              onMouseEnter={() => setIsGrowthTooltipOpen(true)}
              onMouseLeave={() => setIsGrowthTooltipOpen(false)}
              className="flex items-center gap-1 flex-wrap justify-end shrink-0"
            >
              <button
                type="button"
                onClick={() => setIsGrowthTooltipOpen(prev => !prev)}
                aria-expanded={isGrowthTooltipOpen}
                aria-label="Toggle compounding growth rate calculation breakdown"
                className="flex items-center gap-1 flex-wrap justify-end cursor-pointer focus:outline-none group/badges"
              >
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums border transition ${
                    portfolioGrowthRatePct > 0
                      ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/35 group-hover/badges:border-emerald-500/70'
                      : portfolioGrowthRatePct < 0
                      ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/35'
                      : 'bg-[var(--panel-raised)] text-[var(--text-dim)] border-[var(--steel-line)]'
                  }`}
                >
                  {portfolioGrowthRatePct >= 0 ? (
                    <TrendingUp size={10} />
                  ) : (
                    <TrendingDown size={10} />
                  )}
                  <span>
                    {portfolioGrowthRatePct > 0 ? '+' : ''}
                    {portfolioGrowthRatePct.toFixed(1)}%
                  </span>
                </span>

                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums border transition-all duration-300 ${
                    momPortfolioStats.growthPct > 0
                      ? 'bg-sky-500/14 text-sky-600 dark:text-sky-300 border-sky-400/50 group-hover/badges:border-sky-400 mom-glow-pulse-sky'
                      : momPortfolioStats.growthPct < 0
                      ? 'bg-rose-500/14 text-rose-600 dark:text-rose-300 border-rose-400/50 group-hover/badges:border-rose-400 mom-glow-pulse-rose'
                      : 'bg-[var(--panel-raised)] text-[var(--text-dim)] border-[var(--steel-line)] mom-glow-pulse-neutral'
                  }`}
                >
                  <span className="relative flex h-1.5 w-1.5 shrink-0">
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                        momPortfolioStats.growthPct > 0
                          ? 'bg-sky-400'
                          : momPortfolioStats.growthPct < 0
                          ? 'bg-rose-400'
                          : 'bg-amber-400/80'
                      }`}
                    />
                    <span
                      className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
                        momPortfolioStats.growthPct > 0
                          ? 'bg-sky-500'
                          : momPortfolioStats.growthPct < 0
                          ? 'bg-rose-500'
                          : 'bg-[var(--text-dim)]'
                      }`}
                    />
                  </span>
                  {momPortfolioStats.growthPct > 0 ? (
                    <ArrowUpRight size={10} />
                  ) : momPortfolioStats.growthPct < 0 ? (
                    <TrendingDown size={10} />
                  ) : (
                    <TrendingUp size={10} />
                  )}
                  <span>
                    {momPortfolioStats.growthPct > 0 ? '+' : ''}
                    {momPortfolioStats.growthPct.toFixed(1)}% MoM
                  </span>
                  <Info size={10} className="opacity-70 ml-0.5" />
                </span>
              </button>

              {/* Interactive Compounding Growth Rate Breakdown Popover */}
              {isGrowthTooltipOpen && (
                <div
                  role="dialog"
                  aria-label="Compounding Growth Rate Calculation Breakdown"
                  className="absolute left-3 sm:left-4 top-11 z-[65] w-[calc(100vw-3rem)] max-w-[360px] bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl p-4 space-y-3 text-left"
                >
                  <div className="flex items-start justify-between gap-2 pb-2 border-b border-[var(--steel-line)]">
                    <div className="flex items-center gap-1.5">
                      <Calculator size={14} className="text-[var(--yellow)] shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-[var(--text)]">
                          Compounding Growth Breakdown
                        </div>
                        <div className="text-[10px] font-mono text-[var(--text-dim)]">
                          Span: {momPortfolioStats.earliestMonthKey} → {momPortfolioStats.curKey} ({momPortfolioStats.monthsElapsed} mo)
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsGrowthTooltipOpen(false)}
                      className="p-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                      aria-label="Close growth breakdown tooltip"
                    >
                      <X size={12} />
                    </button>
                  </div>

                  {/* Block 1: Cumulative Capital Return */}
                  <div className="space-y-1 text-[11px] font-mono tabular-nums">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                      <span>1. Total Profit Return</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                        {portfolioGrowthRatePct > 0 ? '+' : ''}
                        {portfolioGrowthRatePct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="bg-[var(--bg)]/50 border border-[var(--steel-line)] rounded-lg p-2 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">Pooled Capital Base</span>
                        <span className="text-[var(--text)]">{fmt(portfolio.totalInvestedCapital)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">+ Paid Profit Payouts</span>
                        <span className="text-sky-600 dark:text-sky-400">{fmt(portfolio.totalProfitPayouts)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">+ Accrued Profit Due</span>
                        <span className="text-amber-600 dark:text-amber-400">{fmt(portfolio.totalRemainingProfitPayableAll)}</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-[var(--steel-line)] font-bold">
                        <span className="text-[var(--text)]">Total Return ÷ Capital</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {fmt(portfolioReturnValue)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Block 2: Month-over-Month Portfolio Velocity */}
                  <div className="space-y-1 text-[11px] font-mono tabular-nums">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                      <span>2. Month-over-Month ({momPortfolioStats.curKey})</span>
                      <span className="text-sky-600 dark:text-sky-400 font-bold">
                        {momPortfolioStats.growthPct > 0 ? '+' : ''}
                        {momPortfolioStats.growthPct.toFixed(1)}% MoM
                      </span>
                    </div>
                    <div className="bg-[var(--bg)]/50 border border-[var(--steel-line)] rounded-lg p-2 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">Prior Base (≤ {momPortfolioStats.prevKey})</span>
                        <span className="text-[var(--text)]">{fmt(momPortfolioStats.prevBase)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">+ New Capital ({momPortfolioStats.curKey})</span>
                        <span className="text-emerald-600 dark:text-emerald-400">+{fmt(momPortfolioStats.curMonthInvested)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">+ Profit Paid ({momPortfolioStats.curKey})</span>
                        <span className="text-sky-600 dark:text-sky-400">+{fmt(momPortfolioStats.curMonthProfitPayout)}</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-[var(--steel-line)] font-bold">
                        <span className="text-[var(--text)]">Current Portfolio Total</span>
                        <span className="text-[var(--text)]">{fmt(momPortfolioStats.curTotal)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Block 3: Compounding Pace (CMGR & Annualized CAGR) */}
                  <div className="space-y-1 text-[11px] font-mono tabular-nums">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                      3. Compounded Run-Rate
                    </div>
                    <div className="grid grid-cols-2 gap-2 bg-[var(--bg)]/50 border border-[var(--steel-line)] rounded-lg p-2">
                      <div>
                        <div className="text-[10px] text-[var(--text-dim)]">Monthly (CMGR)</div>
                        <div className="font-bold text-[var(--text)]">
                          {momPortfolioStats.cmgrPct > 0 ? '+' : ''}
                          {momPortfolioStats.cmgrPct.toFixed(2)}%/mo
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-dim)]">Annualized (CAGR)</div>
                        <div className="font-bold text-[var(--yellow)]">
                          {momPortfolioStats.cagrPct > 0 ? '+' : ''}
                          {momPortfolioStats.cagrPct.toFixed(1)}%/yr
                        </div>
                      </div>
                    </div>
                    <p className="text-[10px] font-sans text-[var(--text-dim)] leading-snug pt-0.5">
                      Compounded using (1 + Total Return)^(1 ÷ {momPortfolioStats.monthsElapsed} mo) − 1 and annualized over 12 months.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setIsGrowthTooltipOpen(false);
                        setSelectedCompoundingMonthKey(null);
                        setIsCompoundingDrilldownOpen(true);
                      }}
                      className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/45 hover:bg-[var(--yellow)] hover:text-black text-[11px] font-bold text-[var(--yellow)] transition cursor-pointer"
                    >
                      <BarChart3 size={12} />
                      <span>Open Full Monthly Factor Drill-Down</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
            {fmt(portfolio.totalInvestedCapital)}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
            {portfolio.totalInvestors} {portfolio.totalInvestors === 1 ? 'investor' : 'investors'} · {portfolio.overallPaybackPct}% principal repaid
          </div>

          {/* 6-Month Historical Portfolio Trajectory Mini Sparkline SVG */}
          <div className="pt-2 mt-1.5 border-t border-[var(--steel-line)]/65">
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums mb-1">
              <span className="text-[var(--text-dim)] uppercase tracking-wider truncate">
                {hoveredSparkIdx !== null && sixMonthSparkline.points[hoveredSparkIdx]
                  ? sixMonthSparkline.points[hoveredSparkIdx].label
                  : '6M Trajectory'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {hoveredSparkIdx !== null && sixMonthSparkline.points[hoveredSparkIdx]
                    ? fmt(sixMonthSparkline.points[hoveredSparkIdx].value)
                    : `${sixMonthSparkline.sixMonthChangePct > 0 ? '+' : ''}${sixMonthSparkline.sixMonthChangePct.toFixed(1)}% (6M)`}
                </span>
                <button
                  type="button"
                  id="hero-compounding-drilldown-btn"
                  onClick={() => {
                    setSelectedCompoundingMonthKey(null);
                    setIsCompoundingDrilldownOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-[9px] font-bold text-[var(--text)] transition cursor-pointer"
                  title="Open interactive month-by-month compounding portfolio growth factor drill-down modal"
                >
                  <BarChart3 size={9} className="text-[var(--yellow)]" />
                  <span>Growth Factors</span>
                </button>
              </div>
            </div>

            <svg
              viewBox={`0 0 ${sixMonthSparkline.width} ${sixMonthSparkline.height}`}
              className="w-full h-9 overflow-visible block"
              role="img"
              aria-label="6-month historical portfolio trajectory sparkline"
              onMouseLeave={() => setHoveredSparkIdx(null)}
            >
              <defs>
                <linearGradient id="heroPortfolioSparkFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {sixMonthSparkline.areaPath && (
                <path
                  d={sixMonthSparkline.areaPath}
                  fill="url(#heroPortfolioSparkFill)"
                />
              )}

              {sixMonthSparkline.linePath && (
                <path
                  d={sixMonthSparkline.linePath}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {sixMonthSparkline.points.map((pt, idx) => {
                const isActive =
                  hoveredSparkIdx === idx ||
                  (hoveredSparkIdx === null && idx === sixMonthSparkline.points.length - 1);
                return (
                  <g
                    key={`spark_${pt.key}`}
                    onMouseEnter={() => setHoveredSparkIdx(idx)}
                    onClick={() => {
                      setSelectedCompoundingMonthKey(pt.key);
                      setIsCompoundingDrilldownOpen(true);
                    }}
                    className="cursor-pointer"
                  >
                    <title>{`${pt.label}: ${fmt(pt.value)} — Click to inspect monthly factors`}</title>
                    <rect
                      x={pt.x - 16}
                      y={0}
                      width={32}
                      height={sixMonthSparkline.height}
                      fill="transparent"
                    />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 3 : 1.75}
                      fill={isActive ? '#34D399' : '#10B981'}
                      stroke="var(--panel)"
                      strokeWidth={isActive ? 1.5 : 0.75}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-mono text-[var(--text-dim)] leading-tight pt-0.5">
              Principal &amp; Profit Paid Back
            </span>
            <button
              type="button"
              id="hero-proof-gallery-btn"
              onClick={() => {
                setLedgerTab('proof_gallery');
                const el = document.getElementById('investments-ledger-and-gallery');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/35 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500 hover:text-black text-[10px] font-mono font-bold transition cursor-pointer shrink-0 whitespace-nowrap tabular-nums"
              title="Open gallery of all attached investment proof receipts and PDF certificates"
            >
              <ImageIcon size={11} />
              <span>Proof Vault ({allProofRecords.length})</span>
            </button>
          </div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-amber-600 dark:text-amber-400 tabular-nums">
            {fmt(portfolio.totalPaidBackCombined)}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
            Principal: {fmt(portfolio.totalPrincipalPayback)} · Profit: {fmt(portfolio.totalProfitPayouts)}
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-mono text-[var(--text-dim)] leading-tight pt-0.5">
              Total Remaining Payable
            </span>
            <button
              type="button"
              id="hero-quick-payout-btn"
              onClick={openQuickPayoutModal}
              disabled={investors.length === 0}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/45 text-sky-600 dark:text-sky-400 hover:bg-sky-500 hover:text-white text-[10px] font-mono font-bold transition cursor-pointer disabled:opacity-45 shrink-0 whitespace-nowrap"
              title={
                investors.length === 0
                  ? 'Add an investor profile first'
                  : 'Instantly initiate a profit distribution'
              }
            >
              <Wallet size={11} />
              <span>Quick Payout</span>
            </button>
          </div>
          <div
            className={`text-xl sm:text-2xl font-bold font-mono tabular-nums ${
              portfolio.totalCombinedLiability > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {fmt(portfolio.totalCombinedLiability)}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
            Principal Due: {fmt(portfolio.totalRemainingOwed)} · Profit Due: {fmt(portfolio.totalRemainingProfitPayableAll)}
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-mono text-[var(--text-dim)] leading-tight pt-0.5">
              Net Profit (After Deductions)
            </span>
            <button
              type="button"
              id="export-hero-stats-pdf-btn"
              onClick={handleExportHeroStatsPdf}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-[10px] font-mono font-bold text-[var(--text)] transition cursor-pointer shrink-0 whitespace-nowrap"
              title="Export portfolio statistics summary as a formatted PDF report"
            >
              <FileText size={11} />
              <span>Export PDF</span>
            </button>
          </div>
          <div
            className={`text-xl sm:text-2xl font-bold font-mono tabular-nums ${
              sysFin.periodNetProfit >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {fmt(sysFin.periodNetProfit)}
          </div>
          <div className="text-[11px] font-mono text-rose-600 dark:text-rose-400 tabular-nums">
            −{fmt(sysFin.periodInvestmentDeductions)} deducted · Owner Est: {fmt(portfolio.ownerNetShareEstimate)}
          </div>
        </div>

        {/* Full-Width Inline Portfolio Note / Executive Memo Strip */}
        <div className="hero-memo-row sm:col-span-2 lg:col-span-4 border-t border-[var(--steel-line)] bg-[var(--bg)]/30 px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2.5 rounded-b-xl">
          <label
            htmlFor="hero-portfolio-memo-input"
            className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--yellow)] shrink-0"
          >
            <PenTool size={11} />
            <span>Executive Memo</span>
          </label>
          <input
            id="hero-portfolio-memo-input"
            type="text"
            value={memoDraft}
            onChange={e => setMemoDraft(e.target.value)}
            onBlur={() => handleSaveMemoDraft()}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSaveMemoDraft();
                (e.currentTarget as HTMLInputElement).blur();
              } else if (e.key === 'Escape') {
                setMemoDraft(savedPortfolioMemo);
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            placeholder="Attach custom portfolio note, quarterly guidance, or partner memo..."
            maxLength={240}
            className="flex-1 min-w-[200px] bg-transparent hover:bg-[var(--panel-raised)]/40 focus:bg-[var(--panel-raised)]/80 border border-transparent focus:border-[var(--yellow)]/60 rounded-md px-2.5 py-1 text-xs text-[var(--text)] placeholder:text-[var(--text-dim)]/75 focus:outline-none transition"
          />
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {memoDraft.trim() !== savedPortfolioMemo.trim() && (
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => handleSaveMemoDraft()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--yellow)] text-black text-[10px] font-mono font-bold cursor-pointer hover:brightness-110 transition"
              >
                <Check size={10} strokeWidth={2.5} />
                <span>Save Memo</span>
              </button>
            )}
            {memoJustSaved && memoDraft.trim() === savedPortfolioMemo.trim() && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/30 text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                <Check size={10} />
                <span>Saved</span>
              </span>
            )}
            {!memoJustSaved &&
              savedPortfolioMemo.trim() !== '' &&
              memoDraft.trim() === savedPortfolioMemo.trim() &&
              state.investmentPortfolioMemoUpdatedAt && (
                <span className="text-[10px] font-mono text-[var(--text-dim)] hidden md:inline">
                  Updated {state.investmentPortfolioMemoUpdatedAt.slice(0, 10)}
                </span>
              )}
            {(memoDraft.trim() !== '' || savedPortfolioMemo.trim() !== '') && (
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={handleClearMemoDraft}
                className="p-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-500 hover:border-rose-500/45 transition cursor-pointer"
                title="Clear portfolio memo"
                aria-label="Clear portfolio memo"
              >
                <X size={11} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Investor Profit Pool Basis & Equity/Capital Allocation Bar */}
      <section className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-serif font-bold text-base text-[var(--text)]">
                Partner Equity, Capital Split &amp; Profit Distribution Pool
              </h3>
              <span className="text-xs font-mono text-[var(--text-dim)]">
                · Click any partner segment to inspect passbook
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
              Compare each investor&apos;s actual capital contribution vs their agreed profit split and see how much remains with the business.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Profit Basis Selector */}
            <div className="inline-flex items-center rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setProfitBasis('net_after_deductions')}
                className={`px-2.5 py-1.5 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  profitBasis === 'net_after_deductions'
                    ? 'bg-[var(--yellow)] text-black font-bold'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Pool: Net Profit ({fmt(Math.max(0, portfolio.netProfitAfterInvestments))})
              </button>
              <button
                type="button"
                onClick={() => setProfitBasis('operating_before_deductions')}
                className={`px-2.5 py-1.5 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  profitBasis === 'operating_before_deductions'
                    ? 'bg-[var(--yellow)] text-black font-bold'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Pool: Operating Profit ({fmt(Math.max(0, portfolio.operatingProfitBeforeInvestments))})
              </button>
            </div>

            {/* Bar Mode Switcher */}
            <div className="inline-flex items-center rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setAllocationBarMode('capital')}
                className={`px-2.5 py-1.5 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  allocationBarMode === 'capital'
                    ? 'bg-[var(--panel)] text-[var(--text)] font-bold shadow-xs'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Capital Weight
              </button>
              <button
                type="button"
                onClick={() => setAllocationBarMode('profit_share')}
                className={`px-2.5 py-1.5 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  allocationBarMode === 'profit_share'
                    ? 'bg-[var(--panel)] text-[var(--text)] font-bold shadow-xs'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Profit Split %
              </button>
            </div>
          </div>
        </div>

        {/* Stacked Allocation Bar */}
        <div className="space-y-2.5">
          <div className="h-5 w-full rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] overflow-hidden flex">
            {allocationSegments.length === 0 ? (
              <div className="w-full h-full flex items-center justify-center text-[10px] font-mono text-[var(--text-dim)]">
                Add investors and record deposits to visualize pool allocation
              </div>
            ) : (
              <>
                {allocationSegments.map(seg => (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => setInspectedInvestorId(seg.id)}
                    style={{
                      width: `${Math.max(2, seg.pct)}%`,
                      backgroundColor: seg.color
                    }}
                    className="h-full transition-opacity hover:opacity-85 cursor-pointer border-r border-black/20 last:border-r-0"
                    title={`${seg.name}: ${seg.pct}% (${fmt(seg.amount)})`}
                  />
                ))}
                {allocationBarMode === 'profit_share' && portfolio.ownerRetainedSharePct > 0 && (
                  <div
                    style={{ width: `${portfolio.ownerRetainedSharePct}%` }}
                    className="h-full bg-zinc-600/40 dark:bg-zinc-500/35"
                    title={`Business / Owner Retained Share: ${portfolio.ownerRetainedSharePct}% (${fmt(portfolio.ownerNetShareEstimate)})`}
                  />
                )}
              </>
            )}
          </div>

          {/* Legend Row (Unboxed clean text pairs) */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-mono tabular-nums">
            {allocationSegments.map(seg => (
              <button
                key={`leg_${seg.id}`}
                type="button"
                onClick={() => setInspectedInvestorId(seg.id)}
                className="inline-flex items-center gap-1.5 hover:underline cursor-pointer text-left"
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="font-sans font-semibold text-[var(--text)]">{seg.name}</span>
                <span className="text-[var(--text-dim)]">
                  {seg.pct}% ({fmt(seg.amount)})
                </span>
              </button>
            ))}
            {allocationBarMode === 'profit_share' && (
              <span className="inline-flex items-center gap-1.5 text-[var(--text-dim)]">
                <span className="w-2.5 h-2.5 rounded-xs bg-zinc-500/50 shrink-0" />
                <span>Business / Owner Retained: {portfolio.ownerRetainedSharePct}% ({fmt(portfolio.ownerNetShareEstimate)})</span>
              </span>
            )}
          </div>

          {portfolio.isOverAllocated && (
            <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400 font-mono pt-1">
              <AlertTriangle size={14} className="shrink-0" />
              <span>
                Partner Profit Share percentages currently sum to {portfolio.totalAgreedSharePct}% (exceeds 100%). Adjust investor share percentages in Edit Investor.
              </span>
            </div>
          )}
        </div>

        {/* Hairline 4-Step Profit Deduction Formula */}
        <div className="pt-4 border-t border-[var(--steel-line)] grid grid-cols-2 md:grid-cols-4 gap-4 font-mono text-xs tabular-nums">
          <div>
            <div className="text-[11px] text-[var(--text-dim)]">1. Operating Profit (Before)</div>
            <div className="text-base font-bold text-[var(--text)] mt-0.5">
              {fmt(sysFin.periodOperatingProfitBeforeInvestments)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-dim)]">2. Subtracted on Investments</div>
            <div className="text-base font-bold text-rose-600 dark:text-rose-400 mt-0.5">
              − {fmt(portfolio.totalSubtractedUponInvestment)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-dim)]">3. Subtracted on Paybacks &amp; Profit</div>
            <div className="text-base font-bold text-amber-600 dark:text-amber-400 mt-0.5">
              − {fmt(portfolio.totalSubtractedUponPayback)}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-bold text-[var(--yellow)]">4. Adjusted Net Profit</div>
            <div
              className={`text-base font-black mt-0.5 ${
                sysFin.periodNetProfit >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmt(sysFin.periodNetProfit)}
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* DETAILED MULTI-INVESTOR BREAKDOWN & PROFIT TRACKING MATRIX                */}
      {/* ========================================================================= */}
      <section className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3 bg-[var(--panel-raised)]">
          <div>
            <div className="flex items-center gap-2">
              <Users size={16} className="text-[var(--yellow)]" />
              <h3 className="font-serif font-bold text-base text-[var(--text)]">
                Detailed Per-Investor Capital, Profit Share &amp; Payback Matrix
              </h3>
            </div>
            <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
              Side-by-side tracking of every partner&apos;s investment weight, principal remaining, entitled profit vs paid profit, and 1-click settlement.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportMultiInvestorMatrixCsv}
              disabled={portfolio.investorSummaries.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Download size={13} />
              <span>Export Matrix CSV</span>
            </button>
          </div>
        </div>

        {portfolio.investorSummaries.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center mx-auto text-[var(--yellow)]">
              <Landmark size={22} />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h4 className="font-semibold text-sm text-[var(--text)]">No investors added yet</h4>
              <p className="text-xs text-[var(--text-dim)]">
                Add one or multiple investors with their picture, CNIC, profit share %, and digital signature to track capital inflows, repayments, and individual profit balances automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openInvestorModal()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs hover:brightness-110 transition cursor-pointer"
            >
              <UserPlus size={14} />
              <span>Add First Investor</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/40 text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
                  <th className="py-3 px-4">Investor Partner</th>
                  <th className="py-3 px-3 text-right">Capital Invested</th>
                  <th className="py-3 px-3 text-right">Share %</th>
                  <th className="py-3 px-3 text-right">Principal Paid / Due</th>
                  <th className="py-3 px-3 text-right">Profit Entitled / Paid</th>
                  <th className="py-3 px-3 text-right">Profit Balance Due</th>
                  <th className="py-3 px-3 text-right">Total Payable</th>
                  <th className="py-3 px-4 text-right">Settle &amp; Passbook</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]">
                {portfolio.investorSummaries.map((s, idx) => {
                  const accentColor = PARTNER_PALETTE[idx % PARTNER_PALETTE.length];
                  return (
                    <tr
                      key={`matrix_${s.investor.id}`}
                      onClick={() => setInspectedInvestorId(s.investor.id)}
                      className="hover:bg-[var(--panel-raised)]/60 transition cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-1 h-8 rounded-full shrink-0"
                            style={{ backgroundColor: accentColor }}
                          />
                          {s.investor.photoUrl ? (
                            <img
                              src={s.investor.photoUrl}
                              alt={s.investor.name}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-lg object-cover border border-[var(--steel-line)] shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center font-serif font-bold text-xs text-[var(--yellow)] shrink-0">
                              {getInitials(s.investor.name)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text)] truncate max-w-[160px]">
                              {s.investor.name}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-dim)] truncate">
                              {s.investor.roleOrRelation || 'Capital Partner'} · {s.recordsCount} entries
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-bold text-emerald-600 dark:text-emerald-400">
                          {fmt(s.totalInvested)}
                        </div>
                        <div className="text-[10px] text-[var(--text-dim)]">
                          {s.capitalContributionPct}% of pool
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-bold text-[var(--text)]">
                          {s.effectiveSharePct}%
                        </div>
                        <div className="text-[10px] text-[var(--text-dim)]">
                          {s.shareMode === 'agreed' ? 'Agreed Share' : s.shareMode === 'pro_rata' ? 'Pro-Rata Capital' : 'Unset'}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-amber-600 dark:text-amber-400 font-semibold">
                          Paid: {fmt(s.totalPrincipalPayback)} ({s.paybackProgressPct}%)
                        </div>
                        <div
                          className={`text-[10px] font-bold ${
                            s.remainingPrincipalOwed > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {s.remainingPrincipalOwed > 0
                            ? `Due: ${fmt(s.remainingPrincipalOwed)}`
                            : 'Principal Settled'}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-[var(--text)] font-semibold">
                          Earned: {fmt(s.estimatedProfitShareEntitlement)}
                        </div>
                        <div className="text-[10px] text-sky-600 dark:text-sky-400">
                          Paid: {fmt(s.totalProfitPayout)} · ROI {s.roiPct}%
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {s.remainingProfitShareOwed > 0 ? (
                          <span className="font-bold text-sky-600 dark:text-sky-400">
                            {fmt(s.remainingProfitShareOwed)}
                          </span>
                        ) : s.profitShareOverpaid > 0 ? (
                          <span className="text-[11px] text-amber-600 dark:text-amber-400">
                            Overpaid {fmt(s.profitShareOverpaid)}
                          </span>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Settled</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        <span
                          className={
                            s.totalRemainingClaim > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {fmt(s.totalRemainingClaim)}
                        </span>
                      </td>

                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openRecordModal(s.investor.id, 'payback', s.remainingPrincipalOwed)}
                            className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500 hover:text-black border border-amber-500/35 text-amber-600 dark:text-amber-400 text-[10px] font-bold transition cursor-pointer"
                            title="Record Principal Repayment"
                          >
                            Pay Principal
                          </button>
                          <button
                            type="button"
                            onClick={() => openRecordModal(s.investor.id, 'profit_payout', s.remainingProfitShareOwed)}
                            className="px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500 hover:text-black border border-sky-500/35 text-sky-600 dark:text-sky-400 text-[10px] font-bold transition cursor-pointer"
                            title="Distribute Profit Share Payout"
                          >
                            Pay Profit
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectedInvestorId(s.investor.id)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] transition cursor-pointer"
                            title="Open Investor Running Passbook"
                          >
                            <Eye size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={generatingPdfInvestorId !== null}
                            onClick={() => handleExportInvestorDossierPdf(s)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-[var(--text)] text-[10px] font-bold transition cursor-pointer disabled:opacity-45"
                            title={`Generate 1-Click PDF Statement for ${s.investor.name}`}
                          >
                            <FileText size={11} />
                            <span>
                              {generatingPdfInvestorId === s.investor.id ? '...' : 'PDF'}
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {portfolio.investorSummaries.length > 1 && (
                <tfoot>
                  <tr className="border-t-2 border-[var(--steel-line)] bg-[var(--panel-raised)]/60 font-mono text-xs font-bold tabular-nums">
                    <td className="py-3 px-4 text-[var(--text)]">
                      Portfolio Total ({portfolio.totalInvestors} Investors)
                    </td>
                    <td className="py-3 px-3 text-right text-emerald-600 dark:text-emerald-400">
                      {fmt(portfolio.totalInvestedCapital)}
                    </td>
                    <td className="py-3 px-3 text-right text-[var(--text)]">
                      {portfolio.totalAgreedSharePct}% Alloc.
                    </td>
                    <td className="py-3 px-3 text-right text-amber-600 dark:text-amber-400">
                      {fmt(portfolio.totalPrincipalPayback)} / {fmt(portfolio.totalRemainingOwed)}
                    </td>
                    <td className="py-3 px-3 text-right text-sky-600 dark:text-sky-400">
                      {fmt(portfolio.totalProfitEntitledAllInvestors)} / {fmt(portfolio.totalProfitPayouts)}
                    </td>
                    <td className="py-3 px-3 text-right text-sky-600 dark:text-sky-400">
                      {fmt(portfolio.totalRemainingProfitPayableAll)}
                    </td>
                    <td className="py-3 px-3 text-right text-rose-600 dark:text-rose-400">
                      {fmt(portfolio.totalCombinedLiability)}
                    </td>
                    <td className="py-3 px-4" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </section>

      {/* ========================================================================= */}
      {/* CAPITAL CONTRIBUTED VS. TOTAL PAYOUT DISTRIBUTIONS OVER TIME (RECHARTS)   */}
      {/* ========================================================================= */}
      {portfolio.investorSummaries.length > 0 && (
        <section
          id="investor-capital-vs-payout-timeline"
          className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <TrendingUp size={16} className="text-[var(--yellow)] shrink-0" />
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  Individual Investor Capital Contributed vs. Total Payout Distributions Over Time
                </h3>
              </div>
              <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
                {timelineInvestorId === 'all'
                  ? 'Comparing each individual partner’s cumulative capital contributed (solid lines) against total principal + profit payouts distributed (dashed lines) over time.'
                  : `Tracking ${selectedTimelinePartner?.investor.name || 'partner'} cumulative capital contributed vs. total principal & profit payouts distributed across ${timelineData.granularityUsed} intervals.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={timelineInvestorId}
                onChange={e => setTimelineInvestorId(e.target.value)}
                aria-label="Filter timeline by individual investor"
                className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--yellow)]"
              >
                <option value="all">All Individual Investors ({timelinePartnersMeta.length})</option>
                {timelinePartnersMeta.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setTimelineViewMode('cumulative')}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                    timelineViewMode === 'cumulative'
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Cumulative Curve
                </button>
                <button
                  type="button"
                  onClick={() => setTimelineViewMode('periodic')}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                    timelineViewMode === 'periodic'
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Period Bars
                </button>
              </div>

              <select
                value={timelineGranularity}
                onChange={e => setTimelineGranularity(e.target.value as 'auto' | 'daily' | 'monthly')}
                aria-label="Timeline granularity"
                className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2 py-1.5 text-xs font-mono text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--yellow)]"
              >
                <option value="auto">Interval: Auto ({timelineData.granularityUsed})</option>
                <option value="daily">Interval: Daily</option>
                <option value="monthly">Interval: Monthly</option>
              </select>
            </div>
          </div>

          {/* Interactive Partner Quick Filter Chips */}
          {timelinePartnersMeta.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setTimelineInvestorId('all')}
                className={`px-2.5 py-1 rounded-md border transition cursor-pointer whitespace-nowrap ${
                  timelineInvestorId === 'all'
                    ? 'bg-[var(--panel-raised)] border-[var(--yellow)] text-[var(--text)] font-bold'
                    : 'bg-transparent border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Compare All Partners
              </button>
              {timelinePartnersMeta.map(p => (
                <button
                  key={`tl_chip_${p.id}`}
                  type="button"
                  onClick={() => setTimelineInvestorId(p.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition cursor-pointer whitespace-nowrap ${
                    timelineInvestorId === p.id
                      ? 'bg-[var(--panel-raised)] border-[var(--yellow)] text-[var(--text)] font-bold'
                      : 'bg-transparent border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: p.color }}
                  />
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          )}

          {/* Recharts Visualization Canvas */}
          <div className="w-full h-72">
            {timelineData.points.length === 0 ? (
              <div className="h-full border border-dashed border-[var(--steel-line)] rounded-xl flex flex-col items-center justify-center gap-2 text-center p-6">
                <p className="text-xs font-mono text-[var(--text-dim)]">
                  No active investment deposits or payout distributions logged for this selection yet.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    openRecordModal(
                      timelineInvestorId !== 'all' ? timelineInvestorId : undefined,
                      'investment'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold cursor-pointer"
                >
                  + Record Capital or Payout
                </button>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                {timelineViewMode === 'cumulative' ? (
                  <ComposedChart
                    data={timelineData.points}
                    margin={{ top: 12, right: 18, left: 4, bottom: 8 }}
                  >
                    <defs>
                      <linearGradient id="invCapGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="invPayGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
                    <XAxis
                      dataKey="timeLabel"
                      tick={{ fill: '#9CA3AF', fontSize: 11 }}
                      axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#9CA3AF', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={v => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                    />
                    <Tooltip
                      cursor={{ stroke: 'rgba(245,183,0,0.45)', strokeDasharray: '4 4' }}
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const row = payload[0].payload;
                        return (
                          <div className="bg-zinc-950 border border-zinc-700 rounded-lg p-3 shadow-xl text-xs font-mono space-y-2 min-w-[230px]">
                            <div className="font-bold text-white border-b border-zinc-800 pb-1 flex items-center justify-between gap-4">
                              <span>{row.timeLabel}</span>
                              <span className="text-[10px] text-zinc-400">Cumulative Totals</span>
                            </div>

                            {timelineInvestorId === 'all' ? (
                              <div className="space-y-1.5">
                                {timelinePartnersMeta.map(p => {
                                  const cap = Number(row[`cap_${p.id}`] || 0);
                                  const pay = Number(row[`pay_${p.id}`] || 0);
                                  const pct = cap > 0 ? Math.round((pay / cap) * 1000) / 10 : 0;
                                  return (
                                    <div key={`tt_${p.id}`} className="space-y-0.5 border-b border-zinc-900 pb-1 last:border-b-0 last:pb-0">
                                      <div className="flex items-center gap-1.5 font-sans font-semibold text-zinc-100">
                                        <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: p.color }} />
                                        <span>{p.name}</span>
                                        <span className="text-[10px] font-mono text-zinc-400 ml-auto tabular-nums">
                                          {pct}% paid
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between gap-3 text-[11px] tabular-nums pl-3.5">
                                        <span className="text-emerald-400">Cap: {fmt(cap)}</span>
                                        <span className="text-amber-400">Payout: {fmt(pay)}</span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="space-y-1 tabular-nums">
                                <div className="text-emerald-400">
                                  Capital Contributed: {fmt(Number(row.totalCapital || 0))}
                                </div>
                                <div className="text-amber-400">
                                  Total Payout Distributions: {fmt(Number(row.totalPayout || 0))}
                                </div>
                                <div className="text-zinc-400 text-[11px]">
                                  Principal Repaid: {fmt(Number(row.totalPrincipalPayback || 0))} · Profit: {fmt(Number(row.totalProfitPayout || 0))}
                                </div>
                                {(Number(row.periodCapital || 0) > 0 || Number(row.periodPayout || 0) > 0) && (
                                  <div className="pt-1 border-t border-zinc-800 text-[11px] text-sky-300">
                                    This period: +{fmt(Number(row.periodCapital || 0))} cap / −{fmt(Number(row.periodPayout || 0))} paid
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />

                    {timelineInvestorId === 'all' ? (
                      <>
                        {timelinePartnersMeta.map(p => (
                          <React.Fragment key={`series_${p.id}`}>
                            <Line
                              type="monotone"
                              dataKey={`cap_${p.id}`}
                              name={`${p.name} · Capital`}
                              stroke={p.color}
                              strokeWidth={2.5}
                              dot={{ r: 3.5, strokeWidth: 1.5 }}
                              activeDot={{ r: 5 }}
                            />
                            <Line
                              type="monotone"
                              dataKey={`pay_${p.id}`}
                              name={`${p.name} · Payouts`}
                              stroke={p.color}
                              strokeWidth={2}
                              strokeDasharray="5 4"
                              dot={{ r: 3 }}
                              activeDot={{ r: 5 }}
                            />
                          </React.Fragment>
                        ))}
                      </>
                    ) : (
                      <>
                        <Area
                          type="monotone"
                          dataKey="totalCapital"
                          name="Cumulative Capital Contributed"
                          stroke="#10B981"
                          strokeWidth={2.5}
                          fill="url(#invCapGradient)"
                          dot={{ r: 3.5 }}
                          activeDot={{ r: 5 }}
                        />
                        <Area
                          type="monotone"
                          dataKey="totalPayout"
                          name="Cumulative Payout Distributions"
                          stroke="#F59E0B"
                          strokeWidth={2.5}
                          fill="url(#invPayGradient)"
                          dot={{ r: 3.5 }}
                          activeDot={{ r: 5 }}
                        />
                        <Bar
                          dataKey="periodCapital"
                          name="Period Deposit"
                          fill="rgba(16,185,129,0.45)"
                          radius={[3, 3, 0, 0]}
                          maxBarSize={22}
                        />
                        <Bar
                          dataKey="periodPayout"
                          name="Period Distribution"
                          fill="rgba(245,158,11,0.55)"
                          radius={[3, 3, 0, 0]}
                          maxBarSize={22}
                        />
                      </>
                    )}
                  </ComposedChart>
                ) : (
                  <BarChart
                    data={timelineData.points.filter(p => p.timeKey !== 'origin')}
                    margin={{ top: 12, right: 18, left: 4, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
                    <XAxis
                      dataKey="timeLabel"
                      tick={{ fill: '#9CA3AF', fontSize: 11 }}
                      axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#9CA3AF', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={v => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const row = payload[0].payload;
                        return (
                          <div className="bg-zinc-950 border border-zinc-700 rounded-lg p-3 shadow-xl text-xs font-mono space-y-1.5 min-w-[210px]">
                            <div className="font-bold text-white border-b border-zinc-800 pb-1">
                              {row.timeLabel} — Period Cashflow
                            </div>
                            {timelineInvestorId === 'all' ? (
                              timelinePartnersMeta.map(p => {
                                const pCap = Number(row[`pCap_${p.id}`] || 0);
                                const pPay = Number(row[`pPay_${p.id}`] || 0);
                                if (pCap === 0 && pPay === 0) return null;
                                return (
                                  <div key={`pt_${p.id}`} className="flex items-center justify-between gap-3 tabular-nums">
                                    <span className="font-sans text-zinc-200">{p.name}</span>
                                    <span>
                                      <span className="text-emerald-400">+{fmt(pCap)}</span>
                                      {' / '}
                                      <span className="text-amber-400">−{fmt(pPay)}</span>
                                    </span>
                                  </div>
                                );
                              })
                            ) : (
                              <>
                                <div className="text-emerald-400 tabular-nums">
                                  Capital Contributed: {fmt(Number(row.periodCapital || 0))}
                                </div>
                                <div className="text-amber-400 tabular-nums">
                                  Principal Payback: {fmt(Number(row.periodPrincipalPayback || 0))}
                                </div>
                                <div className="text-sky-400 tabular-nums">
                                  Profit Payout: {fmt(Number(row.periodProfitPayout || 0))}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {timelineInvestorId === 'all' ? (
                      timelinePartnersMeta.map(p => (
                        <React.Fragment key={`bar_${p.id}`}>
                          <Bar
                            dataKey={`pCap_${p.id}`}
                            name={`${p.name} · Deposit`}
                            fill={p.color}
                            radius={[4, 4, 0, 0]}
                            maxBarSize={26}
                          />
                          <Bar
                            dataKey={`pPay_${p.id}`}
                            name={`${p.name} · Payout`}
                            fill={p.color}
                            fillOpacity={0.45}
                            radius={[4, 4, 0, 0]}
                            maxBarSize={26}
                          />
                        </React.Fragment>
                      ))
                    ) : (
                      <>
                        <Bar
                          dataKey="periodCapital"
                          name="Capital Contributed"
                          fill="#10B981"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={32}
                        />
                        <Bar
                          dataKey="periodPrincipalPayback"
                          name="Principal Payback"
                          fill="#F59E0B"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={32}
                        />
                        <Bar
                          dataKey="periodProfitPayout"
                          name="Profit Payout"
                          fill="#0EA5E9"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={32}
                        />
                      </>
                    )}
                  </BarChart>
                )}
              </ResponsiveContainer>
            )}
          </div>
        </section>
      )}

      {/* Dual Visual Analytics Grid (when investors exist) */}
      {investorChartData.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* Left Chart: Investor-by-Investor Capital, Paid Principal, Profit Paid, Remaining Due */}
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text)] flex items-center gap-1.5">
                  <BarChart3 size={14} className="text-[var(--yellow)]" />
                  <span>Partner Capital, Repayments &amp; Profit Comparison</span>
                </h3>
                <p className="text-[11px] text-[var(--text-dim)]">
                  Side-by-side invested principal, principal paid, profit paid, and outstanding balance
                </p>
              </div>
            </div>

            <div className="w-full h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={investorChartData} margin={{ top: 10, right: 12, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#9CA3AF', fontSize: 11 }}
                    axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#9CA3AF', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={v => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const row = payload[0].payload;
                      return (
                        <div className="bg-zinc-950 border border-zinc-700 rounded-lg p-3 shadow-xl text-xs font-mono space-y-1">
                          <div className="font-bold text-white border-b border-zinc-800 pb-1">
                            {row.fullName} ({row.EffectiveSharePct}% Share · {row.CapitalPct}% Pool)
                          </div>
                          <div className="text-emerald-400 tabular-nums">Invested: {fmt(row.Invested)}</div>
                          <div className="text-amber-400 tabular-nums">Principal Paid: {fmt(row.PrincipalPaid)}</div>
                          <div className="text-sky-400 tabular-nums">Profit Paid: {fmt(row.ProfitPaid)}</div>
                          <div className="text-rose-400 tabular-nums">Principal Due: {fmt(row.PrincipalDue)}</div>
                          <div className="text-cyan-300 tabular-nums">Profit Due: {fmt(row.ProfitDue)}</div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Invested" name="Invested" fill="#16A34A" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="PrincipalPaid" name="Principal Paid" fill="#F59E0B" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="ProfitPaid" name="Profit Paid" fill="#0EA5E9" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="PrincipalDue" name="Principal Due" fill="#DC2626" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Right Chart: Monthly Capital Cashflow OR Pool Share Donut */}
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 sm:p-5">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text)] flex items-center gap-1.5">
                  <PieChartIcon size={14} className="text-[var(--yellow)]" />
                  <span>
                    {secondaryChartMode === 'monthly_flow'
                      ? 'Monthly Capital Inflow, Payback & Profit Trend'
                      : 'Capital Contribution Share by Partner'}
                  </span>
                </h3>
                <p className="text-[11px] text-[var(--text-dim)]">
                  {secondaryChartMode === 'monthly_flow'
                    ? 'Month-by-month deposits vs capital returns and profit distributions'
                    : 'Proportional capital ownership across registered investors'}
                </p>
              </div>

              <div className="inline-flex items-center rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setSecondaryChartMode('monthly_flow')}
                  className={`px-2 py-1 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                    secondaryChartMode === 'monthly_flow'
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Monthly Flow
                </button>
                <button
                  type="button"
                  onClick={() => setSecondaryChartMode('pool_split')}
                  className={`px-2 py-1 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                    secondaryChartMode === 'pool_split'
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Pool Donut
                </button>
              </div>
            </div>

            <div className="w-full h-60">
              {secondaryChartMode === 'monthly_flow' ? (
                portfolio.monthlyFlows.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs font-mono text-[var(--text-dim)]">
                    Record capital deposits or paybacks to view monthly cashflows.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={portfolio.monthlyFlows} margin={{ top: 10, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
                      <XAxis
                        dataKey="monthLabel"
                        tick={{ fill: '#9CA3AF', fontSize: 11 }}
                        axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#9CA3AF', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={v => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const row = payload[0].payload;
                          return (
                            <div className="bg-zinc-950 border border-zinc-700 rounded-lg p-3 shadow-xl text-xs font-mono space-y-1">
                              <div className="font-bold text-white">{row.monthLabel}</div>
                              <div className="text-emerald-400 tabular-nums">Invested: {fmt(row.invested)}</div>
                              <div className="text-amber-400 tabular-nums">Principal Payback: {fmt(row.principalPayback)}</div>
                              <div className="text-sky-400 tabular-nums">Profit Payouts: {fmt(row.profitPayout)}</div>
                              <div className="text-rose-400 tabular-nums">Total Profit Deducted: −{fmt(row.profitDeducted)}</div>
                            </div>
                          );
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="invested" name="Invested" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={32} />
                      <Bar dataKey="principalPayback" name="Principal Payback" fill="#F59E0B" radius={[4, 4, 0, 0]} maxBarSize={32} />
                      <Bar dataKey="profitPayout" name="Profit Payout" fill="#0EA5E9" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                )
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={investorChartData.filter(d => d.Invested > 0)}
                      dataKey="Invested"
                      nameKey="fullName"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={84}
                      paddingAngle={3}
                    >
                      {investorChartData
                        .filter(d => d.Invested > 0)
                        .map(entry => (
                          <Cell key={entry.fullName} fill={entry.color} />
                        ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const row = payload[0].payload;
                        return (
                          <div className="bg-zinc-950 border border-zinc-700 rounded-lg p-3 shadow-xl text-xs font-mono space-y-1">
                            <div className="font-bold text-white">{row.fullName}</div>
                            <div className="text-emerald-400 tabular-nums">
                              Capital: {fmt(row.Invested)} ({row.CapitalPct}%)
                            </div>
                            <div className="text-sky-400 tabular-nums">
                              Profit Share: {row.EffectiveSharePct}% ({fmt(row.ProfitEntitled)})
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Capital-Based Profit-Split Calculator */}
      {portfolio.investorSummaries.length > 0 && (
        <section
          id="capital-profit-split-calculator"
          className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden"
        >
          {/* Header & Quick Profit Sync */}
          <div className="p-4 sm:p-5 border-b border-[var(--steel-line)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-serif font-bold text-base text-[var(--text)] flex items-center gap-2">
                <Calculator size={17} className="text-[var(--yellow)]" />
                <span>Capital-Based Profit-Split Calculator</span>
              </h3>
              <p className="text-xs text-[var(--text-dim)] mt-0.5">
                Automatically computes each partner&apos;s exact profit payout from their contributed capital percentage
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCalcCustomProfit(null)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                  calcCustomProfit === null
                    ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                    : 'bg-[var(--bg)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Sync Net Profit ({fmt(syncedDefaultProfit)})
              </button>
              <button
                type="button"
                onClick={() =>
                  setCalcCustomProfit(
                    String(Math.max(0, Math.round(sysFin.periodOperatingProfitBeforeInvestments)))
                  )
                }
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                  calcCustomProfit ===
                  String(Math.max(0, Math.round(sysFin.periodOperatingProfitBeforeInvestments)))
                    ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                    : 'bg-[var(--bg)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                Operating Profit ({fmt(Math.max(0, Math.round(sysFin.periodOperatingProfitBeforeInvestments)))})
              </button>
            </div>
          </div>

          {/* Interactive Controls Grid */}
          <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-5 border-b border-[var(--steel-line)] bg-[var(--bg)]/35">
            {/* 1. Distributable Profit Pool */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)]">
                  Distributable Profit Pool (Rs)
                </label>
                <span className="text-[11px] font-mono text-[var(--text-dim)]">
                  {calcCustomProfit === null ? 'Live Ledger Sync' : 'Custom Amount'}
                </span>
              </div>
              <input
                type="number"
                min="0"
                step="100"
                value={calcDisplayInput}
                onChange={e => setCalcCustomProfit(e.target.value)}
                placeholder="Enter profit amount"
                className="w-full px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-base font-mono font-bold text-[var(--text)] tabular-nums focus:outline-none focus:border-[var(--yellow)]"
              />
              <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
                <span>Partner Pool ({splitResult.investorPoolPct.toFixed(1)}%):</span>
                <span className="font-bold text-sky-600 dark:text-sky-400">
                  {fmt(splitResult.investorPoolAmount)}
                </span>
              </div>
            </div>

            {/* 2. Business / Owner Retained % */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)]">
                  Business / Owner Retained %
                </label>
                <span className="text-xs font-mono font-bold text-[var(--yellow)] tabular-nums">
                  {splitResult.ownerRetainedPct.toFixed(1)}% ({fmt(splitResult.ownerRetainedAmount)})
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={calcOwnerRetainedPct}
                  onChange={e => setCalcOwnerRetainedPct(Number(e.target.value) || 0)}
                  className="flex-1 accent-[var(--yellow)] cursor-pointer"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={calcOwnerRetainedPct}
                  onChange={e => {
                    const val = Math.max(0, Math.min(100, parseFloat(e.target.value) || 0));
                    setCalcOwnerRetainedPct(val);
                  }}
                  className="w-20 px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-sm font-mono font-bold text-right text-[var(--text)] tabular-nums focus:outline-none focus:border-[var(--yellow)]"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--text-dim)]">
                Set 0% for 100% pro-rata investor capital distribution
              </p>
            </div>

            {/* 3. Batch Payout Mode & Summary */}
            <div>
              <label className="block text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)] mb-1.5">
                Payout Recording Mode
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => setCalcPayoutMode('remaining_due')}
                  className={`py-1.5 px-2 rounded text-xs font-medium transition-colors cursor-pointer ${
                    calcPayoutMode === 'remaining_due'
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Net Remaining Due
                </button>
                <button
                  type="button"
                  onClick={() => setCalcPayoutMode('full_share')}
                  className={`py-1.5 px-2 rounded text-xs font-medium transition-colors cursor-pointer ${
                    calcPayoutMode === 'full_share'
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Full Share Amount
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
                <span>Included Capital Base:</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {fmt(splitResult.includedCapitalTotal)} ({splitResult.includedCount}/{splitResult.rows.length} partners)
                </span>
              </div>
            </div>
          </div>

          {/* Stacked Split Proportion Bar */}
          {splitResult.distributableProfit > 0 && (
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--steel-line)]">
              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-dim)] mb-2">
                <span>Live Profit Split Proportion ({fmt(splitResult.distributableProfit)})</span>
                <span className="tabular-nums">
                  Allocated to Partners: {fmt(splitResult.totalAllocatedToInvestors)}
                </span>
              </div>
              <div className="h-3.5 w-full rounded-full overflow-hidden bg-[var(--bg)] border border-[var(--steel-line)] flex">
                {splitResult.ownerRetainedPct > 0 && (
                  <div
                    style={{ width: `${splitResult.ownerRetainedPct}%` }}
                    className="h-full bg-zinc-500/75 transition-all duration-300"
                    title={`Owner Retained: ${splitResult.ownerRetainedPct}% (${fmt(splitResult.ownerRetainedAmount)})`}
                  />
                )}
                {splitResult.rows.map((r, idx) =>
                  r.included && r.effectiveShareOfProfitPct > 0 ? (
                    <div
                      key={r.investorId}
                      style={{
                        width: `${r.effectiveShareOfProfitPct}%`,
                        backgroundColor: PARTNER_PALETTE[idx % PARTNER_PALETTE.length]
                      }}
                      className="h-full transition-all duration-300"
                      title={`${r.investorName}: ${r.effectiveShareOfProfitPct.toFixed(2)}% (${fmt(
                        r.calculatedProfitShare
                      )})`}
                    />
                  ) : null
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-2.5 text-xs">
                {splitResult.ownerRetainedPct > 0 && (
                  <div className="flex items-center gap-1.5 font-mono text-[var(--text-dim)] tabular-nums">
                    <span className="w-2.5 h-2.5 rounded-sm bg-zinc-500/75 inline-block" />
                    <span>Owner Retained: {splitResult.ownerRetainedPct.toFixed(1)}%</span>
                    <span className="font-bold text-[var(--text)]">
                      ({fmt(splitResult.ownerRetainedAmount)})
                    </span>
                  </div>
                )}
                {splitResult.rows.map((r, idx) =>
                  r.included ? (
                    <div
                      key={r.investorId}
                      className="flex items-center gap-1.5 font-mono text-[var(--text-dim)] tabular-nums"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-sm inline-block"
                        style={{ backgroundColor: PARTNER_PALETTE[idx % PARTNER_PALETTE.length] }}
                      />
                      <span className="text-[var(--text)] font-medium">{r.investorName}</span>
                      <span>{r.effectiveShareOfProfitPct.toFixed(1)}%</span>
                      <span className="font-bold text-sky-600 dark:text-sky-400">
                        ({fmt(r.calculatedProfitShare)})
                      </span>
                    </div>
                  ) : null
                )}
              </div>
            </div>
          )}

          {/* Detailed Partner Breakdown Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-[var(--steel-line)] bg-[var(--bg)]/60 text-[11px] uppercase tracking-wider font-mono text-[var(--text-dim)]">
                  <th className="py-2.5 px-4 w-10">
                    <button
                      type="button"
                      onClick={handleToggleAllCalcInvestors}
                      title={
                        calcExcludedInvestorIds.length > 0
                          ? 'Include all investors'
                          : 'Exclude all investors'
                      }
                      className={`w-4 h-4 rounded border flex items-center justify-center cursor-pointer transition-colors ${
                        calcExcludedInvestorIds.length === 0
                          ? 'bg-[var(--yellow)] border-[var(--yellow)] text-black'
                          : 'border-[var(--steel-line)] bg-[var(--panel)]'
                      }`}
                    >
                      {calcExcludedInvestorIds.length === 0 && <Check size={11} strokeWidth={3} />}
                    </button>
                  </th>
                  <th className="py-2.5 px-3">Partner</th>
                  <th className="py-2.5 px-3 text-right">Capital Contributed</th>
                  <th className="py-2.5 px-3 text-right">Capital % Weight</th>
                  <th className="py-2.5 px-3 text-right">Pool Share %</th>
                  <th className="py-2.5 px-3 text-right">Calculated Profit Share</th>
                  <th className="py-2.5 px-3 text-right">Already Paid</th>
                  <th className="py-2.5 px-3 text-right">Net Payable</th>
                  <th className="py-2.5 px-3 text-right">Vs Agreed %</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]">
                {splitResult.rows.map((row, idx) => {
                  const color = PARTNER_PALETTE[idx % PARTNER_PALETTE.length];
                  const quickPayAmt =
                    calcPayoutMode === 'full_share'
                      ? row.calculatedProfitShare
                      : row.netPayableAfterPaid;
                  return (
                    <tr
                      key={row.investorId}
                      className={`transition-colors ${
                        row.included
                          ? 'hover:bg-[var(--bg)]/45'
                          : 'opacity-50 bg-[var(--bg)]/20'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => toggleCalcInvestor(row.investorId)}
                          className={`w-4 h-4 rounded border flex items-center justify-center cursor-pointer transition-colors ${
                            row.included
                              ? 'bg-[var(--yellow)] border-[var(--yellow)] text-black'
                              : 'border-[var(--steel-line)] bg-[var(--panel)]'
                          }`}
                        >
                          {row.included && <Check size={11} strokeWidth={3} />}
                        </button>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          {row.photoUrl ? (
                            <img
                              src={row.photoUrl}
                              alt={row.investorName}
                              className="w-7 h-7 rounded-full object-cover border border-[var(--steel-line)]"
                            />
                          ) : (
                            <div
                              className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold font-mono text-black shrink-0"
                              style={{ backgroundColor: color }}
                            >
                              {getInitials(row.investorName)}
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-[var(--text)] leading-tight">
                              {row.investorName}
                            </div>
                            {!row.included && (
                              <div className="text-[10px] font-mono text-[var(--text-dim)]">
                                Excluded from split
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--text)]">
                        {fmt(row.capitalContributed)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <div className="font-bold text-emerald-600 dark:text-emerald-400">
                          {row.capitalWeightPct.toFixed(2)}%
                        </div>
                        <div className="mt-1 h-1 w-20 ml-auto rounded-full bg-[var(--bg)] overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, row.capitalWeightPct)}%`,
                              backgroundColor: color
                            }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--text-dim)]">
                        {row.effectiveShareOfProfitPct.toFixed(2)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                        {fmt(row.calculatedProfitShare)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--text-dim)]">
                        {fmt(row.alreadyPaidProfit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                        <span
                          className={
                            row.netPayableAfterPaid > 0
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {fmt(row.netPayableAfterPaid)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        {row.agreedSharePct > 0 ? (
                          <div>
                            <div className="text-[var(--text-dim)]">
                              Agreed {row.agreedSharePct.toFixed(1)}%
                            </div>
                            <div
                              className={
                                row.varianceVsAgreedAmount >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : 'text-rose-500 font-semibold'
                              }
                            >
                              {row.varianceVsAgreedAmount >= 0 ? '+' : ''}
                              {fmt(row.varianceVsAgreedAmount)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[var(--text-dim)]">Pure Pro-Rata</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!row.included || quickPayAmt <= 0}
                            onClick={() =>
                              openRecordModal(row.investorId, 'profit_payout', quickPayAmt)
                            }
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/12 text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 border border-sky-500/30 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors tabular-nums"
                          >
                            {calcPayoutMode === 'remaining_due' ? 'Pay Due' : 'Pay Share'}
                          </button>
                          <button
                            type="button"
                            disabled={generatingPdfInvestorId !== null}
                            onClick={() => {
                              const invSum = summaryByInvestorId.get(row.investorId);
                              if (invSum) handleExportInvestorDossierPdf(invSum);
                            }}
                            title={`Download PDF Statement for ${row.investorName}`}
                            className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] hover:border-[var(--yellow)] disabled:opacity-40 cursor-pointer transition-colors"
                          >
                            <FileText size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[var(--steel-line)] bg-[var(--bg)]/50 font-mono text-xs font-bold tabular-nums">
                  <td className="py-3 px-4" />
                  <td className="py-3 px-3 text-[var(--text)]">
                    Total ({splitResult.includedCount} Included)
                  </td>
                  <td className="py-3 px-3 text-right text-[var(--text)]">
                    {fmt(splitResult.includedCapitalTotal)}
                  </td>
                  <td className="py-3 px-3 text-right text-emerald-600 dark:text-emerald-400">
                    {splitResult.includedCapitalTotal > 0 ? '100.00%' : '0.00%'}
                  </td>
                  <td className="py-3 px-3 text-right text-[var(--text-dim)]">
                    {splitResult.includedCapitalTotal > 0
                      ? `${splitResult.investorPoolPct.toFixed(2)}%`
                      : '0.00%'}
                  </td>
                  <td className="py-3 px-3 text-right text-sky-600 dark:text-sky-400">
                    {fmt(splitResult.totalAllocatedToInvestors)}
                  </td>
                  <td className="py-3 px-3 text-right text-[var(--text-dim)]">
                    {fmt(splitResult.totalAlreadyPaidProfit)}
                  </td>
                  <td className="py-3 px-3 text-right text-amber-600 dark:text-amber-400">
                    {fmt(splitResult.totalNetPayableAfterPaid)}
                  </td>
                  <td className="py-3 px-3 text-right text-[var(--text-dim)]">—</td>
                  <td className="py-3 px-4" />
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Batch Distribution & Export Action Bar */}
          <div className="p-4 sm:p-5 border-t border-[var(--steel-line)] bg-[var(--bg)]/35 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={calcDeductFromProfit}
                  onChange={e => setCalcDeductFromProfit(e.target.checked)}
                  className="rounded accent-[var(--yellow)] cursor-pointer"
                />
                <span>Subtract payouts from Net Profit ledger</span>
              </label>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-[var(--text-dim)]">Method:</span>
                <select
                  value={calcBatchMethod}
                  onChange={e => setCalcBatchMethod(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] font-medium focus:outline-none focus:border-[var(--yellow)]"
                >
                  <option value="Bank">Bank</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Online Transfer">Online Transfer</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {calcNotice && (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                  {calcNotice}
                </span>
              )}
              <button
                type="button"
                onClick={handleExportSplitCsv}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer transition-colors"
              >
                <Download size={13} />
                <span>Export Split CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportSplitPdf}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer transition-colors"
              >
                <FileText size={13} />
                <span>Export Split PDF</span>
              </button>
              <button
                type="button"
                disabled={batchPayoutItems.length === 0}
                onClick={handleBatchDistributeProfit}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold bg-[var(--yellow)] text-black hover:brightness-105 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all tabular-nums shadow-sm"
              >
                <Wallet size={14} />
                <span>
                  Record All Profit Payouts ({batchPayoutItems.length} · {fmt(batchPayoutTotal)})
                </span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ========================================================================= */}
      {/* SCHEDULED MONTHLY DIVIDEND DISTRIBUTIONS                                  */}
      {/* ========================================================================= */}
      {(portfolio.investorSummaries.length > 0 || dividendSchedules.length > 0) && (
        <section
          id="monthly-dividend-scheduler"
          className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden"
        >
          {/* Section Header */}
          <div className="p-4 sm:p-5 border-b border-[var(--steel-line)] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Calendar size={17} className="text-[var(--yellow)] shrink-0" />
                <h3 className="font-serif font-bold text-base sm:text-lg text-[var(--text)]">
                  Scheduled Monthly Dividend Distributions
                </h3>
                <span className="font-mono text-[11px] text-[var(--text-dim)] tabular-nums">
                  {dividendSchedules.filter(s => s.isActive).length} active · {dividendSchedules.length} total
                </span>
              </div>
              <p className="text-xs text-[var(--text-dim)] mt-0.5">
                Automate recurring monthly profit payouts per investor with once-per-month duplicate protection and audit logs.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {schedNotice && (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                  {schedNotice}
                </span>
              )}
              <button
                type="button"
                id="open-dividend-schedule-modal-btn"
                onClick={() => openScheduleModal()}
                disabled={portfolio.investorSummaries.length === 0}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[var(--yellow)] text-black hover:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition whitespace-nowrap"
              >
                <Plus size={14} />
                <span>Schedule Monthly Dividend</span>
              </button>
            </div>
          </div>

          {/* Live Monthly Profit Reference Strip */}
          <div className="px-4 sm:px-5 py-2.5 bg-[var(--bg)]/35 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-[var(--text-dim)]">
                Current Cycle: <strong className="text-[var(--text)]">{todayISO().slice(0, 7)}</strong>
              </span>
              <span className="text-[var(--text-dim)]">
                Monthly Operating Profit:{' '}
                <strong className="text-[var(--text)]">
                  {fmt(monthlySysFin.periodOperatingProfitBeforeInvestments)}
                </strong>
              </span>
              <span className="text-[var(--text-dim)]">
                Monthly Net Profit:{' '}
                <strong
                  className={
                    monthlySysFin.periodNetProfit >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-500'
                  }
                >
                  {fmt(monthlySysFin.periodNetProfit)}
                </strong>
              </span>
            </div>
            <span className="text-[11px] text-[var(--text-dim)]">
              Auto-run schedules execute automatically when opened on or after their scheduled day.
            </span>
          </div>

          {/* Schedule Cards / Empty State */}
          {dividendSchedules.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] mx-auto flex items-center justify-center text-[var(--yellow)]">
                <Clock size={20} />
              </div>
              <div className="max-w-md mx-auto space-y-1">
                <h4 className="font-semibold text-sm text-[var(--text)]">
                  No monthly dividend schedules configured yet
                </h4>
                <p className="text-xs text-[var(--text-dim)]">
                  Set a recurring payout day (1st–31st), pick a profit pool source (live monthly net profit, operating profit, or fixed amount), and split shares pro-rata by capital, agreed %, or equally.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openScheduleModal()}
                disabled={portfolio.investorSummaries.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[var(--yellow)] text-black hover:brightness-105 disabled:opacity-45 cursor-pointer"
              >
                <Plus size={14} />
                <span>Create First Monthly Schedule</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--steel-line)]">
              {dividendSchedules.map(sched => {
                const status = getMonthlyScheduleStatus(sched);
                const preview = computeDividendScheduleDistribution({
                  schedule: sched,
                  investorSummaries: monthlyPortfolio.investorSummaries,
                  monthlyNetProfit: monthlySysFin.periodNetProfit,
                  operatingProfitBeforeInvestments: monthlySysFin.periodOperatingProfitBeforeInvestments
                });
                const isHistoryExpanded = expandedHistoryIds.includes(sched.id);
                const historyCount = sched.executionHistory?.length || 0;
                const payableInvestorCount = preview.rows.filter(r => r.payoutAmount > 0).length;
                const poolLabel =
                  sched.profitPoolSource === 'fixed_pool'
                    ? `Fixed Pool (${fmt(sched.fixedPoolOrAmount || 0)})`
                    : sched.profitPoolSource === 'live_operating_profit'
                    ? 'Live Operating Profit'
                    : 'Live Monthly Net Profit';
                const basisLabel =
                  sched.basisMode === 'capital_pro_rata'
                    ? 'Pro-Rata Capital %'
                    : sched.basisMode === 'agreed_share'
                    ? 'Agreed Profile %'
                    : 'Equal Split';

                const statusDotColor = !sched.isActive
                  ? 'bg-zinc-400'
                  : status.hasRunThisMonth
                  ? 'bg-sky-500'
                  : status.isDueNow
                  ? 'bg-amber-500'
                  : 'bg-emerald-500';

                const statusText = !sched.isActive
                  ? 'Paused'
                  : status.hasRunThisMonth
                  ? `Paid for ${status.currentMonthKey}`
                  : status.isDueNow
                  ? 'Due Now'
                  : sched.autoExecuteOnDueDate
                  ? 'Active · Auto-Run'
                  : 'Active · Manual';

                return (
                  <div key={sched.id} className="p-4 sm:p-5 space-y-3.5">
                    {/* Top Row: Identity & Action Buttons */}
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotColor}`} />
                          <h4 className="font-semibold text-sm text-[var(--text)]">
                            {sched.name}
                          </h4>
                          <span className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums">
                            · {statusText}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-dim)] flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                          <span>
                            Runs Day {sched.dayOfMonth >= 31 ? 'Last (28–31)' : sched.dayOfMonth} monthly
                          </span>
                          <span>·</span>
                          <span>{poolLabel}</span>
                          <span>·</span>
                          <span>{basisLabel}</span>
                          <span>·</span>
                          <span>Method: {sched.method}</span>
                          <span>·</span>
                          <span>
                            {sched.subtractFromProfit ? 'Deducts from Net Profit' : 'Memo Ledger Only'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={status.hasRunThisMonth || preview.totalAllocated <= 0}
                          onClick={() =>
                            handleManualRunSchedule(
                              sched,
                              preview.totalAllocated,
                              status.currentMonthKey
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--yellow)] text-black hover:brightness-105 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition tabular-nums whitespace-nowrap"
                          title={
                            status.hasRunThisMonth
                              ? `Already executed for ${status.currentMonthKey}`
                              : `Execute ${status.currentMonthKey} payouts now`
                          }
                        >
                          <Play size={12} />
                          <span>
                            {status.hasRunThisMonth
                              ? `Paid ${status.currentMonthKey}`
                              : `Run ${status.currentMonthKey} Now`}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            onToggleDividendScheduleActive(sched.id);
                            showScheduleNotice(
                              `${sched.isActive ? 'Paused' : 'Resumed'} schedule "${sched.name}".`
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer transition whitespace-nowrap"
                        >
                          {sched.isActive ? <Pause size={12} /> : <Play size={12} />}
                          <span>{sched.isActive ? 'Pause' : 'Resume'}</span>
                        </button>

                        {historyCount > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleScheduleHistory(sched.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer transition tabular-nums whitespace-nowrap"
                          >
                            <History size={12} />
                            <span>History ({historyCount})</span>
                            {isHistoryExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openScheduleModal(sched)}
                          className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer transition"
                          title="Edit Schedule"
                        >
                          <Edit2 size={13} />
                        </button>

                        {confirmDeleteScheduleId === sched.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteDividendSchedule(sched.id);
                                setConfirmDeleteScheduleId(null);
                                showScheduleNotice(`Deleted schedule "${sched.name}".`);
                              }}
                              className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteScheduleId(null)}
                              className="px-2 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px] text-[var(--text-dim)] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteScheduleId(sched.id)}
                            className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-500 cursor-pointer transition"
                            title="Delete Schedule"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 4-Column Schedule Projection Metrics */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 bg-[var(--bg)]/35 border border-[var(--steel-line)] rounded-lg p-3 font-mono tabular-nums">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                          Next Payout Date
                        </div>
                        <div className="text-xs font-bold text-[var(--text)] mt-0.5">
                          {status.nextRunDateISO}
                        </div>
                        <div className="text-[11px] text-[var(--text-dim)]">
                          {status.hasRunThisMonth
                            ? `Paid ${sched.lastExecutedMonth} · Next in ${status.daysUntilNext}d`
                            : status.isDueNow
                            ? 'Ready / Due today'
                            : status.daysUntilNext === 0
                            ? 'Scheduled today'
                            : `In ${status.daysUntilNext} day${status.daysUntilNext === 1 ? '' : 's'}`}
                        </div>
                      </div>

                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                          Projected Monthly Pool
                        </div>
                        <div className="text-xs font-bold text-[var(--text)] mt-0.5">
                          {fmt(preview.poolAmount)}
                        </div>
                        <div className="text-[11px] text-[var(--text-dim)]">
                          {sched.profitPoolSource === 'fixed_pool'
                            ? 'Fixed monthly amount'
                            : 'Calculated from live ledger'}
                        </div>
                      </div>

                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                          Owner Retained
                        </div>
                        <div className="text-xs font-bold text-[var(--text)] mt-0.5">
                          {preview.ownerRetainedPct}% ({fmt(preview.ownerRetainedAmount)})
                        </div>
                        <div className="text-[11px] text-[var(--text-dim)]">
                          Partner pool: {fmt(preview.investorPoolAmount)}
                        </div>
                      </div>

                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                          Projected Payout Total
                        </div>
                        <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {fmt(preview.totalAllocated)}
                        </div>
                        <div className="text-[11px] text-[var(--text-dim)]">
                          Across {payableInvestorCount} of {preview.rows.length} partner
                          {preview.rows.length === 1 ? '' : 's'}
                        </div>
                      </div>
                    </div>

                    {/* Per-Investor Projected Shares Strip */}
                    {preview.rows.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                        <span className="text-[11px] text-[var(--text-dim)] mr-1">
                          Partner Split:
                        </span>
                        {preview.rows.map(row => (
                          <span
                            key={`sched_row_${sched.id}_${row.investorId}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[11px]"
                          >
                            <span className="font-sans font-medium text-[var(--text)]">
                              {row.investorName}
                            </span>
                            <span className="text-[var(--text-dim)]">{row.sharePct}%</span>
                            <span className="font-bold text-sky-600 dark:text-sky-400">
                              {fmt(row.payoutAmount)}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Expandable Execution History */}
                    {isHistoryExpanded && sched.executionHistory && sched.executionHistory.length > 0 && (
                      <div className="border border-[var(--steel-line)] rounded-lg overflow-hidden">
                        <div className="px-3 py-2 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between text-[11px] font-mono text-[var(--text-dim)]">
                          <span>EXECUTION AUDIT HISTORY</span>
                          <span>{sched.executionHistory.length} recorded cycle(s)</span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-[var(--steel-line)] text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)] bg-[var(--bg)]/40">
                                <th className="py-2 px-3">Cycle Month</th>
                                <th className="py-2 px-3">Executed Date</th>
                                <th className="py-2 px-3">Trigger</th>
                                <th className="py-2 px-3">Partner Breakdown</th>
                                <th className="py-2 px-3 text-right">Total Paid</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--steel-line)] font-mono tabular-nums">
                              {sched.executionHistory.map(log => (
                                <tr key={log.id} className="hover:bg-[var(--panel-raised)]/35">
                                  <td className="py-2 px-3 font-bold text-[var(--text)] whitespace-nowrap">
                                    {log.monthKey}
                                  </td>
                                  <td className="py-2 px-3 text-[var(--text-dim)] whitespace-nowrap">
                                    {log.executedDate}
                                  </td>
                                  <td className="py-2 px-3 whitespace-nowrap">
                                    <span
                                      className={
                                        log.mode === 'automatic'
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : 'text-sky-600 dark:text-sky-400'
                                      }
                                    >
                                      {log.mode === 'automatic' ? 'Auto Due-Date' : 'Manual Run'}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 font-sans text-[11px] text-[var(--text-dim)]">
                                    {(log.breakdown || [])
                                      .map(b => `${b.investorName}: ${fmt(b.amount)} (${b.sharePct}%)`)
                                      .join(' · ')}
                                  </td>
                                  <td className="py-2 px-3 text-right font-bold text-[var(--text)] whitespace-nowrap">
                                    {fmt(log.totalDistributed)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Investor Profiles Directory Cards (With Pictures & Signatures) */}
      {portfolio.investorSummaries.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-[var(--yellow)]" />
              <h3 className="font-serif font-bold text-base text-[var(--text)]">
                Investor Identity Cards, Photos &amp; Verified Signatures
              </h3>
            </div>
            <span className="text-xs font-mono text-[var(--text-dim)] tabular-nums">
              {portfolio.totalInvestors} registered {portfolio.totalInvestors === 1 ? 'investor' : 'investors'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 p-2 -m-2">
            {portfolio.investorSummaries.map((summary, idx) => {
              const { investor } = summary;
              const partnerColor = PARTNER_PALETTE[idx % PARTNER_PALETTE.length];
              const statusLabel =
                summary.status === 'settled'
                  ? 'Capital & Profit Settled'
                  : summary.status === 'principal_settled'
                  ? 'Principal Settled'
                  : summary.status === 'profit_due'
                  ? 'Profit Share Payable'
                  : summary.status === 'active_owed'
                  ? 'Principal Balance Active'
                  : 'Profile Registered';
              const statusColor =
                summary.status === 'settled' || summary.status === 'principal_settled'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : summary.status === 'profit_due'
                  ? 'text-sky-600 dark:text-sky-400'
                  : summary.status === 'active_owed'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-[var(--text-dim)]';

              return (
                <div
                  key={investor.id}
                  className="group relative overflow-hidden bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-4 flex flex-col justify-between gap-3.5 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.022] hover:-translate-y-1 hover:border-[var(--yellow)]/55 shadow-sm hover:shadow-[0_22px_45px_-12px_rgba(0,0,0,0.22),0_0_30px_-6px_rgba(245,158,11,0.18)] dark:hover:shadow-[0_24px_50px_-12px_rgba(0,0,0,0.68),0_0_34px_-6px_rgba(245,158,11,0.24)] will-change-transform"
                >
                  {/* Ambient Hover Sheen */}
                  <div className="pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-br from-[var(--yellow)]/[0.06] via-transparent to-sky-500/[0.05] opacity-0 group-hover:opacity-100 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]" />

                  {/* Top Row: Photo + Identity */}
                  <div className="relative flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {investor.photoUrl ? (
                        <img
                          src={investor.photoUrl}
                          alt={investor.name}
                          referrerPolicy="no-referrer"
                          className="w-14 h-14 rounded-xl object-cover border border-[var(--steel-line)] shrink-0 bg-zinc-900 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center font-serif font-bold text-base text-[var(--yellow)] shrink-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105">
                          {getInitials(investor.name)}
                        </div>
                      )}

                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-xs shrink-0"
                            style={{ backgroundColor: partnerColor }}
                          />
                          <h4 className="font-semibold text-sm text-[var(--text)] truncate">
                            {investor.name}
                          </h4>
                        </div>
                        <div className="text-[11px] text-[var(--text-dim)] font-mono truncate">
                          {investor.roleOrRelation || 'Capital Partner'} · {summary.effectiveSharePct}% {summary.shareMode === 'agreed' ? 'Agreed' : 'Pro-Rata'}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-dim)] flex items-center gap-2 flex-wrap">
                          {investor.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone size={10} />
                              {investor.phone}
                            </span>
                          )}
                          {investor.cnic && <span>ID: {investor.cnic}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openInvestorModal(investor)}
                        className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer"
                        title="Edit investor profile, picture & signature"
                      >
                        <Edit2 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Move investor "${investor.name}" to Recycle Bin?`)) {
                            onDeleteInvestor(investor.id);
                          }
                        }}
                        className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-400 transition cursor-pointer"
                        title="Delete investor"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {/* 4-Metric Ledger Breakdown */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-3 border-t border-[var(--steel-line)] font-mono text-xs tabular-nums">
                    <div>
                      <div className="text-[10px] text-[var(--text-dim)] uppercase">Invested ({summary.capitalContributionPct}%)</div>
                      <div className="font-bold text-emerald-600 dark:text-emerald-400">
                        {fmt(summary.totalInvested)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-dim)] uppercase">Principal Remaining</div>
                      <div
                        className={`font-bold ${
                          summary.remainingPrincipalOwed > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {fmt(summary.remainingPrincipalOwed)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-dim)] uppercase">Profit Earned ({summary.effectiveSharePct}%)</div>
                      <div className="font-bold text-[var(--text)]">
                        {fmt(summary.estimatedProfitShareEntitlement)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-dim)] uppercase">Profit Paid / Due</div>
                      <div className="font-bold text-sky-600 dark:text-sky-400">
                        {fmt(summary.totalProfitPayout)} / {fmt(summary.remainingProfitShareOwed)}
                      </div>
                    </div>
                  </div>

                  {/* Dual Progress Bars: Principal Recovery + Profit Settlement */}
                  <div className="space-y-1.5 pt-2 border-t border-[var(--steel-line)]">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                      <span className="text-[var(--text-dim)]">
                        {summary.paybackProgressPct}% principal · {summary.profitPayoutProgressPct}% profit paid
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[var(--panel-raised)] overflow-hidden flex gap-0.5">
                      <div
                        className="h-full bg-amber-500 transition-all duration-300"
                        style={{ width: `${Math.min(100, summary.paybackProgressPct)}%` }}
                        title={`Principal Repaid: ${summary.paybackProgressPct}%`}
                      />
                    </div>
                  </div>

                  {/* Signature Strip */}
                  <div className="pt-2 border-t border-[var(--steel-line)] flex items-center justify-between gap-2">
                    <div className="text-[10px] font-mono text-[var(--text-dim)] flex items-center gap-1">
                      <PenTool size={11} className="text-[var(--yellow)]" />
                      <span>Verified Sign</span>
                    </div>
                    {investor.signatureUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewSignatureData({
                            title: `${investor.name} — Verified Signature`,
                            signatureUrl: investor.signatureUrl!,
                            subtitle: investor.agreementDate ? `Agreement Date: ${investor.agreementDate}` : undefined
                          })
                        }
                        className="h-8 px-2 bg-white rounded border border-slate-300 flex items-center justify-center cursor-pointer hover:ring-2 hover:ring-[var(--yellow)] transition"
                        title="Click to enlarge investor signature"
                      >
                        <img
                          src={investor.signatureUrl}
                          alt={`${investor.name} signature`}
                          className="h-6 w-auto max-w-[110px] object-contain"
                        />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openInvestorModal(investor)}
                        className="text-[10px] font-mono text-amber-500 hover:underline cursor-pointer"
                      >
                        + Capture Sign
                      </button>
                    )}
                  </div>

                  {/* Quick Actions */}
                  <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => openRecordModal(investor.id, 'investment')}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 hover:text-black border border-emerald-500/35 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      + Invest
                    </button>
                    <button
                      type="button"
                      onClick={() => openRecordModal(investor.id, 'payback', summary.remainingPrincipalOwed)}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500 hover:text-black border border-amber-500/35 text-amber-600 dark:text-amber-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      Payback
                    </button>
                    <button
                      type="button"
                      onClick={() => openRecordModal(investor.id, 'profit_payout', summary.remainingProfitShareOwed)}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-sky-500/15 hover:bg-sky-500 hover:text-black border border-sky-500/35 text-sky-600 dark:text-sky-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      Profit
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectedInvestorId(investor.id)}
                      className="py-1.5 px-2 rounded-lg bg-[var(--panel-raised)] hover:border-[var(--yellow)] border border-[var(--steel-line)] text-[11px] font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
                      title="Open Running Passbook Statement"
                    >
                      Passbook
                    </button>
                    <button
                      type="button"
                      disabled={generatingPdfInvestorId !== null}
                      onClick={() => handleExportInvestorDossierPdf(summary)}
                      className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded-lg bg-[var(--panel-raised)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] border border-[var(--steel-line)] text-[11px] font-bold text-[var(--text)] transition cursor-pointer disabled:opacity-45 whitespace-nowrap"
                      title="One-Click PDF Statement (Equity, Payouts & Net Balances)"
                    >
                      <FileText size={12} />
                      <span>
                        {generatingPdfInvestorId === investor.id ? 'PDF...' : 'Statement PDF'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Investment & Payback Transactions Ledger + Proof Receipts Gallery */}
      <section
        id="investments-ledger-and-gallery"
        className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden"
      >
        <div className="p-4 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3 bg-[var(--panel-raised)]">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Wallet size={16} className="text-[var(--yellow)]" />
              <h3 className="font-serif font-bold text-base text-[var(--text)]">
                {ledgerTab === 'proof_gallery'
                  ? 'Investment Proof Receipts & PDF Certificates'
                  : 'All Investment, Payback & Profit Records'}
              </h3>
            </div>

            <div className="inline-flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setLedgerTab('ledger')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap tabular-nums ${
                  ledgerTab === 'ledger'
                    ? 'bg-[var(--yellow)] text-black font-bold'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <Wallet size={11} />
                <span>Ledger ({filteredRecords.length})</span>
              </button>
              <button
                type="button"
                id="investments-proof-gallery-tab-btn"
                onClick={() => setLedgerTab('proof_gallery')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap tabular-nums ${
                  ledgerTab === 'proof_gallery'
                    ? 'bg-emerald-500 text-black font-bold'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <ImageIcon size={11} />
                <span>Proof Gallery ({allProofRecords.length})</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search investor, note, ref..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] w-48 sm:w-56"
              />
            </div>

            <select
              value={investorFilter}
              onChange={e => setInvestorFilter(e.target.value)}
              className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] font-mono cursor-pointer"
            >
              <option value="all">All Investors</option>
              {investors.map(i => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>

            {ledgerTab === 'ledger' ? (
              <>
                <div className="inline-flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'investment', label: 'Investments' },
                      { id: 'payback', label: 'Paybacks' },
                      { id: 'profit_payout', label: 'Profit Payouts' }
                    ] as { id: 'all' | InvestmentEntryType; label: string }[]
                  ).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTypeFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap ${
                        typeFilter === tab.id
                          ? 'bg-[var(--yellow)] text-black font-bold'
                          : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={filteredRecords.length === 0}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  <Download size={12} />
                  <span>CSV</span>
                </button>
              </>
            ) : (
              <>
                <div className="inline-flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
                  {(
                    [
                      { id: 'all', label: 'All Files' },
                      { id: 'image', label: 'Pictures' },
                      { id: 'pdf', label: 'PDFs' }
                    ] as { id: 'all' | 'image' | 'pdf'; label: string }[]
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setGalleryFileFilter(opt.id)}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap ${
                        galleryFileFilter === opt.id
                          ? 'bg-[var(--yellow)] text-black font-bold'
                          : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
                  {(
                    [
                      { id: 'all', label: 'All Modes' },
                      { id: 'full', label: 'Full Lump Sum' },
                      { id: 'installment', label: 'Installments' }
                    ] as { id: 'all' | 'full' | 'installment'; label: string }[]
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setGalleryModeFilter(opt.id)}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap ${
                        galleryModeFilter === opt.id
                          ? 'bg-emerald-500 text-black font-bold'
                          : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {ledgerTab === 'proof_gallery' ? (
          <div className="p-4 sm:p-5 space-y-4">
            {/* Gallery Summary KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
              <div className="p-3 rounded-xl bg-[var(--bg)]/50 border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)]">Total Proofs</div>
                <div className="text-base font-bold text-[var(--text)] mt-0.5">
                  {filteredProofRecords.length}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg)]/50 border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)]">JPG / Image Receipts</div>
                <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {filteredProofRecords.filter(r => r.proofAttachment?.fileType === 'image').length}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg)]/50 border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)]">PDF Certificates</div>
                <div className="text-base font-bold text-sky-600 dark:text-sky-400 mt-0.5">
                  {filteredProofRecords.filter(r => r.proofAttachment?.fileType === 'pdf').length}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg)]/50 border border-[var(--steel-line)]">
                <div className="text-[10px] uppercase text-[var(--text-dim)]">Verified Volume</div>
                <div className="text-base font-bold text-[var(--yellow)] mt-0.5">
                  {fmt(filteredProofRecords.reduce((s, r) => s + (Number(r.amount) || 0), 0))}
                </div>
              </div>
            </div>

            {filteredProofRecords.length === 0 ? (
              <div className="py-12 px-4 rounded-xl border border-dashed border-[var(--steel-line)] bg-[var(--bg)]/30 text-center space-y-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-center text-emerald-500 mx-auto">
                  <ImageIcon size={20} />
                </div>
                <div>
                  <div className="font-semibold text-sm text-[var(--text)]">
                    {allProofRecords.length === 0
                      ? 'No Investment Proof Receipts or PDF Certificates Attached Yet'
                      : 'No Attached Proofs Match Current Filters'}
                  </div>
                  <p className="text-xs text-[var(--text-dim)] mt-1 max-w-md mx-auto">
                    Upload JPG/PNG deposit slips, transfer receipts, or signed PDF certificates when recording any full or installment investment.
                  </p>
                </div>
                {investors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openRecordModal(undefined, 'investment')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--yellow)] text-black text-xs font-bold hover:brightness-110 transition cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Record Investment with Proof</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredProofRecords.map(rec => {
                  const proof = rec.proofAttachment!;
                  const resolvedDataUrl =
                    proof.fileData ||
                    (proof.docVaultId ? proofVaultDataMap[proof.docVaultId] : '') ||
                    '';
                  const isPdf = proof.fileType === 'pdf';
                  const invObj = investorMap.get(rec.investorId);

                  return (
                    <div
                      key={`gal_${rec.id}`}
                      className="rounded-xl bg-[var(--panel-raised)]/40 border border-[var(--steel-line)] hover:border-[var(--yellow)]/60 overflow-hidden flex flex-col transition group"
                    >
                      {/* Thumbnail / PDF Preview Stage */}
                      <button
                        type="button"
                        onClick={() => setViewingProofRecord(rec)}
                        className="relative h-44 w-full bg-[var(--bg)] border-b border-[var(--steel-line)] flex items-center justify-center overflow-hidden cursor-pointer text-left"
                        title={`Inspect ${proof.fileName}`}
                      >
                        {isPdf ? (
                          <div className="flex flex-col items-center justify-center gap-2 px-4 text-center">
                            <div className="w-12 h-12 rounded-xl bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-500">
                              <FileText size={24} />
                            </div>
                            <div className="text-xs font-semibold text-[var(--text)] line-clamp-2 max-w-[200px]">
                              {proof.fileName}
                            </div>
                            <span className="text-[10px] font-mono text-sky-500 uppercase tracking-wider">
                              PDF Certificate · Click to View
                            </span>
                          </div>
                        ) : resolvedDataUrl ? (
                          <img
                            src={resolvedDataUrl}
                            alt={proof.fileName}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1.5 text-[11px] font-mono text-[var(--text-dim)]">
                            <Loader2 size={18} className="animate-spin text-[var(--yellow)]" />
                            <span>Loading preview...</span>
                          </div>
                        )}

                        <span
                          className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border shadow-xs ${
                            isPdf
                              ? 'bg-sky-500/90 text-white border-sky-400'
                              : 'bg-emerald-500/90 text-black border-emerald-400'
                          }`}
                        >
                          {isPdf ? <FileText size={10} /> : <ImageIcon size={10} />}
                          <span>{isPdf ? 'PDF' : 'JPG'}</span>
                        </span>

                        {rec.type === 'investment' && (
                          <span
                            className={`absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border shadow-xs ${
                              rec.paymentMode === 'installment'
                                ? 'bg-amber-500/90 text-black border-amber-400'
                                : 'bg-black/75 text-emerald-300 border-emerald-500/45'
                            }`}
                          >
                            {rec.paymentMode === 'installment'
                              ? rec.installmentLabel || 'Installment'
                              : 'Full Lump Sum'}
                          </span>
                        )}
                      </button>

                      {/* Card Body */}
                      <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectedInvestorId(rec.investorId)}
                              className="flex items-center gap-1.5 min-w-0 hover:underline cursor-pointer"
                            >
                              {invObj?.photoUrl ? (
                                <img
                                  src={invObj.photoUrl}
                                  alt={rec.investorName}
                                  referrerPolicy="no-referrer"
                                  className="w-5 h-5 rounded-full object-cover border border-[var(--steel-line)] shrink-0"
                                />
                              ) : (
                                <span className="w-5 h-5 rounded-full bg-[var(--panel)] border border-[var(--steel-line)] flex items-center justify-center text-[9px] font-bold text-[var(--yellow)] shrink-0">
                                  {getInitials(rec.investorName)}
                                </span>
                              )}
                              <span className="text-xs font-bold text-[var(--text)] truncate">
                                {rec.investorName}
                              </span>
                            </button>
                            <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                              {fmt(rec.amount)}
                            </span>
                          </div>

                          <div className="text-[10px] font-mono text-[var(--text-dim)] flex items-center justify-between gap-2">
                            <span>{rec.date} · {rec.method}</span>
                            {rec.referenceNo && <span className="truncate">Ref: {rec.referenceNo}</span>}
                          </div>

                          <p className="text-[11px] text-[var(--text-dim)] line-clamp-1" title={rec.purposeOrNote}>
                            {rec.purposeOrNote}
                          </p>
                        </div>

                        <div className="pt-2.5 border-t border-[var(--steel-line)] flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingProofRecord(rec)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-[11px] font-bold text-[var(--text)] cursor-pointer transition"
                          >
                            <Eye size={12} />
                            <span>Inspect</span>
                          </button>

                          {resolvedDataUrl && (
                            <a
                              href={resolvedDataUrl}
                              download={proof.fileName || `Proof_${rec.date}.${isPdf ? 'pdf' : 'jpg'}`}
                              className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-[var(--text-dim)] transition"
                              title="Download proof file"
                            >
                              <Download size={13} />
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => openRecordModal(rec.investorId, rec.type, rec.amount, rec)}
                            className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-[var(--text-dim)] transition cursor-pointer"
                            title="Edit entry / replace proof"
                          >
                            <Edit2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/40 text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
                <th className="py-2.5 px-4">Date &amp; Ref</th>
                <th className="py-2.5 px-3">Investor</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Purpose / Method</th>
                <th className="py-2.5 px-3">Profit Deduction</th>
                <th className="py-2.5 px-3">Sign &amp; Proof</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--steel-line)]">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[var(--text-dim)] font-mono">
                    {investments.length === 0
                      ? 'No investment or payback transactions logged yet.'
                      : 'No records match your current search or filter.'}
                  </td>
                </tr>
              ) : (
                filteredRecords.map(rec => {
                  const meta = TYPE_META[rec.type];
                  const invObj = investorMap.get(rec.investorId);
                  const signToShow = rec.attachmentSignatureUrl || invObj?.signatureUrl;
                  const proof = rec.proofAttachment;

                  return (
                    <tr
                      key={rec.id}
                      className={`hover:bg-[var(--panel-raised)]/50 transition ${
                        rec.isReversed ? 'opacity-50 line-through' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        <div className="text-[var(--text)] font-semibold">{rec.date}</div>
                        <div className="text-[10px] text-[var(--text-dim)]">
                          {rec.time || '—'} {rec.referenceNo ? `· Ref ${rec.referenceNo}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => setInspectedInvestorId(rec.investorId)}
                          className="flex items-center gap-2 hover:underline cursor-pointer text-left"
                        >
                          {invObj?.photoUrl ? (
                            <img
                              src={invObj.photoUrl}
                              alt={rec.investorName}
                              referrerPolicy="no-referrer"
                              className="w-7 h-7 rounded-full object-cover border border-[var(--steel-line)] shrink-0"
                            />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center text-[10px] font-bold text-[var(--yellow)] shrink-0">
                              {getInitials(rec.investorName)}
                            </div>
                          )}
                          <span className="font-semibold text-[var(--text)]">{rec.investorName}</span>
                        </button>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${meta.bgClass} ${meta.borderClass} ${meta.colorClass}`}
                          >
                            {rec.type === 'investment' ? (
                              <ArrowDownLeft size={11} />
                            ) : (
                              <ArrowUpRight size={11} />
                            )}
                            <span>{meta.label}</span>
                          </span>
                          {rec.type === 'investment' && (
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                                rec.paymentMode === 'installment'
                                  ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                              }`}
                            >
                              {rec.paymentMode === 'installment'
                                ? rec.installmentLabel || 'Installment'
                                : 'Full Lump Sum'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[240px]">
                        <div className="text-[var(--text)] truncate" title={rec.purposeOrNote}>
                          {rec.purposeOrNote}
                        </div>
                        <div className="text-[10px] font-mono text-[var(--text-dim)]">
                          Channel: {rec.method}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        {rec.isReversed ? (
                          <span className="text-[11px] text-[var(--text-dim)]">Reversed</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateInvestmentRecord(rec.id, {
                                subtractFromProfit: rec.subtractFromProfit === false ? true : false
                              })
                            }
                            className={`text-[11px] font-semibold cursor-pointer hover:underline ${
                              rec.subtractFromProfit !== false
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-[var(--text-dim)]'
                            }`}
                            title="Click to toggle whether this entry subtracts from Net Profit"
                          >
                            {rec.subtractFromProfit !== false
                              ? `−${fmt(rec.amount)} off Profit`
                              : 'Excluded from Profit'}
                          </button>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {proof ? (
                            <button
                              type="button"
                              onClick={() => setViewingProofRecord(rec)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono font-bold cursor-pointer transition whitespace-nowrap ${
                                proof.fileType === 'pdf'
                                  ? 'bg-sky-500/15 border-sky-500/40 text-sky-600 dark:text-sky-300 hover:bg-sky-500 hover:text-white'
                                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500 hover:text-black'
                              }`}
                              title={`View proof of investment: ${proof.fileName}`}
                            >
                              {proof.fileType === 'pdf' ? (
                                <FileText size={11} />
                              ) : (
                                <ImageIcon size={11} />
                              )}
                              <span>{proof.fileType === 'pdf' ? 'PDF Proof' : 'JPG Proof'}</span>
                            </button>
                          ) : rec.type === 'investment' ? (
                            <button
                              type="button"
                              onClick={() => openRecordModal(rec.investorId, rec.type, rec.amount, rec)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500 hover:text-black text-[10px] font-mono font-bold cursor-pointer transition whitespace-nowrap"
                              title="Attach JPG/PDF proof of investment"
                            >
                              <Upload size={10} />
                              <span>Add Proof</span>
                            </button>
                          ) : null}

                          {signToShow ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewSignatureData({
                                  title: `${rec.investorName} — Transaction Signature`,
                                  signatureUrl: signToShow,
                                  subtitle: `${rec.date} · ${TYPE_META[rec.type].label} · ${fmt(rec.amount)}`
                                })
                              }
                              className="h-7 px-1.5 bg-white rounded border border-slate-300 flex items-center justify-center cursor-pointer"
                              title="View attached signature"
                            >
                              <img
                                src={signToShow}
                                alt="Signature"
                                className="h-5 w-auto max-w-[54px] object-contain"
                              />
                            </button>
                          ) : !proof && rec.type !== 'investment' ? (
                            <span className="text-[10px] font-mono text-[var(--text-dim)]">—</span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                        <span className={meta.colorClass}>{fmt(rec.amount)}</span>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openRecordModal(rec.investorId, rec.type, rec.amount, rec)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] transition cursor-pointer"
                            title="Edit entry"
                          >
                            <Edit2 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleReverseInvestment(rec.id)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-amber-400 transition cursor-pointer"
                            title={rec.isReversed ? 'Restore entry' : 'Reverse entry'}
                          >
                            <RotateCcw size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm('Delete this investment record?')) {
                                onDeleteInvestmentRecord(rec.id);
                              }
                            }}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-400 transition cursor-pointer"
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
        )}
      </section>

      {/* ========================================================================= */}
      {/* MODAL 1: ADD / EDIT INVESTOR PROFILE (DETAILS + PHOTO CAMERA + SIGNATURE) */}
      {/* ========================================================================= */}
      {isInvestorModalOpen && (
        <div
          className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
          onClick={() => {
            stopCamera();
            setIsInvestorModalOpen(false);
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-2xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden my-auto max-h-[92dvh] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-[var(--steel-line)] bg-[var(--panel-raised)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus size={18} className="text-[var(--yellow)]" />
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  {editingInvestor ? `Edit Investor — ${editingInvestor.name}` : 'Register New Investor'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setIsInvestorModalOpen(false);
                }}
                className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveInvestorSubmit} className="p-5 overflow-y-auto space-y-5 text-xs">
              {/* Photo Capture Section */}
              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-mono text-[11px] font-bold uppercase text-[var(--text)] flex items-center gap-1.5">
                    <Camera size={13} className="text-[var(--yellow)]" />
                    <span>Investor Picture (Photo / Camera)</span>
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    {!isCameraOpen ? (
                      <button
                        type="button"
                        onClick={handleStartCamera}
                        className="px-2.5 py-1 rounded bg-sky-500/15 border border-sky-500/40 text-sky-600 dark:text-sky-300 font-semibold hover:bg-sky-500 hover:text-black transition cursor-pointer flex items-center gap-1"
                      >
                        <Camera size={12} />
                        <span>Live Camera</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-2.5 py-1 rounded bg-zinc-800 border border-zinc-600 text-zinc-200 font-semibold cursor-pointer"
                      >
                        Cancel Camera
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => photoFileRef.current?.click()}
                      className="px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] font-semibold hover:border-[var(--yellow)] transition cursor-pointer flex items-center gap-1"
                    >
                      <Upload size={12} />
                      <span>Upload Photo</span>
                    </button>
                    <input
                      ref={photoFileRef}
                      type="file"
                      accept="image/*"
                      capture="user"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </div>
                </div>

                {mediaError && (
                  <div className="text-[11px] text-rose-500 dark:text-rose-400 flex items-center gap-1.5">
                    <AlertTriangle size={12} />
                    <span>{mediaError}</span>
                  </div>
                )}

                {isCameraOpen ? (
                  <div className="space-y-2">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full max-h-52 rounded-lg bg-black object-cover border border-[var(--steel-line)]"
                    />
                    <button
                      type="button"
                      onClick={handleSnapPhoto}
                      className="w-full py-2 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase cursor-pointer"
                    >
                      Capture Investor Photo
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    {invPhotoUrl ? (
                      <>
                        <img
                          src={invPhotoUrl}
                          alt="Investor preview"
                          className="w-16 h-16 rounded-xl object-cover border border-[var(--steel-line)]"
                        />
                        <button
                          type="button"
                          onClick={() => setInvPhotoUrl(undefined)}
                          className="text-rose-500 dark:text-rose-400 hover:underline font-mono text-[11px] cursor-pointer"
                        >
                          Remove Picture
                        </button>
                      </>
                    ) : (
                      <span className="text-[var(--text-dim)] font-mono text-[11px]">
                        No investor picture attached yet.
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Investor Identity & Terms */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Investor Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={invName}
                    onChange={e => setInvName(e.target.value)}
                    placeholder="e.g. Haji Muhammad Aslam"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Role / Partnership Type
                  </label>
                  <input
                    type="text"
                    value={invRole}
                    onChange={e => setInvRole(e.target.value)}
                    placeholder="e.g. Capital Partner / Co-Investor"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Phone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={invPhone}
                    onChange={e => setInvPhone(e.target.value)}
                    placeholder="0300-1234567"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] font-mono focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    CNIC / National ID
                  </label>
                  <input
                    type="text"
                    value={invCnic}
                    onChange={e => setInvCnic(e.target.value)}
                    placeholder="34201-1234567-1"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] font-mono focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Agreed Profit Share (%) — Leave blank for Pro-Rata Capital %
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={invSharePct}
                    onChange={e => setInvSharePct(e.target.value)}
                    placeholder="e.g. 25"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] font-mono focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Agreement Date
                  </label>
                  <input
                    type="date"
                    value={invAgreementDate}
                    onChange={e => setInvAgreementDate(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] font-mono focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Address &amp; Agreement Notes
                  </label>
                  <input
                    type="text"
                    value={invAddress}
                    onChange={e => setInvAddress(e.target.value)}
                    placeholder="City / Factory address / Repayment terms"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>
              </div>

              {/* Digital Signature Section */}
              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-mono text-[11px] font-bold uppercase text-[var(--text)]">
                    Investor Agreement Signature
                  </span>
                  <button
                    type="button"
                    onClick={() => signFileRef.current?.click()}
                    className="px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] font-semibold text-[var(--text)] cursor-pointer flex items-center gap-1"
                  >
                    <Upload size={11} />
                    <span>Upload Signature Scan</span>
                  </button>
                  <input
                    ref={signFileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleSignatureImageUpload}
                    className="hidden"
                  />
                </div>

                {invSignatureUrl && (
                  <div className="flex items-center justify-between gap-3 p-2 bg-white rounded-lg border border-slate-300">
                    <img
                      src={invSignatureUrl}
                      alt="Saved investor signature"
                      className="h-12 w-auto object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setInvSignatureUrl(undefined)}
                      className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                    >
                      Clear Saved Sign
                    </button>
                  </div>
                )}

                <CustomerSignaturePad
                  value={invSignatureUrl}
                  onChange={setInvSignatureUrl}
                  signerLabel={invName || 'Investor'}
                  height={110}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setIsInvestorModalOpen(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase hover:brightness-110 transition cursor-pointer"
                >
                  {editingInvestor ? 'Save Investor Updates' : 'Register Investor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: ADD OR EDIT INVESTMENT / PAYBACK / PROFIT PAYOUT                 */}
      {/* ========================================================================= */}
      {isRecordModalOpen && (
        <div
          className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
          onClick={() => {
            setEditingRecord(null);
            setIsRecordModalOpen(false);
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden my-auto max-h-[92dvh] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-[var(--steel-line)] bg-[var(--panel-raised)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard size={18} className="text-[var(--yellow)]" />
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  {editingRecord ? 'Edit Investment / Payback Entry' : 'Record Investment / Payback Entry'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingRecord(null);
                  setIsRecordModalOpen(false);
                }}
                className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveRecordSubmit} className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Transaction Type Segmented Switch */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] font-mono">
                {(
                  [
                    { id: 'investment', label: 'Investment Inflow' },
                    { id: 'payback', label: 'Principal Payback' },
                    { id: 'profit_payout', label: 'Profit Payout' }
                  ] as { id: InvestmentEntryType; label: string }[]
                ).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRecType(opt.id)}
                    className={`py-2 px-2 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      recType === opt.id
                        ? 'bg-[var(--yellow)] text-black shadow-xs'
                        : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Selected Investor Live Balance Context */}
              {selectedRecInvestorSummary && (
                <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                  <div className="space-y-0.5">
                    <div className="text-[var(--text-dim)]">
                      Principal Owed: <strong className="text-rose-500 dark:text-rose-400">{fmt(selectedRecInvestorSummary.remainingPrincipalOwed)}</strong>
                      {' · '}
                      Profit Due: <strong className="text-sky-500 dark:text-sky-400">{fmt(selectedRecInvestorSummary.remainingProfitShareOwed)}</strong>
                    </div>
                    <div className="text-[10px] text-[var(--text-dim)]">
                      Share: {selectedRecInvestorSummary.effectiveSharePct}% · Invested: {fmt(selectedRecInvestorSummary.totalInvested)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {recType === 'payback' && selectedRecInvestorSummary.remainingPrincipalOwed > 0 && (
                      <button
                        type="button"
                        onClick={() => setRecAmount(String(Math.round(selectedRecInvestorSummary.remainingPrincipalOwed)))}
                        className="px-2 py-1 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 font-bold hover:bg-amber-500 hover:text-black transition cursor-pointer"
                      >
                        Fill Principal Due
                      </button>
                    )}
                    {recType === 'profit_payout' && selectedRecInvestorSummary.remainingProfitShareOwed > 0 && (
                      <button
                        type="button"
                        onClick={() => setRecAmount(String(Math.round(selectedRecInvestorSummary.remainingProfitShareOwed)))}
                        className="px-2 py-1 rounded bg-sky-500/20 text-sky-600 dark:text-sky-300 font-bold hover:bg-sky-500 hover:text-black transition cursor-pointer"
                      >
                        Fill Profit Due
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Select Investor *
                  </label>
                  <select
                    required
                    value={recInvestorId}
                    onChange={e => setRecInvestorId(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] cursor-pointer"
                  >
                    {investors.map(inv => (
                      <option key={inv.id} value={inv.id}>
                        {inv.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Amount (Rs) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={recAmount}
                    onChange={e => setRecAmount(e.target.value)}
                    placeholder="e.g. 150000"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] font-mono font-bold focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={recDate}
                    onChange={e => setRecDate(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Payment Method
                  </label>
                  <select
                    value={recMethod}
                    onChange={e => setRecMethod(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] cursor-pointer"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="Online">Online / JazzCash / Easypaisa</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Reference / Receipt #
                  </label>
                  <input
                    type="text"
                    value={recRefNo}
                    onChange={e => setRecRefNo(e.target.value)}
                    placeholder="Optional slip or bank ref"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)] font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[var(--text-dim)]">
                    Purpose / Narration
                  </label>
                  <input
                    type="text"
                    value={recNote}
                    onChange={e => setRecNote(e.target.value)}
                    placeholder={
                      recType === 'investment'
                        ? 'e.g. Raw steel purchase investment'
                        : recType === 'payback'
                        ? 'e.g. Monthly capital repayment'
                        : 'e.g. Monthly profit share distribution'
                    }
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-[var(--text)]"
                  />
                </div>
              </div>

              {/* Investment Payment Structure: Full Amount vs Per Installment */}
              {recType === 'investment' && (
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-dim)]">
                      Investment Collection Mode
                    </span>
                    <div className="inline-flex items-center rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
                      <button
                        type="button"
                        onClick={() => setRecPaymentMode('full')}
                        className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                          recPaymentMode === 'full'
                            ? 'bg-emerald-500 text-black'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        Full Amount at Once
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecPaymentMode('installment')}
                        className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                          recPaymentMode === 'installment'
                            ? 'bg-amber-500 text-black'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        Per Installment
                      </button>
                    </div>
                  </div>

                  {recPaymentMode === 'installment' && (
                    <div className="space-y-1">
                      <label className="text-[10px] font-mono uppercase text-[var(--text-dim)]">
                        Installment / Tranche Reference
                      </label>
                      <input
                        type="text"
                        value={recInstallmentLabel}
                        onChange={e => setRecInstallmentLabel(e.target.value)}
                        placeholder="e.g. Installment #1 of 3 · Tranche A"
                        className="w-full bg-[var(--bg)] border border-[var(--steel-line)] rounded-lg px-3 py-1.5 text-xs text-[var(--text)] font-mono focus:outline-none focus:border-[var(--yellow)]"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Proof of Investment Document Upload (JPG / PNG / PDF) */}
              <div
                className={`p-3.5 rounded-xl border space-y-2.5 ${
                  recProofError
                    ? 'bg-rose-500/8 border-rose-500/55'
                    : recProofAttachment
                    ? 'bg-emerald-500/6 border-emerald-500/40'
                    : 'bg-[var(--panel-raised)] border-dashed border-[var(--steel-line)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      size={14}
                      className={
                        recProofAttachment
                          ? 'text-emerald-500'
                          : recType === 'investment'
                          ? 'text-amber-500'
                          : 'text-[var(--text-dim)]'
                      }
                    />
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--text)]">
                      Proof of Investment (JPG / PNG / PDF)
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                        recType === 'investment'
                          ? 'bg-rose-500/15 text-rose-500 border border-rose-500/35'
                          : 'bg-[var(--bg)] text-[var(--text-dim)] border border-[var(--steel-line)]'
                      }`}
                    >
                      {recType === 'investment' ? 'Required' : 'Optional'}
                    </span>
                  </div>

                  <input
                    ref={recProofInputRef}
                    type="file"
                    accept="image/jpeg,image/jpg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.pdf"
                    onChange={handleProofFileUpload}
                    className="hidden"
                  />

                  <button
                    type="button"
                    disabled={isProcessingProof}
                    onClick={() => recProofInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-[11px] font-bold text-[var(--text)] cursor-pointer transition disabled:opacity-50"
                  >
                    {isProcessingProof ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Upload size={12} />
                    )}
                    <span>
                      {recProofAttachment ? 'Replace JPG / PDF' : 'Upload JPG / PDF'}
                    </span>
                  </button>
                </div>

                {!recProofAttachment ? (
                  <p className="text-[11px] text-[var(--text-dim)] leading-relaxed">
                    Attach bank deposit slip, cheque scan, transfer screenshot (JPG/PNG), or signed PDF receipt covering{' '}
                    {recPaymentMode === 'installment' ? 'this installment tranche' : 'the full investment amount'}.
                  </p>
                ) : (
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {recProofAttachment.fileType === 'image' && recProofAttachment.fileData ? (
                        <img
                          src={recProofAttachment.fileData}
                          alt={recProofAttachment.fileName}
                          className="w-11 h-11 rounded object-cover border border-[var(--steel-line)] shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-500 shrink-0">
                          <FileText size={18} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--text)] truncate">
                          {recProofAttachment.fileName}
                        </div>
                        <div className="text-[10px] font-mono text-[var(--text-dim)]">
                          {recProofAttachment.fileType === 'pdf' ? 'PDF Document' : 'Image Receipt'}
                          {recProofAttachment.fileSize
                            ? ` · ${Math.max(1, Math.round(recProofAttachment.fileSize / 1024))} KB`
                            : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setViewingProofRecord({
                            id: editingRecord?.id || 'draft_preview',
                            investorId: recInvestorId,
                            investorName:
                              investors.find(i => i.id === recInvestorId)?.name || 'Investor',
                            type: recType,
                            date: recDate || todayISO(),
                            amount: parseFloat(recAmount) || 0,
                            method: recMethod,
                            referenceNo: recRefNo || undefined,
                            purposeOrNote: recNote || 'Proof Preview',
                            subtractFromProfit: recSubtractFromProfit,
                            paymentMode: recPaymentMode,
                            installmentLabel: recInstallmentLabel || undefined,
                            proofAttachment: recProofAttachment
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500/15 border border-sky-500/35 text-sky-600 dark:text-sky-300 text-[10px] font-bold hover:bg-sky-500 hover:text-white cursor-pointer transition"
                      >
                        <Eye size={11} />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecProofAttachment(undefined)}
                        className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-500 cursor-pointer"
                        title="Remove attached proof"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                )}

                {recProofError && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-500">
                    <AlertTriangle size={12} className="shrink-0" />
                    <span>{recProofError}</span>
                  </div>
                )}
              </div>

              {/* Subtract Off Business Profit Toggle + Live Preview */}
              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recSubtractFromProfit}
                    onChange={e => setRecSubtractFromProfit(e.target.checked)}
                    className="mt-0.5 rounded"
                  />
                  <div>
                    <div className="font-semibold text-[var(--text)]">
                      Subtract off business Net Profit upon saving
                    </div>
                    <div className="text-[11px] text-[var(--text-dim)]">
                      Automatically deducts this {TYPE_META[recType].label.toLowerCase()} amount from reported Net Profit in Summary and Overview.
                    </div>
                  </div>
                </label>

                <div className="pt-2 border-t border-[var(--steel-line)] flex items-center justify-between font-mono text-[11px] tabular-nums">
                  <span className="text-[var(--text-dim)]">
                    Current Profit: <strong className="text-[var(--text)]">{fmt(sysFin.periodNetProfit)}</strong>
                  </span>
                  <span
                    className={`font-bold ${
                      projectedProfitAfterDraft >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    After Save: {fmt(projectedProfitAfterDraft)}
                  </span>
                </div>
              </div>

              {/* Optional Per-Entry Signature */}
              <CustomerSignaturePad
                value={recSignatureUrl}
                onChange={setRecSignatureUrl}
                signerLabel={
                  investors.find(i => i.id === recInvestorId)?.name || 'Investor / Receiver'
                }
                height={95}
              />

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => {
                    setEditingRecord(null);
                    setIsRecordModalOpen(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold uppercase hover:brightness-110 transition cursor-pointer"
                >
                  {editingRecord ? 'Update Entry' : `Save ${TYPE_META[recType].label}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: INDIVIDUAL INVESTOR PASSBOOK & PROFIT/PAYBACK INSPECTOR          */}
      {/* ========================================================================= */}
      {inspectedSummary && (
        <div
          className="fixed inset-0 z-[106] flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
          onClick={() => setInspectedInvestorId(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-4xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden my-auto max-h-[92dvh] flex flex-col"
          >
            {/* Dossier Top Header */}
            <div className="px-5 py-4 border-b border-[var(--steel-line)] bg-[var(--panel-raised)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {inspectedSummary.investor.photoUrl ? (
                  <img
                    src={inspectedSummary.investor.photoUrl}
                    alt={inspectedSummary.investor.name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover border border-[var(--steel-line)] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-[var(--panel)] border border-[var(--steel-line)] flex items-center justify-center font-serif font-bold text-base text-[var(--yellow)] shrink-0">
                    {getInitials(inspectedSummary.investor.name)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <BookOpen size={15} className="text-[var(--yellow)] shrink-0" />
                    <h3 className="font-serif font-bold text-lg text-[var(--text)] truncate">
                      {inspectedSummary.investor.name} — Partner Passbook
                    </h3>
                  </div>
                  <p className="text-xs font-mono text-[var(--text-dim)] truncate">
                    {inspectedSummary.investor.roleOrRelation || 'Capital Partner'} · Pool Weight: {inspectedSummary.capitalContributionPct}% · Profit Share: {inspectedSummary.effectiveSharePct}% ({inspectedSummary.shareMode === 'agreed' ? 'Agreed' : 'Pro-Rata'})
                    {inspectedSummary.investor.phone ? ` · ${inspectedSummary.investor.phone}` : ''}
                    {inspectedSummary.investor.cnic ? ` · CNIC: ${inspectedSummary.investor.cnic}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={generatingPdfInvestorId !== null}
                  onClick={() => handleExportInvestorDossierPdf(inspectedSummary)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--yellow)] text-black hover:brightness-105 text-xs font-bold transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  <FileText size={13} />
                  <span>
                    {generatingPdfInvestorId === inspectedSummary.investor.id
                      ? 'Generating PDF...'
                      : 'Download Statement PDF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const inv = inspectedSummary.investor;
                    setInspectedInvestorId(null);
                    openInvestorModal(inv);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition cursor-pointer flex items-center gap-1.5"
                >
                  <Edit2 size={13} />
                  <span>Edit Profile</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedInvestorId(null)}
                  className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Passbook Body */}
            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {/* 5-Column Financial Summary Strip */}
              <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--steel-line)] font-mono tabular-nums">
                <div className="p-3">
                  <div className="text-[10px] text-[var(--text-dim)] uppercase">Capital Invested</div>
                  <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {fmt(inspectedSummary.totalInvested)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] text-[var(--text-dim)] uppercase">Principal Repaid</div>
                  <div className="text-base font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                    {fmt(inspectedSummary.totalPrincipalPayback)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] text-[var(--text-dim)] uppercase">Principal Due</div>
                  <div className="text-base font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                    {fmt(inspectedSummary.remainingPrincipalOwed)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] text-[var(--text-dim)] uppercase">Profit Earned / Paid</div>
                  <div className="text-sm font-bold text-sky-600 dark:text-sky-400 mt-0.5">
                    {fmt(inspectedSummary.estimatedProfitShareEntitlement)} / {fmt(inspectedSummary.totalProfitPayout)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] text-[var(--text-dim)] uppercase">Total Remaining Due</div>
                  <div className="text-base font-black text-[var(--text)] mt-0.5">
                    {fmt(inspectedSummary.totalRemainingClaim)}
                  </div>
                </div>
              </div>

              {/* Action Bar + Verified Signature */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openRecordModal(inspectedSummary.investor.id, 'investment')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 hover:text-black border border-emerald-500/35 text-emerald-600 dark:text-emerald-400 font-bold transition cursor-pointer"
                  >
                    + Add Investment
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openRecordModal(
                        inspectedSummary.investor.id,
                        'payback',
                        inspectedSummary.remainingPrincipalOwed
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 hover:text-black border border-amber-500/35 text-amber-600 dark:text-amber-400 font-bold transition cursor-pointer"
                  >
                    Pay Principal ({fmt(inspectedSummary.remainingPrincipalOwed)})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openRecordModal(
                        inspectedSummary.investor.id,
                        'profit_payout',
                        inspectedSummary.remainingProfitShareOwed
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500 hover:text-black border border-sky-500/35 text-sky-600 dark:text-sky-400 font-bold transition cursor-pointer"
                  >
                    Distribute Profit ({fmt(inspectedSummary.remainingProfitShareOwed)})
                  </button>
                </div>

                {inspectedSummary.investor.signatureUrl && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-[var(--text-dim)]">Agreement Signature:</span>
                    <div className="h-9 px-2 bg-white rounded border border-slate-300 flex items-center justify-center">
                      <img
                        src={inspectedSummary.investor.signatureUrl}
                        alt="Partner Signature"
                        className="h-7 w-auto max-w-[120px] object-contain"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Chronological Running Balance Passbook Table */}
              <div className="border border-[var(--steel-line)] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--steel-line)] bg-[var(--panel-raised)] text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3">Narration / Channel</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3 text-right">Principal Bal.</th>
                        <th className="py-2.5 px-3 text-right">Profit Paid Cum.</th>
                        <th className="py-2.5 px-3 text-center">Proof</th>
                        <th className="py-2.5 px-3 text-right">Edit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--steel-line)] font-mono tabular-nums">
                      {inspectedPassbook.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-[var(--text-dim)]">
                            No deposits, paybacks, or profit payouts recorded for this investor yet.
                          </td>
                        </tr>
                      ) : (
                        inspectedPassbook.map(row => {
                          const rec = row.record;
                          const meta = TYPE_META[rec.type];
                          return (
                            <tr
                              key={`pb_${rec.id}`}
                              className={rec.isReversed ? 'opacity-45 line-through' : 'hover:bg-[var(--panel-raised)]/40'}
                            >
                              <td className="py-2.5 px-3 whitespace-nowrap text-[var(--text)]">
                                {rec.date}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className={`font-semibold ${meta.colorClass}`}>{meta.label}</span>
                                {rec.type === 'investment' && (
                                  <div className="text-[9px] text-[var(--text-dim)]">
                                    {rec.paymentMode === 'installment'
                                      ? rec.installmentLabel || 'Installment'
                                      : 'Full Amount'}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-sans max-w-[210px] truncate text-[var(--text)]">
                                {rec.purposeOrNote} ({rec.method})
                              </td>
                              <td className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${meta.colorClass}`}>
                                {rec.type === 'investment' ? '+' : '−'}{fmt(rec.amount)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold text-[var(--text)] whitespace-nowrap">
                                {fmt(row.runningPrincipalBalance)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-sky-600 dark:text-sky-400 whitespace-nowrap">
                                {fmt(row.runningProfitPaid)}
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                {rec.proofAttachment ? (
                                  <button
                                    type="button"
                                    onClick={() => setViewingProofRecord(rec)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 text-[10px] font-bold hover:bg-emerald-500 hover:text-black cursor-pointer"
                                    title={`View ${rec.proofAttachment.fileName}`}
                                  >
                                    {rec.proofAttachment.fileType === 'pdf' ? (
                                      <FileText size={10} />
                                    ) : (
                                      <ImageIcon size={10} />
                                    )}
                                    <span>{rec.proofAttachment.fileType === 'pdf' ? 'PDF' : 'JPG'}</span>
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-[var(--text-dim)]">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => openRecordModal(rec.investorId, rec.type, rec.amount, rec)}
                                  className="p-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                                  title="Edit entry"
                                >
                                  <Edit2 size={11} />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: SIGNATURE ENLARGE VIEWER                                         */}
      {/* ========================================================================= */}
      {previewSignatureData && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setPreviewSignatureData(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="font-semibold text-sm text-[var(--text)]">{previewSignatureData.title}</h4>
                {previewSignatureData.subtitle && (
                  <p className="text-xs font-mono text-[var(--text-dim)]">{previewSignatureData.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewSignatureData(null)}
                className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <div className="bg-white rounded-lg p-4 border border-slate-300 flex items-center justify-center">
              <img
                src={previewSignatureData.signatureUrl}
                alt={previewSignatureData.title}
                className="max-h-48 w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: CREATE / EDIT MONTHLY DIVIDEND SCHEDULE                          */}
      {/* ========================================================================= */}
      {isScheduleModalOpen && (
        <div
          className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setIsScheduleModalOpen(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-2xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-[var(--steel-line)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar size={17} className="text-[var(--yellow)]" />
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  {editingSchedule ? 'Edit Monthly Dividend Schedule' : 'Schedule Monthly Dividend Payout'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsScheduleModalOpen(false)}
                className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveScheduleSubmit} className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Schedule Name
                  </label>
                  <input
                    type="text"
                    required
                    value={schedName}
                    onChange={e => setSchedName(e.target.value)}
                    placeholder="e.g. Monthly Partner Dividend — 1st of Month"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Monthly Payout Day
                  </label>
                  <select
                    value={schedDay}
                    onChange={e => setSchedDay(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm font-mono text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  >
                    {Array.from({ length: 28 }, (_, i) => i + 1).map(day => (
                      <option key={`sched_day_${day}`} value={day}>
                        Day {day} of every month
                      </option>
                    ))}
                    <option value={31}>Last Day of Month (28–31)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Start Month (Effective Cycle)
                  </label>
                  <input
                    type="month"
                    value={schedStartMonth}
                    onChange={e => setSchedStartMonth(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm font-mono text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Monthly Profit Pool Source
                  </label>
                  <select
                    value={schedPoolSource}
                    onChange={e => setSchedPoolSource(e.target.value as DividendPoolSource)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  >
                    <option value="live_net_profit">Live Monthly Net Profit ({fmt(Math.max(0, Math.round(monthlySysFin.periodNetProfit)))})</option>
                    <option value="live_operating_profit">Live Operating Profit ({fmt(Math.max(0, Math.round(monthlySysFin.periodOperatingProfitBeforeInvestments)))})</option>
                    <option value="fixed_pool">Fixed Monthly Pool (Rs)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Partner Allocation Basis
                  </label>
                  <select
                    value={schedBasisMode}
                    onChange={e => setSchedBasisMode(e.target.value as DividendBasisMode)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  >
                    <option value="capital_pro_rata">Capital Contributed % (Pro-Rata)</option>
                    <option value="agreed_share">Agreed Profile % (Investor Cards)</option>
                    <option value="equal_split">Equal Split Among Selected Investors</option>
                  </select>
                </div>

                {schedPoolSource === 'fixed_pool' && (
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                      Fixed Monthly Pool (Rs)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={schedFixedAmount}
                      onChange={e => setSchedFixedAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Owner Retained Share (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={schedOwnerRetainedPct}
                    onChange={e => setSchedOwnerRetainedPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Payout Payment Method
                  </label>
                  <select
                    value={schedMethod}
                    onChange={e => setSchedMethod(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  >
                    <option value="Bank">Bank</option>
                    <option value="Online Transfer">Online Transfer</option>
                    <option value="Cash">Cash</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>

              {/* Eligible Investors Selector */}
              <div className="border border-[var(--steel-line)] rounded-lg p-3.5 space-y-2.5 bg-[var(--bg)]/35">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    Participating Investors
                  </span>
                  <div className="inline-flex items-center rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
                    <button
                      type="button"
                      onClick={() => setSchedIncludeAllInvestors(true)}
                      className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                        schedIncludeAllInvestors
                          ? 'bg-[var(--yellow)] text-black font-bold'
                          : 'text-[var(--text-dim)]'
                      }`}
                    >
                      All Active Investors
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSchedIncludeAllInvestors(false);
                        if (schedSelectedIds.length === 0) {
                          setSchedSelectedIds(portfolio.investorSummaries.map(s => s.investor.id));
                        }
                      }}
                      className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                        !schedIncludeAllInvestors
                          ? 'bg-[var(--yellow)] text-black font-bold'
                          : 'text-[var(--text-dim)]'
                      }`}
                    >
                      Custom Selection
                    </button>
                  </div>
                </div>

                {!schedIncludeAllInvestors && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {portfolio.investorSummaries.map(s => {
                      const checked = schedSelectedIds.includes(s.investor.id);
                      return (
                        <label
                          key={`sched_pick_${s.investor.id}`}
                          className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition ${
                            checked
                              ? 'bg-[var(--panel)] border-[var(--yellow)] text-[var(--text)]'
                              : 'bg-transparent border-[var(--steel-line)] text-[var(--text-dim)]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDraftScheduleInvestor(s.investor.id)}
                            className="accent-[var(--yellow)] cursor-pointer"
                          />
                          <span>{s.investor.name}</span>
                          <span className="font-mono text-[10px] text-[var(--text-dim)]">
                            ({s.capitalContributionPct}%)
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Execution & Accounting Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[var(--steel-line)] bg-[var(--bg)]/35 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={schedAutoExecute}
                    onChange={e => setSchedAutoExecute(e.target.checked)}
                    className="mt-0.5 accent-[var(--yellow)] cursor-pointer"
                  />
                  <div>
                    <div className="font-semibold text-[var(--text)]">
                      Auto-execute on due date
                    </div>
                    <div className="text-[11px] text-[var(--text-dim)]">
                      Automatically logs monthly profit payouts when the scheduled day arrives.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[var(--steel-line)] bg-[var(--bg)]/35 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={schedSubtractFromProfit}
                    onChange={e => setSchedSubtractFromProfit(e.target.checked)}
                    className="mt-0.5 accent-[var(--yellow)] cursor-pointer"
                  />
                  <div>
                    <div className="font-semibold text-[var(--text)]">
                      Subtract from Net Profit ledger
                    </div>
                    <div className="text-[11px] text-[var(--text-dim)]">
                      Deducts paid dividends from business Net Profit automatically.
                    </div>
                  </div>
                </label>

                <label className="sm:col-span-2 flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[var(--steel-line)] bg-[var(--bg)]/35 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={schedIsActive}
                    onChange={e => setSchedIsActive(e.target.checked)}
                    className="accent-[var(--yellow)] cursor-pointer"
                  />
                  <span className="font-semibold text-[var(--text)]">
                    Schedule Active (uncheck to pause recurring monthly runs)
                  </span>
                </label>
              </div>

              {/* Live Projected Payout Breakdown Preview */}
              <div className="border border-[var(--steel-line)] rounded-lg overflow-hidden">
                <div className="px-3.5 py-2.5 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="font-bold text-[var(--text)]">LIVE MONTHLY PAYOUT PREVIEW</span>
                  <span className="text-[var(--text-dim)]">
                    Pool: {fmt(draftSchedulePreview.poolAmount)} · Partner Payout:{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {fmt(draftSchedulePreview.totalAllocated)}
                    </strong>
                  </span>
                </div>
                <div className="p-3 space-y-1.5 text-xs font-mono tabular-nums">
                  {draftSchedulePreview.rows.length === 0 ? (
                    <div className="text-[var(--text-dim)] text-center py-2">
                      Select at least one investor to preview monthly payouts.
                    </div>
                  ) : (
                    draftSchedulePreview.rows.map(r => (
                      <div
                        key={`modal_prev_${r.investorId}`}
                        className="flex items-center justify-between py-1 border-b border-[var(--steel-line)] last:border-b-0"
                      >
                        <span className="font-sans text-[var(--text)] font-medium">
                          {r.investorName}
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="text-[var(--text-dim)]">{r.sharePct}%</span>
                          <span className="font-bold text-sky-600 dark:text-sky-400 min-w-[90px] text-right">
                            {fmt(r.payoutAmount)}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => setIsScheduleModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!schedIncludeAllInvestors && schedSelectedIds.length === 0}
                  className="px-5 py-2 rounded-lg text-xs font-bold bg-[var(--yellow)] text-black hover:brightness-105 disabled:opacity-45 cursor-pointer"
                >
                  {editingSchedule ? 'Save Schedule Changes' : 'Create Monthly Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: QUICK-ACTION PROFIT PAYOUT DISTRIBUTION MODAL                    */}
      {/* ========================================================================= */}
      {isQuickPayoutModalOpen && (
        <div
          className="fixed inset-0 z-[108] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setIsQuickPayoutModalOpen(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-2xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-[var(--steel-line)] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-600 dark:text-sky-400">
                  <Wallet size={16} />
                </div>
                <div>
                  <h3 className="font-serif font-bold text-base text-[var(--text)]">
                    Quick Profit Payout Distribution
                  </h3>
                  <p className="text-[11px] text-[var(--text-dim)]">
                    Instantly record a single investor profit payout or split a pool across partners.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickPayoutModalOpen(false)}
                className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleQuickPayoutSubmit} className="p-5 overflow-y-auto space-y-4">
              {/* Distribution Mode Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[var(--bg)] border border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => setQpMode('distribution')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                    qpMode === 'distribution'
                      ? 'bg-[var(--yellow)] text-black shadow-sm'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Multi-Investor Split ({portfolio.investorSummaries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQpMode('single')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                    qpMode === 'single'
                      ? 'bg-[var(--yellow)] text-black shadow-sm'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  Single Investor Payout
                </button>
              </div>

              {qpMode === 'distribution' ? (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                        Split Allocation Basis
                      </label>
                      <select
                        value={qpSplitBasis}
                        onChange={e =>
                          setQpSplitBasis(
                            e.target.value as 'capital_pro_rata' | 'agreed_share' | 'equal_split' | 'custom'
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                      >
                        <option value="capital_pro_rata">Capital Contributed % (Pro-Rata)</option>
                        <option value="agreed_share">Agreed Profile %</option>
                        <option value="equal_split">Equal Split</option>
                        <option value="custom">Custom Per-Investor Amounts</option>
                      </select>
                    </div>

                    {qpSplitBasis !== 'custom' && (
                      <div>
                        <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                          Total Profit Pool to Distribute (Rs)
                        </label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          required
                          value={qpPoolAmount}
                          onChange={e => setQpPoolAmount(e.target.value)}
                          placeholder="e.g. 50000"
                          className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm font-mono font-bold tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                        />
                      </div>
                    )}
                  </div>

                  {/* Quick Pool Presets */}
                  {qpSplitBasis !== 'custom' && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
                      <span className="text-[var(--text-dim)] mr-1">Quick Fill:</span>
                      {portfolio.totalRemainingProfitPayableAll > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setQpPoolAmount(String(Math.round(portfolio.totalRemainingProfitPayableAll)))
                          }
                          className="px-2.5 py-1 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] cursor-pointer transition"
                        >
                          Profit Due ({fmt(portfolio.totalRemainingProfitPayableAll)})
                        </button>
                      )}
                      {monthlySysFin.periodNetProfit > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setQpPoolAmount(String(Math.round(monthlySysFin.periodNetProfit)))
                          }
                          className="px-2.5 py-1 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] cursor-pointer transition"
                        >
                          Monthly Net ({fmt(monthlySysFin.periodNetProfit)})
                        </button>
                      )}
                      {sysFin.periodNetProfit > 0 && (
                        <button
                          type="button"
                          onClick={() => setQpPoolAmount(String(Math.round(sysFin.periodNetProfit)))}
                          className="px-2.5 py-1 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] cursor-pointer transition"
                        >
                          Window Net ({fmt(sysFin.periodNetProfit)})
                        </button>
                      )}
                    </div>
                  )}

                  {/* Per-Investor Payout Preview / Selection Table */}
                  <div className="border border-[var(--steel-line)] rounded-lg overflow-hidden">
                    <div className="px-3.5 py-2 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between text-[11px] font-mono text-[var(--text-dim)]">
                      <span>PARTNER PAYOUT BREAKDOWN</span>
                      <span className="tabular-nums">
                        Total: <strong className="text-sky-600 dark:text-sky-400">{fmt(quickPayoutTotal)}</strong>
                      </span>
                    </div>
                    <div className="divide-y divide-[var(--steel-line)] max-h-56 overflow-y-auto">
                      {portfolio.investorSummaries.map(s => {
                        const included = !qpExcludedIds.includes(s.investor.id);
                        const previewRow = quickPayoutPreviewRows.find(
                          r => r.investorId === s.investor.id
                        );
                        return (
                          <div
                            key={`qp_row_${s.investor.id}`}
                            className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${
                              !included ? 'opacity-50' : ''
                            }`}
                          >
                            <label className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1">
                              <input
                                type="checkbox"
                                checked={included}
                                onChange={() => handleToggleQuickPayoutInvestor(s.investor.id)}
                                className="accent-[var(--yellow)] cursor-pointer shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-[var(--text)] truncate">
                                  {s.investor.name}
                                </div>
                                <div className="text-[10px] font-mono text-[var(--text-dim)] tabular-nums">
                                  Cap {s.capitalContributionPct}% · Due: {fmt(s.remainingProfitShareOwed)}
                                </div>
                              </div>
                            </label>

                            {qpSplitBasis === 'custom' ? (
                              <input
                                type="number"
                                min="0"
                                step="1"
                                disabled={!included}
                                value={qpCustomAmounts[s.investor.id] ?? ''}
                                onChange={e =>
                                  setQpCustomAmounts(prev => ({
                                    ...prev,
                                    [s.investor.id]: e.target.value
                                  }))
                                }
                                placeholder="0"
                                className="w-28 px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-right text-xs font-mono font-bold tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] disabled:opacity-40"
                              />
                            ) : (
                              <div className="text-right font-mono tabular-nums shrink-0">
                                <div className="font-bold text-sky-600 dark:text-sky-400">
                                  {included ? fmt(previewRow?.payoutAmount || 0) : 'Excluded'}
                                </div>
                                {included && previewRow && (
                                  <div className="text-[10px] text-[var(--text-dim)]">
                                    {previewRow.sharePct}% share
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                        Select Investor
                      </label>
                      <select
                        value={qpSingleInvestorId}
                        onChange={e => {
                          const nextId = e.target.value;
                          setQpSingleInvestorId(nextId);
                          const sum = summaryByInvestorId.get(nextId);
                          if (sum && sum.remainingProfitShareOwed > 0) {
                            setQpSingleAmount(String(Math.round(sum.remainingProfitShareOwed)));
                          }
                        }}
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                      >
                        {portfolio.investorSummaries.map(s => (
                          <option key={`qp_single_${s.investor.id}`} value={s.investor.id}>
                            {s.investor.name} (Due: {fmt(s.remainingProfitShareOwed)})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                        Payout Amount (Rs)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={qpSingleAmount}
                        onChange={e => setQpSingleAmount(e.target.value)}
                        placeholder="Enter profit payout amount"
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-sm font-mono font-bold tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                      />
                    </div>
                  </div>

                  {(() => {
                    const selected = summaryByInvestorId.get(qpSingleInvestorId);
                    if (!selected) return null;
                    return (
                      <div className="p-3 rounded-lg bg-[var(--bg)]/40 border border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                        <div className="space-y-0.5">
                          <div className="text-[var(--text-dim)]">
                            Entitled Profit: <strong className="text-[var(--text)]">{fmt(selected.estimatedProfitShareEntitlement)}</strong> · Already Paid: <strong className="text-sky-600 dark:text-sky-400">{fmt(selected.totalProfitPayout)}</strong>
                          </div>
                          <div className="text-[var(--text-dim)]">
                            Remaining Profit Balance Due: <strong className="text-amber-600 dark:text-amber-400">{fmt(selected.remainingProfitShareOwed)}</strong>
                          </div>
                        </div>
                        {selected.remainingProfitShareOwed > 0 && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setQpSingleAmount(String(Math.round(selected.remainingProfitShareOwed * 0.5)))
                              }
                              className="px-2 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] cursor-pointer"
                            >
                              50% Due
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setQpSingleAmount(String(Math.round(selected.remainingProfitShareOwed)))
                              }
                              className="px-2 py-1 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] cursor-pointer"
                            >
                              Full Due ({fmt(selected.remainingProfitShareOwed)})
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Common Payout Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Payout Date
                  </label>
                  <input
                    type="date"
                    required
                    value={qpDate}
                    onChange={e => setQpDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Payment Method
                  </label>
                  <select
                    value={qpMethod}
                    onChange={e => setQpMethod(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  >
                    <option value="Bank">Bank</option>
                    <option value="Online Transfer">Online Transfer</option>
                    <option value="Cash">Cash</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                    Reference / Voucher #
                  </label>
                  <input
                    type="text"
                    value={qpRefNo}
                    onChange={e => setQpRefNo(e.target.value)}
                    placeholder="Optional ref #"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                  Note / Narration (Optional)
                </label>
                <input
                  type="text"
                  value={qpNote}
                  onChange={e => setQpNote(e.target.value)}
                  placeholder="Auto-generated breakdown note if left blank"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--steel-line)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[var(--steel-line)] bg-[var(--bg)]/35 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={qpSubtractFromProfit}
                  onChange={e => setQpSubtractFromProfit(e.target.checked)}
                  className="accent-[var(--yellow)] cursor-pointer"
                />
                <span className="font-medium text-[var(--text)]">
                  Subtract profit payout distribution from business Net Profit ledger
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => setIsQuickPayoutModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={quickPayoutPayableRows.length === 0 || quickPayoutTotal <= 0}
                  className="flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-bold bg-[var(--yellow)] text-black hover:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer tabular-nums"
                >
                  <Wallet size={14} />
                  <span>
                    Record Payout{quickPayoutPayableRows.length === 1 ? '' : 's'} ({quickPayoutPayableRows.length} · {fmt(quickPayoutTotal)})
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 7: MONTH-BY-MONTH COMPOUNDING GROWTH FACTORS DRILL-DOWN             */}
      {/* ========================================================================= */}
      {isCompoundingDrilldownOpen && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setIsCompoundingDrilldownOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Month-by-Month Compounding Portfolio Growth Factors"
            onClick={e => e.stopPropagation()}
            className="w-full max-w-5xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <BarChart3 size={18} />
                </div>
                <div>
                  <h3 className="font-serif font-bold text-base sm:text-lg text-[var(--text)]">
                    Month-by-Month Compounding Portfolio Growth Factors
                  </h3>
                  <p className="text-[11px] text-[var(--text-dim)]">
                    Full financial factor decomposition: Capital Injection Factor + Profit Yield Factor = Monthly Growth Factor (Closing ÷ Opening).
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const headers = [
                      'Month',
                      'Opening Base (Rs)',
                      'Capital Added (Rs)',
                      'Profit Paid (Rs)',
                      'Principal Payback (Rs)',
                      'Active Principal (Rs)',
                      'Closing Value (Rs)',
                      'Capital Factor (+x)',
                      'Yield Factor (+x)',
                      'Total Growth Factor (x)',
                      'MoM Growth (%)',
                      'Cumulative Multiplier (x)',
                      'Annualized Pace (%)'
                    ];
                    const rows = monthlyCompoundingFactors.rows.map(r => [
                      r.monthKey,
                      r.openingValue,
                      r.invested,
                      r.profitPayout,
                      r.principalPayback,
                      r.closingActivePrincipal,
                      r.closingValue,
                      r.monthlyFactor !== null ? `+${r.capitalFactor.toFixed(4)}x` : '—',
                      r.monthlyFactor !== null ? `+${r.yieldFactor.toFixed(4)}x` : '—',
                      r.monthlyFactor !== null ? `${r.monthlyFactor.toFixed(4)}x` : r.isSeedMonth ? 'Seed Base' : '1.0000x',
                      `${r.momPct > 0 ? '+' : ''}${r.momPct.toFixed(2)}%`,
                      `${r.cumulativeMultiplier.toFixed(4)}x`,
                      r.monthlyFactor !== null ? `${r.annualizedMonthRatePct.toFixed(1)}%` : '—'
                    ]);
                    downloadCSV(`Compounding_Growth_Factors_${todayISO()}`, headers, rows);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] cursor-pointer transition"
                >
                  <Download size={12} />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const headers = [
                      'Month',
                      'Opening',
                      '+ Capital',
                      '+ Profit',
                      '- Payback',
                      'Closing Total',
                      'Cap Factor',
                      'Yield Factor',
                      'Total Factor',
                      'Cumul x'
                    ];
                    const rows = monthlyCompoundingFactors.rows.map(r => [
                      `${r.monthLabel} (${r.monthKey})`,
                      fmt(r.openingValue),
                      r.invested > 0 ? `+${fmt(r.invested)}` : '-',
                      r.profitPayout > 0 ? `+${fmt(r.profitPayout)}` : '-',
                      r.principalPayback > 0 ? `-${fmt(r.principalPayback)}` : '-',
                      fmt(r.closingValue),
                      r.monthlyFactor !== null ? `+${r.capitalFactor.toFixed(4)}x` : '-',
                      r.monthlyFactor !== null ? `+${r.yieldFactor.toFixed(4)}x` : '-',
                      r.monthlyFactor !== null ? `${r.monthlyFactor.toFixed(4)}x` : r.isSeedMonth ? 'Seed' : '1.0000x',
                      `${r.cumulativeMultiplier.toFixed(4)}x`
                    ]);
                    exportTablePDF(
                      'Month-by-Month Compounding Growth Factors Report',
                      headers,
                      rows,
                      `Compounding_Growth_Factors_${todayISO()}`,
                      'landscape',
                      companyName,
                      `Seed Base: ${fmt(monthlyCompoundingFactors.seedBase)} · Latest Portfolio: ${fmt(monthlyCompoundingFactors.latestClosing)} · Cumulative Multiplier: ${monthlyCompoundingFactors.overallMultiplier.toFixed(3)}x`,
                      `CMGR: ${momPortfolioStats.cmgrPct > 0 ? '+' : ''}${momPortfolioStats.cmgrPct.toFixed(2)}%/mo · Annualized CAGR: ${momPortfolioStats.cagrPct.toFixed(1)}%/yr · Generated ${todayISO()}`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-xs font-bold text-[var(--text)] cursor-pointer transition"
                >
                  <FileText size={12} />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsCompoundingDrilldownOpen(false)}
                  className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="Close compounding factors modal"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Top Compounding Summary Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--steel-line)] border-b border-[var(--steel-line)] bg-[var(--bg)]/40 font-mono tabular-nums">
              <div className="p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                  Seed Baseline
                </div>
                <div className="text-sm font-bold text-[var(--text)] mt-0.5">
                  {fmt(monthlyCompoundingFactors.seedBase)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                  Latest Portfolio Total
                </div>
                <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {fmt(monthlyCompoundingFactors.latestClosing)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                  Active Principal
                </div>
                <div className="text-sm font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                  {fmt(monthlyCompoundingFactors.latestActivePrincipal)}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                  Cumulative Multiplier
                </div>
                <div className="text-sm font-bold text-sky-600 dark:text-sky-400 mt-0.5">
                  {monthlyCompoundingFactors.overallMultiplier.toFixed(3)}×
                </div>
              </div>
              <div className="p-3.5 col-span-2 sm:col-span-1">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                  CMGR / CAGR Pace
                </div>
                <div className="text-sm font-bold text-[var(--yellow)] mt-0.5">
                  {momPortfolioStats.cmgrPct > 0 ? '+' : ''}
                  {momPortfolioStats.cmgrPct.toFixed(2)}%/mo · {momPortfolioStats.cagrPct.toFixed(1)}%/yr
                </div>
              </div>
            </div>

            <div className="overflow-auto flex-1 flex flex-col">
              {/* Interactive Financial Factor Breakdown Inspector for Selected Month */}
              {activeCompoundingRow && (
                <div className="p-4 border-b border-[var(--steel-line)] bg-[var(--panel-raised)]/35 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--yellow)]/15 border border-[var(--yellow)]/40 text-xs font-mono font-bold text-[var(--yellow)]">
                        <Calculator size={12} />
                        <span>
                          {activeCompoundingRow.monthLabel} ({activeCompoundingRow.monthKey})
                        </span>
                      </span>
                      <span className="text-[11px] font-mono text-[var(--text-dim)]">
                        {activeCompoundingRow.txCount} {activeCompoundingRow.txCount === 1 ? 'ledger entry' : 'ledger entries'} ·{' '}
                        {activeCompoundingRow.isSeedMonth
                          ? 'Initial Seed Month'
                          : `Factor ${
                              activeCompoundingRow.monthlyFactor !== null
                                ? `${activeCompoundingRow.monthlyFactor.toFixed(4)}×`
                                : '1.0000×'
                            }`}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {(() => {
                        const idx = monthlyCompoundingFactors.rows.findIndex(
                          r => r.monthKey === activeCompoundingRow.monthKey
                        );
                        const prevRow = idx > 0 ? monthlyCompoundingFactors.rows[idx - 1] : null;
                        const nextRow =
                          idx >= 0 && idx < monthlyCompoundingFactors.rows.length - 1
                            ? monthlyCompoundingFactors.rows[idx + 1]
                            : null;
                        return (
                          <>
                            <button
                              type="button"
                              disabled={!prevRow}
                              onClick={() => prevRow && setSelectedCompoundingMonthKey(prevRow.monthKey)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] font-mono text-[var(--text)] disabled:opacity-35 cursor-pointer"
                              title="Inspect previous month"
                            >
                              <ChevronLeft size={12} />
                              <span>Prev</span>
                            </button>
                            <button
                              type="button"
                              disabled={!nextRow}
                              onClick={() => nextRow && setSelectedCompoundingMonthKey(nextRow.monthKey)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[11px] font-mono text-[var(--text)] disabled:opacity-35 cursor-pointer"
                              title="Inspect next month"
                            >
                              <span>Next</span>
                              <ChevronRight size={12} />
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Factor Decomposition Visual Equation & Bar */}
                  <div className="bg-[var(--bg)]/60 border border-[var(--steel-line)] rounded-lg p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <span className="text-[var(--text-dim)] uppercase tracking-wider text-[10px]">
                        Monthly Factor Decomposition Equation
                      </span>
                      {activeCompoundingRow.monthlyFactor !== null ? (
                        <span className="text-[var(--text)] font-bold">
                          1.0000 (Base) +{' '}
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {activeCompoundingRow.capitalFactor.toFixed(4)} (Capital)
                          </span>{' '}
                          +{' '}
                          <span className="text-sky-600 dark:text-sky-400">
                            {activeCompoundingRow.yieldFactor.toFixed(4)} (Profit Yield)
                          </span>{' '}
                          ={' '}
                          <span className="text-amber-600 dark:text-amber-400">
                            {activeCompoundingRow.monthlyFactor.toFixed(4)}×
                          </span>
                        </span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                          Seed Baseline Established: {fmt(activeCompoundingRow.closingValue)} (1.0000×)
                        </span>
                      )}
                    </div>

                    {activeCompoundingRow.monthlyFactor !== null &&
                      activeCompoundingRow.monthlyFactor > 0 && (() => {
                        const total = activeCompoundingRow.monthlyFactor;
                        const baseW = (1 / total) * 100;
                        const capW = (activeCompoundingRow.capitalFactor / total) * 100;
                        const yieldW = Math.max(0, 100 - baseW - capW);
                        return (
                          <svg
                            viewBox="0 0 100 6"
                            preserveAspectRatio="none"
                            className="w-full h-2.5 rounded-full overflow-hidden bg-[var(--panel-raised)] border border-[var(--steel-line)] block"
                            role="img"
                            aria-label="Factor decomposition visual breakdown bar"
                          >
                            <rect x={0} y={0} width={baseW} height={6} fill="#64748B" fillOpacity={0.7}>
                              <title>Opening Base (1.0000x)</title>
                            </rect>
                            {capW > 0 && (
                              <rect x={baseW} y={0} width={capW} height={6} fill="#10B981">
                                <title>{`Capital Factor: +${activeCompoundingRow.capitalFactor.toFixed(4)}x`}</title>
                              </rect>
                            )}
                            {yieldW > 0 && (
                              <rect x={baseW + capW} y={0} width={yieldW} height={6} fill="#0EA5E9">
                                <title>{`Profit Yield Factor: +${activeCompoundingRow.yieldFactor.toFixed(4)}x`}</title>
                              </rect>
                            )}
                          </svg>
                        );
                      })()}
                  </div>

                  {/* 4 Financial Factor Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px] font-mono tabular-nums">
                    {/* Card A: Capital Velocity */}
                    <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-3 space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
                        1. Capital Flow Factors
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">Opening Base</span>
                        <span className="text-[var(--text)]">{fmt(activeCompoundingRow.openingValue)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">+ Capital Added</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          +{fmt(activeCompoundingRow.invested)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">− Principal Repaid</span>
                        <span className="text-amber-600 dark:text-amber-400">
                          −{fmt(activeCompoundingRow.principalPayback)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-[var(--steel-line)] font-bold">
                        <span className="text-[var(--text)]">Active Principal</span>
                        <span className="text-[var(--text)]">
                          {fmt(activeCompoundingRow.closingActivePrincipal)}
                        </span>
                      </div>
                    </div>

                    {/* Card B: Return & Yield Factors */}
                    <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-3 space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
                        2. Profit Yield Factors
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">+ Month Profit Paid</span>
                        <span className="text-sky-600 dark:text-sky-400">
                          +{fmt(activeCompoundingRow.profitPayout)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">Yield vs Opening</span>
                        <span className="text-sky-600 dark:text-sky-400">
                          +{(activeCompoundingRow.yieldFactor * 100).toFixed(2)}%
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">Yield vs Active Cap</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          +{activeCompoundingRow.profitYieldOnActivePct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-[var(--steel-line)] font-bold">
                        <span className="text-[var(--text)]">Cumul. Profit Paid</span>
                        <span className="text-sky-600 dark:text-sky-400">
                          {fmt(activeCompoundingRow.cumulativeProfitPaid)}
                        </span>
                      </div>
                    </div>

                    {/* Card C: Compounding Mechanics */}
                    <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-3 space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
                        3. Compounding Mechanics
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">Monthly Factor</span>
                        <span className="font-bold text-amber-600 dark:text-amber-400">
                          {activeCompoundingRow.monthlyFactor !== null
                            ? `${activeCompoundingRow.monthlyFactor.toFixed(4)}×`
                            : 'Seed Base'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">Chained Factor</span>
                        <span className="font-bold text-sky-600 dark:text-sky-400">
                          {activeCompoundingRow.cumulativeMultiplier.toFixed(4)}×
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-dim)]">Annualized Run-Rate</span>
                        <span className="text-[var(--yellow)]">
                          {activeCompoundingRow.annualizedMonthRatePct > 0 ? '+' : ''}
                          {activeCompoundingRow.annualizedMonthRatePct.toFixed(1)}%/yr
                        </span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-[var(--steel-line)] font-bold">
                        <span className="text-[var(--text)]">Cumul. Payback %</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {activeCompoundingRow.paybackRatioPct}%
                        </span>
                      </div>
                    </div>

                    {/* Card D: Partner Attribution in Month */}
                    <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg p-3 space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
                        4. Partner Breakdown
                      </div>
                      {activeCompoundingRow.investorBreakdowns.length === 0 ? (
                        <div className="text-[11px] font-sans text-[var(--text-dim)] pt-2">
                          No partner transactions recorded in {activeCompoundingRow.monthLabel} (carry-forward compounding month).
                        </div>
                      ) : (
                        <div className="space-y-1 max-h-24 overflow-y-auto pr-0.5">
                          {activeCompoundingRow.investorBreakdowns.map(inv => (
                            <div
                              key={`cmp_inv_${activeCompoundingRow.monthKey}_${inv.investorId}`}
                              className="flex items-center justify-between gap-2 text-[10px]"
                            >
                              <span className="text-[var(--text)] truncate font-sans font-medium">
                                {inv.investorName}
                              </span>
                              <span className="shrink-0 text-right">
                                {inv.invested > 0 && (
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    +{fmt(inv.invested)}
                                  </span>
                                )}
                                {inv.profitPayout > 0 && (
                                  <span className="text-sky-600 dark:text-sky-400 ml-1">
                                    +{fmt(inv.profitPayout)}
                                  </span>
                                )}
                                {inv.principalPayback > 0 && (
                                  <span className="text-amber-600 dark:text-amber-400 ml-1">
                                    −{fmt(inv.principalPayback)}
                                  </span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Month-by-Month Compounding Table */}
              <div className="overflow-auto flex-1">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
                    <tr>
                      <th className="py-2.5 px-4">Month</th>
                      <th className="py-2.5 px-3 text-right">Opening Base</th>
                      <th className="py-2.5 px-3 text-right">+ Capital</th>
                      <th className="py-2.5 px-3 text-right">+ Profit Paid</th>
                      <th className="py-2.5 px-3 text-right">− Payback</th>
                      <th className="py-2.5 px-3 text-right">Closing Total</th>
                      <th className="py-2.5 px-3 text-right">Cap Factor</th>
                      <th className="py-2.5 px-3 text-right">Yield Factor</th>
                      <th className="py-2.5 px-3 text-right">Total Factor</th>
                      <th className="py-2.5 px-4 text-right">Cumulative ×</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--steel-line)] font-mono tabular-nums">
                    {monthlyCompoundingFactors.rows
                      .slice()
                      .reverse()
                      .map(row => {
                        const isSelected = activeCompoundingRow?.monthKey === row.monthKey;
                        return (
                          <tr
                            key={`cmp_fac_${row.monthKey}`}
                            onClick={() => setSelectedCompoundingMonthKey(row.monthKey)}
                            className={`cursor-pointer transition ${
                              isSelected
                                ? 'bg-[var(--yellow)]/10 ring-1 ring-inset ring-[var(--yellow)]/45'
                                : 'hover:bg-[var(--panel-raised)]/45'
                            }`}
                          >
                            <td className="py-2.5 px-4 font-semibold text-[var(--text)] whitespace-nowrap">
                              <span className={isSelected ? 'text-[var(--yellow)]' : ''}>
                                {row.monthLabel}
                              </span>
                              <span className="ml-1.5 text-[10px] text-[var(--text-dim)] font-normal">
                                ({row.monthKey})
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right text-[var(--text-dim)] whitespace-nowrap">
                              {fmt(row.openingValue)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                              {row.invested > 0 ? `+${fmt(row.invested)}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right text-sky-600 dark:text-sky-400 whitespace-nowrap">
                              {row.profitPayout > 0 ? `+${fmt(row.profitPayout)}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right text-amber-600 dark:text-amber-400 whitespace-nowrap">
                              {row.principalPayback > 0 ? `−${fmt(row.principalPayback)}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-[var(--text)] whitespace-nowrap">
                              {fmt(row.closingValue)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                              {row.monthlyFactor !== null && row.capitalFactor > 0
                                ? `+${row.capitalFactor.toFixed(4)}×`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right text-sky-600 dark:text-sky-400 whitespace-nowrap">
                              {row.monthlyFactor !== null && row.yieldFactor > 0
                                ? `+${row.yieldFactor.toFixed(4)}×`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                              {row.monthlyFactor !== null
                                ? `${row.monthlyFactor.toFixed(4)}×`
                                : row.isSeedMonth
                                ? 'Seed Base'
                                : '1.0000×'}
                            </td>
                            <td className="py-2.5 px-4 text-right font-bold text-sky-600 dark:text-sky-400 whitespace-nowrap">
                              {row.cumulativeMultiplier.toFixed(4)}×
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--steel-line)] bg-[var(--bg)]/35 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-dim)]">
              <span>
                Click any month row to inspect its financial factor breakdown · Formula: 1 + Cap Factor + Yield Factor = Total Factor
              </span>
              <button
                type="button"
                onClick={() => setIsCompoundingDrilldownOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 8: PROOF OF INVESTMENT VIEWER (JPG / PNG / PDF)                     */}
      {/* ========================================================================= */}
      {viewingProofRecord && viewingProofRecord.proofAttachment && (() => {
        const proof = viewingProofRecord.proofAttachment;
        const isPdf =
          proof.fileType === 'pdf' || viewerProofDataUrl.startsWith('data:application/pdf');
        const zoomWidthClasses = ['w-3/4', 'w-full', 'w-[125%]', 'w-[150%]', 'w-[200%]'];
        const zoomPctLabels = ['75%', '100%', '125%', '150%', '200%'];
        const rotateClass =
          proofRotationDeg === 90
            ? 'rotate-90'
            : proofRotationDeg === 180
            ? 'rotate-180'
            : proofRotationDeg === 270
            ? '-rotate-90'
            : 'rotate-0';

        return (
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 backdrop-blur-xs p-3 sm:p-6"
            onClick={() => setViewingProofRecord(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Proof of Investment Document Viewer"
              onClick={e => e.stopPropagation()}
              className="w-full max-w-4xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
            >
              <div className="px-5 py-3.5 border-b border-[var(--steel-line)] bg-[var(--panel-raised)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-500 shrink-0">
                    {isPdf ? <FileText size={18} /> : <ImageIcon size={18} />}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-serif font-bold text-base text-[var(--text)] truncate">
                        Proof of Investment — {viewingProofRecord.investorName}
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-400 text-[10px] font-mono font-bold">
                        {fmt(viewingProofRecord.amount)}
                      </span>
                      {viewingProofRecord.type === 'investment' && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-300 text-[10px] font-mono font-bold">
                          {viewingProofRecord.paymentMode === 'installment'
                            ? viewingProofRecord.installmentLabel || 'Installment'
                            : 'Full Lump Sum'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-[var(--text-dim)] truncate mt-0.5">
                      {viewingProofRecord.date} · {viewingProofRecord.method}
                      {viewingProofRecord.referenceNo ? ` · Ref #${viewingProofRecord.referenceNo}` : ''}
                      {' · '}
                      {proof.fileName}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!isPdf && viewerProofDataUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() => setProofZoomIdx(prev => Math.max(0, prev - 1))}
                        disabled={proofZoomIdx <= 0}
                        className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-40 cursor-pointer"
                        title="Zoom out"
                      >
                        <ZoomOut size={14} />
                      </button>
                      <span className="text-[11px] font-mono text-[var(--text-dim)] px-1 tabular-nums">
                        {zoomPctLabels[proofZoomIdx]}
                      </span>
                      <button
                        type="button"
                        onClick={() => setProofZoomIdx(prev => Math.min(4, prev + 1))}
                        disabled={proofZoomIdx >= 4}
                        className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] disabled:opacity-40 cursor-pointer"
                        title="Zoom in"
                      >
                        <ZoomIn size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setProofRotationDeg(prev => (((prev + 90) % 360) as 0 | 90 | 180 | 270))
                        }
                        className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                        title="Rotate 90 degrees"
                      >
                        <RotateCcw size={14} />
                      </button>
                    </>
                  )}

                  {viewerProofDataUrl && (
                    <a
                      href={viewerProofDataUrl}
                      download={proof.fileName || `Investment_Proof_${viewingProofRecord.date}.${isPdf ? 'pdf' : 'jpg'}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] hover:text-[var(--yellow)] text-xs font-bold text-[var(--text)] transition"
                    >
                      <Download size={13} />
                      <span>Download</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => setViewingProofRecord(null)}
                    className="p-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                    aria-label="Close proof viewer"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto bg-[var(--bg)]/80 p-4 flex items-center justify-center min-h-[340px]">
                {isLoadingProofDoc ? (
                  <div className="flex flex-col items-center gap-2 text-xs font-mono text-[var(--text-dim)]">
                    <Loader2 size={24} className="animate-spin text-[var(--yellow)]" />
                    <span>Loading archived proof document...</span>
                  </div>
                ) : !viewerProofDataUrl ? (
                  <div className="text-xs font-mono text-rose-400">
                    Unable to locate document file data.
                  </div>
                ) : isPdf ? (
                  <iframe
                    src={viewerPdfBlobUrl || viewerProofDataUrl}
                    title={proof.fileName || 'Proof of Investment PDF'}
                    className="w-full h-[70vh] rounded-lg border border-[var(--steel-line)] bg-white"
                  />
                ) : (
                  <div className="w-full flex items-center justify-center overflow-auto">
                    <img
                      src={viewerProofDataUrl}
                      alt={proof.fileName || 'Proof of Investment'}
                      className={`${zoomWidthClasses[proofZoomIdx]} max-w-none h-auto max-h-[70vh] object-contain rounded-lg border border-[var(--steel-line)] shadow-lg transition-transform duration-200 ${rotateClass}`}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
