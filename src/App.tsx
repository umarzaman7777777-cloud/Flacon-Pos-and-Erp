import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  RefreshCw,
  Check,
  RotateCcw,
  Trash2,
  ShoppingCart,
  Printer,
  UploadCloud,
  CheckCircle2,
  X,
  MessageCircle,
  MessageSquare
} from 'lucide-react';
import {
  AppState,
  AppView,
  AppLanguage,
  Product,
  Transaction,
  Factory,
  Painter,
  RawSupplier,
  RawEntry,
  Worker,
  LabourEntry,
  ScrapBuyer,
  ScrapEntry,
  ProductReturn,
  Expense,
  VisualSettings,
  CartLine,
  CustomLedger,
  GatePassData,
  RecycleBinItem,
  RawStockItem,
  ProductionProjectCostEstimate,
  InvestorProfile,
  InvestmentRecord,
  DividendSchedule,
  DividendExecutionLog
} from './types';
import { INITIAL_STATE, INITIAL_PRODUCTS } from './utils/initialData';
import { todayISO, generateId, fmt } from './utils/helpers';
import { generateBatchTrackingMetadata } from './utils/batchTrackingGenerator';
import { computeSystemFinancials } from './utils/mathEngine';
import {
  computeDividendScheduleDistribution,
  computeInvestmentPortfolioSummary,
  getMonthlyScheduleStatus
} from './utils/investmentMath';
import { shareOrderOnWhatsApp } from './utils/whatsappShare';
import { shareOrderViaSms } from './utils/smsShare';
import {
  hapticAddToCart,
  hapticTransactionComplete,
  hapticPullThreshold,
  hapticPullComplete,
  hapticQuantityChange,
  hapticTap,
  hapticWarning,
  hapticError,
  configureHaptics
} from './utils/haptics';

import { ExportDownloadToast } from './components/ExportDownloadToast';
import { PrintPreviewModal } from './components/PrintPreviewModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LockScreen } from './components/LockScreen';
import { AppOpeningSplash } from './components/AppOpeningSplash';
import { TopBar } from './components/TopBar';
import { BlueprintRulerOverlay } from './components/BlueprintRulerOverlay';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { ProductsView } from './components/ProductsView';
import { CartPanel, PosCheckoutOptions } from './components/CartPanel';
import { TransactionsView } from './components/TransactionsView';
import { FactoriesView } from './components/FactoriesView';
import { PaintLedgerView } from './components/PaintLedgerView';
import { RawMaterialView } from './components/RawMaterialView';
import { LabourLedgerView } from './components/LabourLedgerView';
import { ScrapLedgerView } from './components/ScrapLedgerView';
import { WithdrawalView } from './components/WithdrawalView';
import { StockView } from './components/StockView';
import { InventoryForecastView } from './components/InventoryForecastView';
import { ProductReturnsView } from './components/ProductReturnsView';
import { ExpensesView } from './components/ExpensesView';
import { SettingsView } from './components/SettingsView';
import { GalleryView } from './components/GalleryView';
import { BackupView } from './components/BackupView';
import { NotificationsView } from './components/NotificationsView';
import { ChequesView } from './components/ChequesView';
import { BatchTrackingDashboardView } from './components/BatchTrackingDashboardView';
import { InvestmentsView } from './components/InvestmentsView';
import { SmsHubView } from './components/SmsHubView';
import { extractAllCheques } from './utils/chequeManager';
import { VoiceModal } from './components/VoiceModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { CustomLedgerDetailModal } from './components/CustomLedgerDetailModal';
import { TerminalSyncModal } from './components/TerminalSyncModal';
import { MultiTerminalSyncInfoModal } from './components/MultiTerminalSyncInfoModal';
import { WorkspaceSyncModal } from './components/WorkspaceSyncModal';
import { UnifiedGateReceiptsModal } from './components/UnifiedGateReceiptsModal';
import { ExportCustomizerModal } from './components/ExportCustomizerModal';
import { MonthlyTaxGstExportModal } from './components/MonthlyTaxGstExportModal';
import { ExportTablePayload } from './types';
import { subscribeToExportModal } from './utils/exportSettingsHelper';
import { warmFalconLogoPdfDataUrl } from './utils/logoData';
import { MobilePermissionsBanner } from './components/MobilePermissionsBanner';
import { getNextGateSequence, formatGateSequence } from './utils/gateSequenceManager';
import { useFirestoreSync } from './firebase/useFirestoreSync';
import { useWorkspaceSync } from './hooks/useWorkspaceSync';
import { checkRedirectAuthResult, initNativeOAuthDeepLinkListener } from './utils/googleAuthHelper';
import { initPersistentStorage } from './utils/persistentStorage';
import { testConnection } from './firebase/config';
import {
  buildRecycleBinItem,
  restoreItemFromBin,
  restoreMultipleFromBin,
  purgeItemFromBin,
  purgeMultipleFromBin,
  emptyRecycleBin,
  sortRecycleBinParentFirst,
  archiveExpiredTransactionsToRecycleBin
} from './utils/recycleBin';
import { getBatchExpirationCleanupEnabled, setLastBatchCleanupTime } from './utils/googleDriveBackup';
import { RecycleBinModal } from './components/RecycleBinModal';
import { GmailCloudVaultModal } from './components/GmailCloudVaultModal';
import {
  registerPosServiceWorker,
  requestStoragePersistence,
  subscribeToNotificationNavigation
} from './utils/mobilePermissions';
import {
  evaluateAndDispatchWorkshopNotifications,
  notifyGatePassEvent,
  notifyInquiryEvent,
  notifyOrderEvent
} from './utils/workshopNotifications';
import { initBackgroundSyncEngine } from './utils/backgroundSyncEngine';
import { saveDocumentToVault, getDocumentFromVault } from './utils/documentVault';
import { GatePassUploadModal } from './components/GatePassUploadModal';
import { printThermalReceiptDocument } from './utils/transactionPdf';
import { getPrinterSettings } from './utils/printerManager';
import { getSavedSignatureAssets, saveSignatureAssets, subscribeToSignatureAssets } from './utils/signatureStore';

const STORAGE_KEY = 'falcon_rod_erp_state_v1';

export const App: React.FC = () => {
  // Load initial state with local storage fallback
  const [state, setState] = useState<AppState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          // Preserve user-configured company branding settings while ensuring valid fallbacks
          if (!parsed.companyName || typeof parsed.companyName !== 'string') {
            parsed.companyName = 'Falcon Rod Maker';
          }
          if (!parsed.companyTagline || typeof parsed.companyTagline !== 'string') {
            parsed.companyTagline = 'Precision Ceiling Fan Down Rod Specialist — Gujrat, Pakistan';
          }

          // Migrate any legacy Fan Guard entries and datasets to Fan Rods once if not already migrated
          const hasLegacyGuardData =
            !parsed._hasMigratedToRods &&
            (parsed.products?.some((p: any) => p.name?.includes('Tikka') || p.name?.includes('Universal-Heavy')) ||
            parsed.guardSizes?.some((s: string) => s.startsWith('P/')) ||
            parsed.rawStock?.some((rs: any) => rs.name?.includes('Steel Taar') || rs.name?.includes('Chutki')));

          if (hasLegacyGuardData) {
            parsed._hasMigratedToRods = true;
            parsed.products = INITIAL_PRODUCTS;
            parsed.items = INITIAL_STATE.items;
            parsed.customerLedgers = INITIAL_STATE.customerLedgers;
            parsed.transactions = INITIAL_STATE.transactions;
            parsed.painters = INITIAL_STATE.painters;
            parsed.rawSuppliers = INITIAL_STATE.rawSuppliers;
            parsed.labourWorkers = INITIAL_STATE.labourWorkers;
            parsed.workers = INITIAL_STATE.workers;
            parsed.scrapBuyers = INITIAL_STATE.scrapBuyers;
            parsed.customLedgersList = INITIAL_STATE.customLedgersList;
            parsed.returns = INITIAL_STATE.returns;
            parsed.productReturns = INITIAL_STATE.productReturns;
            parsed.inquiries = INITIAL_STATE.inquiries;
            parsed.rawStock = INITIAL_STATE.rawStock;
            parsed.rodSizes = INITIAL_STATE.rodSizes;
            parsed.rodWeights = INITIAL_STATE.rodWeights;
            parsed.guardSizes = INITIAL_STATE.guardSizes;
            parsed.guardWeights = INITIAL_STATE.guardWeights;
            parsed.productNames = INITIAL_STATE.productNames;
            parsed.productSizes = INITIAL_STATE.productSizes;
            parsed.productWeights = INITIAL_STATE.productWeights;
            parsed.rawItemNames = INITIAL_STATE.rawItemNames;
            parsed.rawLedgerDescriptions = INITIAL_STATE.rawLedgerDescriptions;
            parsed.workTypes = INITIAL_STATE.workTypes;
            parsed.productColours = INITIAL_STATE.productColours;
          } else {
            // Ensure rodSizes and rodWeights are initialized and mapped
            if (!parsed.rodSizes || parsed.guardSizes?.some((s: string) => s.startsWith('P/'))) {
              parsed.rodSizes = INITIAL_STATE.rodSizes;
              parsed.guardSizes = INITIAL_STATE.guardSizes;
            }
            if (!parsed.rodWeights) {
              parsed.rodWeights = INITIAL_STATE.rodWeights;
              parsed.guardWeights = INITIAL_STATE.guardWeights;
            }

            // Deep sanitize any remaining text in existing objects
            const sanitizeText = (txt: string) => {
              if (!txt || typeof txt !== 'string') return txt;
              return txt
                .replace(/Exhaust Fan Guard/gi, 'Exhaust Fan Mounting Rod')
                .replace(/Universal Fan Guard/gi, 'Universal Fan Down Rod')
                .replace(/Painted Fan Guards/gi, 'Painted Fan Rods')
                .replace(/Fan Guards/gi, 'Fan Rods')
                .replace(/Fan Guard/gi, 'Fan Rod')
                .replace(/fan guards/gi, 'fan rods')
                .replace(/fan guard/gi, 'fan rod')
                .replace(/American-Kingri-Tikka-Tala/gi, 'Ceiling-Fan-Rod-24-Heavy')
                .replace(/American-Plain-Tikka-Tala/gi, 'Ceiling-Fan-Rod-18-Deluxe')
                .replace(/Tikka-Tala/gi, 'Tubular-Rod')
                .replace(/Tikka/gi, 'Rod')
                .replace(/Patri/gi, 'M.S. Pipe')
                .replace(/Steel Taar/gi, 'M.S. Steel Pipe');
            };

            if (parsed.transactions && Array.isArray(parsed.transactions)) {
              let repairedCount = 0;
              parsed.transactions = parsed.transactions.map((tx: any, idx: number) => {
                let modified = false;
                if (tx.itemsSummary) {
                  const sanitized = sanitizeText(tx.itemsSummary);
                  if (sanitized !== tx.itemsSummary) {
                    tx.itemsSummary = sanitized;
                    modified = true;
                  }
                }

                // Ensure valid string ID
                if (!tx.id || typeof tx.id !== 'string') {
                  tx.id = String(idx + 1).padStart(4, '0');
                  modified = true;
                }

                // Ensure total is numeric
                if (typeof tx.total !== 'number' || isNaN(tx.total)) {
                  tx.total = parseFloat(tx.total) || 0;
                  modified = true;
                }

                // Ensure itemCount is valid
                if (typeof tx.itemCount !== 'number' || isNaN(tx.itemCount) || tx.itemCount <= 0) {
                  const sumParts = tx.itemsSummary ? tx.itemsSummary.split(/\s*\+\s*|\n|;/) : [];
                  let count = 0;
                  sumParts.forEach((p: string) => {
                    const m = p.match(/^(\d+)\s*x/i);
                    count += m ? parseInt(m[1], 10) : 1;
                  });
                  tx.itemCount = count > 0 ? count : 1;
                  modified = true;
                }

                // Backfill itemCounts if missing
                if (!tx.itemCounts && tx.itemsSummary) {
                  const parts = tx.itemsSummary.split(/\s*\+\s*|\n|;/).filter(Boolean);
                  const counts: number[] = [];
                  parts.forEach((p: string) => {
                    const m = p.match(/^(\d+)\s*x/i);
                    counts.push(m ? parseInt(m[1], 10) : 1);
                  });
                  if (counts.length > 0) {
                    tx.itemCounts = counts.join(', ');
                    modified = true;
                  }
                }

                // Backfill itemRates if missing
                if (!tx.itemRates && tx.itemsSummary) {
                  const parts = tx.itemsSummary.split(/\s*\+\s*|\n|;/).filter(Boolean);
                  const total = tx.total || 0;
                  const totalQty = tx.itemCount || parts.length || 1;
                  const avgRate = Math.round(total / totalQty);
                  tx.itemRates = parts.map(() => avgRate).join(', ');
                  modified = true;
                }

                // Ensure customer/factory has a fallback
                if (!tx.factory || typeof tx.factory !== 'string' || !tx.factory.trim()) {
                  tx.factory = 'Walk-in Customer';
                  modified = true;
                }

                // Ensure date and time
                if (!tx.date) {
                  tx.date = todayISO();
                  modified = true;
                }
                if (!tx.time) {
                  tx.time = '12:00';
                  modified = true;
                }

                // Ensure boolean flags
                if (typeof tx.confirmed !== 'boolean') {
                  tx.confirmed = !!tx.receiptUrl;
                  modified = true;
                }
                if (typeof tx.paid !== 'boolean') {
                  tx.paid = false;
                  modified = true;
                }

                // Backfill batchId and itemBatches for consistent tracking segmentation
                if (!tx.batchId) {
                  const parts = tx.itemsSummary ? tx.itemsSummary.split(/\s*\+\s*|\n|;/).filter(Boolean) : [];
                  const meta = generateBatchTrackingMetadata(tx.id || '0001', parts.map(() => ({})), tx.date);
                  tx.batchId = meta.batchId;
                  tx.trackingNumber = meta.trackingNumber;
                  if (!tx.itemBatches) tx.itemBatches = meta.itemBatches;
                  if (!tx.itemTrackingNumbers) tx.itemTrackingNumbers = meta.itemTrackingNumbers;
                  modified = true;
                }

                if (modified) repairedCount++;
                return tx;
              });

              console.info(`[Falcon ERP] Storage state validated: ${parsed.transactions.length} transactions loaded (${repairedCount} normalized/repaired).`);
            }
            if (parsed.customerLedgers && Array.isArray(parsed.customerLedgers)) {
              parsed.customerLedgers.forEach((cl: any) => {
                if (cl.entries && Array.isArray(cl.entries)) {
                  cl.entries.forEach((e: any) => {
                    if (e.desc) e.desc = sanitizeText(e.desc);
                  });
                }
              });
            }
            if (parsed.painters && Array.isArray(parsed.painters)) {
              parsed.painters.forEach((p: any) => {
                if (p.entries && Array.isArray(p.entries)) {
                  p.entries.forEach((e: any) => {
                    if (e.desc) e.desc = sanitizeText(e.desc);
                    if (e.itemType) e.itemType = sanitizeText(e.itemType);
                  });
                }
              });
            }
          }

          if (parsed.products && Array.isArray(parsed.products)) {
            parsed.products = parsed.products.map((p: any) => {
              if (
                p.cat === 'Ceiling Fan Down Rod' ||
                p.cat === 'Industrial Down Rod' ||
                (p.cat && typeof p.cat === 'string' && (p.cat.toLowerCase().includes('ceiling') || p.cat.toLowerCase().includes('down rod')))
              ) {
                return { ...p, cat: 'Rod (Ceiling)' };
              }
              if (
                p.cat === 'Pedestal Extension Rod' ||
                p.cat === 'Bracket Fan Mounting Rod' ||
                (p.cat && typeof p.cat === 'string' && p.cat.toLowerCase().includes('pedestal'))
              ) {
                return { ...p, cat: 'Rod (Pedestal)' };
              }
              return p;
            });
          }
          if (parsed.productColours && Array.isArray(parsed.productColours)) {
            if (!parsed.productColours.some((c: string) => c.toLowerCase().includes('without') || c.toLowerCase().includes('none'))) {
              parsed.productColours = ['None (Without Colour / Raw)', ...parsed.productColours];
            }
          } else {
            parsed.productColours = INITIAL_STATE.productColours;
          }
          if (!parsed.rawStock || !Array.isArray(parsed.rawStock) || parsed.rawStock.length === 0) {
            parsed.rawStock = INITIAL_STATE.rawStock;
          }
          if (!parsed.productionProjects || !Array.isArray(parsed.productionProjects) || parsed.productionProjects.length === 0) {
            parsed.productionProjects = INITIAL_STATE.productionProjects;
          }
          if (!Array.isArray(parsed.investors)) {
            parsed.investors = INITIAL_STATE.investors || [];
          }
          if (!Array.isArray(parsed.investments)) {
            parsed.investments = INITIAL_STATE.investments || [];
          }
          if (!Array.isArray(parsed.dividendSchedules)) {
            parsed.dividendSchedules = INITIAL_STATE.dividendSchedules || [];
          }
          // Ensure visual settings retain all user-customized preferences (themes, grids, density, etc.)
          parsed.visualSettings = {
            ...INITIAL_STATE.visualSettings,
            ...(parsed.visualSettings || {})
          };
          return parsed;
        }
      }
    } catch (e) {
      console.error('Error loading state from localStorage:', e);
    }
    return INITIAL_STATE;
  });

  // Active view and navigation (honors ?view=... deep-links from lockscreen notifications)
  const [activeView, setActiveView] = useState<AppView>(() => {
    try {
      const paramView = new URLSearchParams(window.location.search).get('view');
      const allowedViews: AppView[] = [
        'overview',
        'products',
        'sales',
        'transactions',
        'factories',
        'paint_ledger',
        'raw_material',
        'labour_ledger',
        'scrapledger',
        'withdrawal',
        'stock',
        'inventory_forecast',
        'returns',
        'expenses',
        'settings',
        'printer',
        'gallery',
        'backup',
        'notifications',
        'cheques',
        'batch_tracking',
        'investments',
        'sms_hub'
      ];
      if (paramView && allowedViews.includes(paramView as AppView)) {
        return paramView as AppView;
      }
    } catch {}
    return 'overview';
  });
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [isLocked, setIsLocked] = useState(true);
  const [showOpeningSplash, setShowOpeningSplash] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // Modals
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isSyncInfoModalOpen, setIsSyncInfoModalOpen] = useState(false);
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false);
  const [isUnifiedGateReceiptsOpen, setIsUnifiedGateReceiptsOpen] = useState(false);
  const [selectedCustomLedger, setSelectedCustomLedger] = useState<CustomLedger | null>(null);
  const [selectedLedgerFactory, setSelectedLedgerFactory] = useState<string | null>(null);
  const [selectedBatchTrackingId, setSelectedBatchTrackingId] = useState<string | null>(null);
  const [printerTabTrigger, setPrinterTabTrigger] = useState(0);
  const [backupInitialTab, setBackupInitialTab] = useState<'cloud_status' | 'google_drive' | 'google_sheets' | 'sql_export' | 'json_backup' | 'signatures'>('cloud_status');
  const [settingsInitialTab, setSettingsInitialTab] = useState<'all' | 'quick_actions' | 'logo' | 'visual_studio' | 'branding' | 'security' | 'printer' | 'sync' | 'debug_logs'>('all');

  // Document Export Studio Modal (PDF & JPG with Full Customization)
  const [globalExportPayload, setGlobalExportPayload] = useState<ExportTablePayload | null>(null);
  const [isGlobalExportOpen, setIsGlobalExportOpen] = useState(false);
  const [isTaxGstModalOpen, setIsTaxGstModalOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeToExportModal(payload => {
      if (payload) {
        setGlobalExportPayload(payload);
        setIsGlobalExportOpen(true);
      }
    });
    return () => unsubscribe();
  }, []);

  // Direct Mobile and Native Google Auth initialization with Persistent Storage
  useEffect(() => {
    initPersistentStorage().catch(err => console.warn('Persistent storage init notice:', err));
    initNativeOAuthDeepLinkListener();
    checkRedirectAuthResult()
      .then(res => {
        if (res && res.accessToken) {
          console.info('[Falcon App] Mobile Google redirect authentication verified. Unlocking app...');
          setIsLocked(false);
        }
      })
      .catch(err => console.warn('Auth redirect check:', err));
  }, []);

  // Preload Falcon logo PNG for synchronous jsPDF generation & sync signature/stamp vault assets
  useEffect(() => {
    warmFalconLogoPdfDataUrl().catch(() => {});
    const vaultAssets = getSavedSignatureAssets();
    const resolvedSig = state.signatureUrl || vaultAssets.signatureUrl;
    const resolvedStamp = state.stampUrl || state.sigStampImg || vaultAssets.stampUrl;

    if (resolvedSig !== state.signatureUrl || resolvedStamp !== state.stampUrl) {
      setState(prev => ({
        ...prev,
        signatureUrl: prev.signatureUrl || vaultAssets.signatureUrl,
        stampUrl: prev.stampUrl || prev.sigStampImg || vaultAssets.stampUrl
      }));
    }
    if (resolvedSig || resolvedStamp) {
      saveSignatureAssets(resolvedSig, resolvedStamp);
    }

    const unsub = subscribeToSignatureAssets(assets => {
      setState(prev => {
        if (prev.signatureUrl === assets.signatureUrl && prev.stampUrl === assets.stampUrl) {
          return prev;
        }
        return {
          ...prev,
          signatureUrl: assets.signatureUrl,
          stampUrl: assets.stampUrl
        };
      });
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state.signatureUrl || state.stampUrl) {
      saveSignatureAssets(state.signatureUrl, state.stampUrl);
    }
  }, [state.signatureUrl, state.stampUrl]);

  // Track last active timestamp across interactions and background states
  const lastActiveTimestampRef = useRef<number>(Date.now());
  const backgroundHiddenAtRef = useRef<number | null>(null);

  // Automatic Inactivity & Background Inactivity Screen Lock
  useEffect(() => {
    // If screen is already locked, no need to run timer
    if (isLocked) return;

    // Timeout in seconds: 30, 60, 300, or 0 (disabled)
    const timeoutSec = state.autolockSeconds !== undefined 
      ? state.autolockSeconds 
      : (state.autolockMinutes !== undefined ? state.autolockMinutes * 60 : 300);

    const lockOnMinimize = state.lockOnMinimize ?? false;

    // Record current active timestamp
    lastActiveTimestampRef.current = Date.now();
    try {
      sessionStorage.setItem('falcon_last_active_time', String(Date.now()));
    } catch {}

    let timeoutId: any = null;

    const resetTimer = () => {
      lastActiveTimestampRef.current = Date.now();
      try {
        sessionStorage.setItem('falcon_last_active_time', String(Date.now()));
      } catch {}

      if (timeoutId) clearTimeout(timeoutId);

      // If auto-lock is disabled (0), do not arm the timer
      if (timeoutSec <= 0) return;

      timeoutId = setTimeout(() => {
        setIsLocked(true);
      }, timeoutSec * 1000);
    };

    // User activity events that reset the lock countdown
    const activityEvents = [
      "mousedown",
      "mousemove",
      "touchstart",
      "keydown",
      "scroll",
      "click"
    ];

    activityEvents.forEach(evt => {
      window.addEventListener(evt, resetTimer, { passive: true });
    });

    // Handle background / minimized state ("app on backend")
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // App went to background (minimized, user switched apps, or turned off phone screen)
        const now = Date.now();
        backgroundHiddenAtRef.current = now;
        try {
          sessionStorage.setItem('falcon_app_hidden_at', String(now));
        } catch {}

        if (lockOnMinimize) {
          setIsLocked(true);
        }
      } else if (document.visibilityState === 'visible') {
        // App returned from background to foreground
        const now = Date.now();
        const lastActive = lastActiveTimestampRef.current || now;
        const elapsedSec = (now - lastActive) / 1000;

        if (lockOnMinimize) {
          setIsLocked(true);
          return;
        }

        if (timeoutSec > 0 && elapsedSec >= timeoutSec) {
          // Time spent in background exceeded the auto-lock threshold
          console.info(`[Falcon Security] Inactivity threshold reached while in background (${Math.round(elapsedSec)}s >= ${timeoutSec}s). Locking terminal.`);
          setIsLocked(true);
        } else if (timeoutSec > 0) {
          // App returned before timer expired; adjust remaining time
          const remainingSec = Math.max(0, timeoutSec - elapsedSec);
          if (timeoutId) clearTimeout(timeoutId);
          timeoutId = setTimeout(() => {
            setIsLocked(true);
          }, remainingSec * 1000);
        }
      }
    };

    const handleWindowFocus = () => {
      if (isLocked) return;
      const now = Date.now();
      const lastActive = lastActiveTimestampRef.current || now;
      const elapsedSec = (now - lastActive) / 1000;

      if (lockOnMinimize) {
        setIsLocked(true);
        return;
      }

      if (timeoutSec > 0 && elapsedSec >= timeoutSec) {
        console.info(`[Falcon Security] Terminal focus lock triggered after ${Math.round(elapsedSec)}s.`);
        setIsLocked(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    // Start initial timer
    resetTimer();

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      activityEvents.forEach(evt => {
        window.removeEventListener(evt, resetTimer);
      });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [isLocked, state.autolockSeconds, state.autolockMinutes, state.lockOnMinimize]);

  // Pull-to-Refresh Mechanism for Main App Viewport
  const mainScrollRef = useRef<HTMLElement>(null);
  const [pageScrollState, setPageScrollState] = useState<{ canScrollDown: boolean; canScrollUp: boolean }>({
    canScrollDown: false,
    canScrollUp: false
  });
  const [pullDistance, setPullDistance] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [pullSuccess, setPullSuccess] = useState(false);
  const touchStartY = useRef(0);
  const isTouchPulling = useRef(false);
  const mouseStartY = useRef(0);
  const isMouseDownPulling = useRef(false);
  const hasTriggeredThresholdHaptic = useRef(false);

  useEffect(() => {
    const el = mainScrollRef.current;
    if (!el) return;

    const updateScrollState = () => {
      const { scrollTop, scrollHeight, clientHeight } = el;
      const canScrollDown = scrollHeight - clientHeight - scrollTop > 90;
      const canScrollUp = scrollTop > 180;
      setPageScrollState(prev =>
        prev.canScrollDown === canScrollDown && prev.canScrollUp === canScrollUp
          ? prev
          : { canScrollDown, canScrollUp }
      );
    };

    updateScrollState();
    el.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);

    const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    if (resizeObs) {
      resizeObs.observe(el);
      if (el.firstElementChild) resizeObs.observe(el.firstElementChild);
    }

    const mutObs = typeof MutationObserver !== 'undefined' ? new MutationObserver(updateScrollState) : null;
    if (mutObs) {
      mutObs.observe(el, { childList: true, subtree: true });
    }

    const timer = window.setTimeout(updateScrollState, 160);

    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
      resizeObs?.disconnect();
      mutObs?.disconnect();
    };
  }, [activeView, isLocked]);

  const handleScrollViewportDown = () => {
    const el = mainScrollRef.current;
    if (!el) return;
    const step = Math.max(280, Math.round(el.clientHeight * 0.78));
    el.scrollBy({ top: step, behavior: 'smooth' });
  };

  const handleScrollViewportTop = () => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const executePullRefresh = () => {
    setIsPullRefreshing(true);
    setPullDistance(52); // Keep indicator comfortably visible during refresh
    hapticPullThreshold();
    setActiveView('overview');
    setTimeout(() => {
      setPullSuccess(true);
      hapticPullComplete();
      setTimeout(() => {
        setIsPullRefreshing(false);
        setPullSuccess(false);
        setPullDistance(0);
        hasTriggeredThresholdHaptic.current = false;
      }, 650);
    }, 650);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (mainScrollRef.current && mainScrollRef.current.scrollTop <= 0) {
      touchStartY.current = e.touches[0].clientY;
      isTouchPulling.current = true;
      hasTriggeredThresholdHaptic.current = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isTouchPulling.current || isPullRefreshing) return;
    if (mainScrollRef.current && mainScrollRef.current.scrollTop <= 0) {
      const currentY = e.touches[0].clientY;
      const deltaY = currentY - touchStartY.current;
      if (deltaY > 0) {
        const distance = Math.min(80, Math.pow(deltaY, 0.82) * 1.5);
        setPullDistance(distance);
        if (distance >= 50 && !hasTriggeredThresholdHaptic.current) {
          hasTriggeredThresholdHaptic.current = true;
          hapticPullThreshold();
        } else if (distance < 50 && hasTriggeredThresholdHaptic.current) {
          hasTriggeredThresholdHaptic.current = false;
        }
      } else {
        setPullDistance(0);
        hasTriggeredThresholdHaptic.current = false;
      }
    }
  };

  const handleTouchEnd = () => {
    if (!isTouchPulling.current) return;
    isTouchPulling.current = false;
    if (pullDistance >= 50 && !isPullRefreshing) {
      executePullRefresh();
    } else {
      setPullDistance(0);
      hasTriggeredThresholdHaptic.current = false;
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (mainScrollRef.current && mainScrollRef.current.scrollTop <= 0 && e.clientY < 260) {
      mouseStartY.current = e.clientY;
      isMouseDownPulling.current = true;
      hasTriggeredThresholdHaptic.current = false;
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isMouseDownPulling.current || isPullRefreshing) return;
    if (mainScrollRef.current && mainScrollRef.current.scrollTop <= 0) {
      const deltaY = e.clientY - mouseStartY.current;
      if (deltaY > 0) {
        const distance = Math.min(80, Math.pow(deltaY, 0.82) * 1.5);
        setPullDistance(distance);
        if (distance >= 50 && !hasTriggeredThresholdHaptic.current) {
          hasTriggeredThresholdHaptic.current = true;
          hapticPullThreshold();
        } else if (distance < 50 && hasTriggeredThresholdHaptic.current) {
          hasTriggeredThresholdHaptic.current = false;
        }
      }
    }
  };

  const handleMouseUp = () => {
    if (!isMouseDownPulling.current) return;
    isMouseDownPulling.current = false;
    if (pullDistance >= 50 && !isPullRefreshing) {
      executePullRefresh();
    } else {
      setPullDistance(0);
      hasTriggeredThresholdHaptic.current = false;
    }
  };

  // Firestore Multi-Terminal Cloud Synchronization
  const {
    syncState,
    lastSyncTime,
    terminalId,
    terminalName,
    setTerminalName,
    activeTerminals,
    syncErrorMsg,
    forceSyncNow,
    pushStateImmediately,
    restoreFromGmailVault,
    isOnline,
    pendingQueueCount
  } = useFirestoreSync(state, setState);

  const [isRecycleBinOpen, setIsRecycleBinOpen] = useState(false);
  const [isGmailVaultOpen, setIsGmailVaultOpen] = useState(false);
  const [undoToast, setUndoToast] = useState<{
    id: string;
    message: string;
    binItem: RecycleBinItem;
  } | null>(null);

  const triggerUndoToast = (binItem: RecycleBinItem, message?: string) => {
    setUndoToast({
      id: binItem.id,
      message: message || `${binItem.title} moved to Recycle Bin`,
      binItem
    });
  };

  useEffect(() => {
    if (!undoToast) return;
    const timer = setTimeout(() => setUndoToast(null), 7000);
    return () => clearTimeout(timer);
  }, [undoToast]);

  // Cart Clear Undo Protection
  const [cartUndoToast, setCartUndoToast] = useState<{
    items: CartLine[];
    count: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    if (!cartUndoToast) return;
    const timer = setTimeout(() => setCartUndoToast(null), 8000);
    return () => clearTimeout(timer);
  }, [cartUndoToast]);

  // Order Completion Immediate Action Toast
  const [orderSuccessToast, setOrderSuccessToast] = useState<{
    txn: Transaction;
  } | null>(null);

  useEffect(() => {
    if (!orderSuccessToast) return;
    const timer = setTimeout(() => setOrderSuccessToast(null), 12000);
    return () => clearTimeout(timer);
  }, [orderSuccessToast]);

  const [globalUploadGatePassTxn, setGlobalUploadGatePassTxn] = useState<Transaction | null>(null);

  const recentlyRestoredTxnIdsRef = useRef<Set<string>>(new Set());

  const handleRestoreBinItem = (item: RecycleBinItem) => {
    if (item.itemType === 'transaction' && item.originalId) {
      recentlyRestoredTxnIdsRef.current.add(item.originalId);
    }
    setState(prev => {
      const restored = restoreItemFromBin(item, prev);
      pushStateImmediately(restored);
      return restored;
    });
    setUndoToast(prev => (prev && prev.binItem.id === item.id ? null : prev));
  };

  const handleRestoreSelectedBinItems = (itemIds: string[]) => {
    if (!itemIds || itemIds.length === 0) return;
    const idSet = new Set(itemIds);
    setState(prev => {
      const { nextState, restoredItems } = restoreMultipleFromBin(itemIds, prev);
      for (const item of restoredItems) {
        if (item.itemType === 'transaction' && item.originalId) {
          recentlyRestoredTxnIdsRef.current.add(item.originalId);
        }
      }
      pushStateImmediately(nextState);
      return nextState;
    });
    setUndoToast(prev => (prev && idSet.has(prev.binItem.id) ? null : prev));
  };

  const handleRestoreAllBinItems = () => {
    setState(prev => {
      const sorted = sortRecycleBinParentFirst(prev.recycleBin || []);
      let current = prev;
      for (const item of sorted) {
        if (item.itemType === 'transaction' && item.originalId) {
          recentlyRestoredTxnIdsRef.current.add(item.originalId);
        }
        current = restoreItemFromBin(item, current);
      }
      current = { ...current, recycleBin: [] };
      pushStateImmediately(current);
      return current;
    });
    setUndoToast(null);
  };

  const handlePurgeBinItem = (itemId: string) => {
    setState(prev => {
      const purged = purgeItemFromBin(itemId, prev);
      pushStateImmediately(purged);
      return purged;
    });
    setUndoToast(prev => (prev && prev.binItem.id === itemId ? null : prev));
  };

  const handlePurgeSelectedBinItems = (itemIds: string[]) => {
    if (!itemIds || itemIds.length === 0) return;
    const idSet = new Set(itemIds);
    setState(prev => {
      const purged = purgeMultipleFromBin(itemIds, prev);
      pushStateImmediately(purged);
      return purged;
    });
    setUndoToast(prev => (prev && idSet.has(prev.binItem.id) ? null : prev));
  };

  const handleEmptyBin = () => {
    setState(prev => {
      const emptied = emptyRecycleBin(prev);
      pushStateImmediately(emptied);
      return emptied;
    });
    setUndoToast(null);
  };

  // Automatic Batch Expiration Cleanup: archive >1-year-old transactions into Recycle Bin when enabled
  useEffect(() => {
    if (!getBatchExpirationCleanupEnabled()) return;

    const runCleanupCheck = () => {
      if (!getBatchExpirationCleanupEnabled()) return;
      setState(prev => {
        const eligibleState: AppState = {
          ...prev,
          transactions: (prev.transactions || []).filter(t => !recentlyRestoredTxnIdsRef.current.has(t.id))
        };
        const { nextState, movedCount, movedIds } = archiveExpiredTransactionsToRecycleBin(eligibleState, 365);
        if (movedCount === 0) return prev;

        const movedSet = new Set(movedIds);
        const restoredKept = (prev.transactions || []).filter(t => recentlyRestoredTxnIdsRef.current.has(t.id) && !movedSet.has(t.id));
        const finalState: AppState = {
          ...nextState,
          transactions: [...restoredKept, ...(nextState.transactions || [])]
        };
        setLastBatchCleanupTime(new Date().toISOString());
        pushStateImmediately(finalState).catch(() => {});
        return finalState;
      });
    };

    runCleanupCheck();
    const timer = setInterval(runCleanupCheck, 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [state.transactions.length]);

  // Central Google Workspace synchronization (Google Sheets live mirror & Google Drive auto-backups)
  const workspaceSync = useWorkspaceSync(state, terminalId);

  // Auto-sync after returning from mobile redirect authentication
  useEffect(() => {
    checkRedirectAuthResult().then(res => {
      if (res?.accessToken) {
        workspaceSync.autoSyncNow();
      }
    }).catch(() => {});
  }, [workspaceSync]);

  // Keep stable reference to state for background sync engine
  const bgStateRef = useRef(state);
  bgStateRef.current = state;

  // Connection health verification, PWA background service worker & Lockscreen Notifications Engine
  useEffect(() => {
    testConnection();
    // Initialize PWA Service Worker for mobile push & background notifications
    registerPosServiceWorker().catch(e => console.debug('SW init:', e));
    // Proactively request persistent storage to protect local database
    requestStoragePersistence().catch(e => console.debug('Storage persist init:', e));
    // Initialize Continuous Background Sync Engine (keeps syncing even when app is minimized or backgrounded)
    const cleanupSync = initBackgroundSyncEngine(() => bgStateRef.current);

    // Subscribe to lockscreen/notification tap navigation (Service Worker + Native Android)
    const unsubNotifNav = subscribeToNotificationNavigation((targetView) => {
      if (targetView) {
        setActiveView(targetView);
      }
    });

    // Initial startup lockscreen & SW snapshot evaluation
    const bootTimer = setTimeout(() => {
      evaluateAndDispatchWorkshopNotifications(bgStateRef.current, { triggerReason: 'startup' }).catch(() => {});
    }, 2200);

    // Periodic workshop monitor (every 5 minutes)
    const monitorInterval = setInterval(() => {
      evaluateAndDispatchWorkshopNotifications(bgStateRef.current, { triggerReason: 'interval' }).catch(() => {});
    }, 5 * 60 * 1000);

    // Trigger off-screen / screen-lock snapshot & digest when phone switches away or locks
    const handleScreenOffOrHide = () => {
      if (document.visibilityState === 'hidden') {
        evaluateAndDispatchWorkshopNotifications(bgStateRef.current, { triggerReason: 'going_hidden' }).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleScreenOffOrHide);

    return () => {
      cleanupSync();
      unsubNotifNav();
      clearTimeout(bootTimer);
      clearInterval(monitorInterval);
      document.removeEventListener('visibilitychange', handleScreenOffOrHide);
    };
  }, []);

  // Keep Service Worker alert snapshot & Capacitor native schedules synced when key workshop records update
  useEffect(() => {
    const syncTimer = setTimeout(() => {
      evaluateAndDispatchWorkshopNotifications(state, { triggerReason: 'state_change' }).catch(() => {});
    }, 1500);
    return () => clearTimeout(syncTimer);
  }, [
    state.transactions,
    state.customerLedgers,
    state.rawSuppliers,
    state.rawStock,
    state.inquiries
  ]);

  // Auto-save to localStorage with version timestamp & Document Vault quota protection
  useEffect(() => {
    try {
      // Offload heavy gate pass fileData (> 10KB) to IndexedDB Document Vault
      // This prevents browser 5MB QuotaExceededError and preserves swift performance
      const sanitizedTransactions = state.transactions.map(t => {
        if (t.gatePass && t.gatePass.fileData && t.gatePass.fileData.length > 10000) {
          const vaultId = t.gatePass.docVaultId || `gp_${t.id}_${Date.now()}`;
          saveDocumentToVault(vaultId, t.gatePass.fileData);
          return {
            ...t,
            gatePass: {
              ...t.gatePass,
              docVaultId: vaultId,
              fileData: '' // Stripped from localStorage copy to save quota
            }
          };
        }
        return t;
      });

      const sanitizedSuppliers = state.rawSuppliers.map(s => ({
        ...s,
        entries: s.entries.map(e => {
          if (e.gatePass && e.gatePass.fileData && e.gatePass.fileData.length > 10000) {
            const vaultId = e.gatePass.docVaultId || `gp_raw_${e.id}_${Date.now()}`;
            saveDocumentToVault(vaultId, e.gatePass.fileData);
            return {
              ...e,
              gatePass: {
                ...e.gatePass,
                docVaultId: vaultId,
                fileData: ''
              }
            };
          }
          return e;
        })
      }));

      const sanitizedInvestments = (state.investments || []).map(rec => {
        if (rec.proofAttachment && rec.proofAttachment.fileData && rec.proofAttachment.fileData.length > 10000) {
          const vaultId = rec.proofAttachment.docVaultId || `inv_proof_${rec.id}_${Date.now()}`;
          saveDocumentToVault(vaultId, rec.proofAttachment.fileData);
          return {
            ...rec,
            proofAttachment: {
              ...rec.proofAttachment,
              docVaultId: vaultId,
              fileData: '' // Stripped from localStorage copy to save quota
            }
          };
        }
        return rec;
      });

      const stateToPersist = {
        ...state,
        transactions: sanitizedTransactions,
        rawSuppliers: sanitizedSuppliers,
        investments: sanitizedInvestments
      };

      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToPersist));
      localStorage.setItem('falcon_erp_state_version', String(Date.now()));
    } catch (e) {
      console.error('Error saving state to localStorage:', e);
    }
  }, [state]);

  // Synchronize HTML Theme and Direction
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state.visualSettings.theme);
    document.documentElement.setAttribute('data-logo-theme', state.visualSettings.logoTheme);
    document.documentElement.setAttribute('dir', state.language === 'ur' ? 'rtl' : 'ltr');
    document.documentElement.lang = state.language;
    if (state.companyName) {
      document.title = `${state.companyName} — POS & ERP`;
    }
  }, [state.visualSettings.theme, state.visualSettings.logoTheme, state.language, state.companyName]);

  // Keyboard shortcut: Cmd+K / Ctrl+K for Global Search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchModalOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Synchronize Haptic configuration with Visual Settings
  useEffect(() => {
    configureHaptics({
      enabled: state.visualSettings?.hapticFeedback !== false,
      audio: state.visualSettings?.hapticAudio !== false
    });
  }, [state.visualSettings?.hapticFeedback, state.visualSettings?.hapticAudio]);

  // ----------------------------------------------------
  // CART HANDLERS (POS & Invoicing)
  // ----------------------------------------------------
  const handleAddToCart = (product: Product, color?: string, size?: string, initialQty: number = 1) => {
    hapticAddToCart();
    const effectiveColor = color !== undefined ? color : (product.color || null);
    const effectiveSize = size !== undefined ? size : (product.size || null);
    setState(prev => {
      const existingIdx = prev.cart.findIndex(
        l => l.id === product.id && l.color === effectiveColor && l.size === effectiveSize
      );
      if (existingIdx >= 0) {
        const updated = [...prev.cart];
        updated[existingIdx].qty += initialQty;
        return { ...prev, cart: updated };
      } else {
        const newLine: CartLine = {
          id: product.id,
          name: product.name,
          price: product.price,
          qty: initialQty,
          color: effectiveColor,
          size: effectiveSize,
          weight: product.weight
        };
        return { ...prev, cart: [...prev.cart, newLine] };
      }
    });
  };

  const matchesCartLine = (
    item: CartLine,
    id: number,
    color?: string | null,
    size?: string | null
  ): boolean => {
    if (item.id !== id) return false;
    if (color === undefined && size === undefined) return true;
    const norm = (v?: string | null) => (v ?? '').trim();
    return norm(item.color) === norm(color) && norm(item.size) === norm(size);
  };

  const handleSetCartQty = (id: number, qty: number, color?: string | null, size?: string | null) => {
    hapticQuantityChange();
    setState(prev => {
      const hasExact = prev.cart.some(item => matchesCartLine(item, id, color, size));
      const updated = prev.cart
        .map(item =>
          (hasExact ? matchesCartLine(item, id, color, size) : item.id === id)
            ? { ...item, qty: Math.max(0, qty) }
            : item
        )
        .filter(item => item.qty > 0);
      return { ...prev, cart: updated };
    });
  };

  const handleUpdateCartQty = (id: number, delta: number, color?: string | null, size?: string | null) => {
    hapticQuantityChange();
    setState(prev => {
      const hasExact = prev.cart.some(item => matchesCartLine(item, id, color, size));
      const updated = prev.cart
        .map(item =>
          (hasExact ? matchesCartLine(item, id, color, size) : item.id === id)
            ? { ...item, qty: Math.max(0, item.qty + delta) }
            : item
        )
        .filter(item => item.qty > 0);
      return { ...prev, cart: updated };
    });
  };

  const handleUpdateCartPrice = (
    id: number,
    newPrice: number,
    color?: string | null,
    size?: string | null
  ) => {
    hapticTap();
    const safePrice = Math.max(0, Number(newPrice) || 0);
    setState(prev => {
      const hasExact = prev.cart.some(item => matchesCartLine(item, id, color, size));
      return {
        ...prev,
        cart: prev.cart.map(item =>
          (hasExact ? matchesCartLine(item, id, color, size) : item.id === id)
            ? { ...item, price: safePrice }
            : item
        )
      };
    });
  };

  const handleRemoveCartLine = (id: number, color?: string | null, size?: string | null) => {
    hapticWarning();
    setState(prev => {
      const hasExact = prev.cart.some(item => matchesCartLine(item, id, color, size));
      return {
        ...prev,
        cart: prev.cart.filter(item => !(hasExact ? matchesCartLine(item, id, color, size) : item.id === id))
      };
    });
  };

  const handleReplaceCart = (lines: CartLine[]) => {
    setState(prev => ({
      ...prev,
      cart: Array.isArray(lines) ? lines : []
    }));
  };

  const handleClearCart = () => {
    if (!state.cart || state.cart.length === 0) return;
    hapticWarning();
    const backup = [...state.cart];
    const total = backup.reduce((s, l) => s + (l.price * l.qty), 0);
    const count = backup.reduce((s, l) => s + l.qty, 0);
    setCartUndoToast({ items: backup, count, total });
    setState(prev => ({ ...prev, cart: [] }));
  };

  const handleRestoreCart = () => {
    if (!cartUndoToast) return;
    hapticAddToCart();
    setState(prev => ({ ...prev, cart: cartUndoToast.items }));
    setCartUndoToast(null);
  };

  const handleCheckoutUnpaid = (
    factoryName: string,
    orderDate: string,
    chosenBatchId?: string,
    options?: PosCheckoutOptions
  ) => {
    if (!state.cart || state.cart.length === 0) {
      console.warn('[Falcon ERP] handleCheckoutUnpaid aborted: Cart is empty.');
      return;
    }
    hapticTransactionComplete();

    // 1. Validate & sanitize parameters
    const safeCustomer = (factoryName && typeof factoryName === 'string' && factoryName.trim())
      ? factoryName.trim()
      : 'Walk-in Customer';
    const safeDate = (orderDate && typeof orderDate === 'string' && orderDate.trim())
      ? orderDate.trim()
      : todayISO();
    const safeTime = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

    // 2. Validate Cart Lines & Compute Metrics
    const validLines = state.cart.map((line, idx) => {
      const qty = typeof line.qty === 'number' && !isNaN(line.qty) && line.qty > 0 ? line.qty : 1;
      const price = typeof line.price === 'number' && !isNaN(line.price) && line.price >= 0 ? line.price : 0;
      const name = line.name?.trim() || `Down Rod Item #${idx + 1}`;
      const size = line.size?.trim() ? line.size.trim() : '-';
      const color = line.color?.trim() ? line.color.trim() : '-';
      return {
        ...line,
        qty,
        price,
        name,
        size,
        color
      };
    });

    const totalAmount = validLines.reduce((sum, line) => sum + line.price * line.qty, 0);
    const totalItems = validLines.reduce((sum, line) => sum + line.qty, 0);

    // 3. Construct 1:1 positional metadata arrays to prevent misalignment in invoices and breakdowns
    const summaryStr = validLines.map(c => `${c.qty}x ${c.name}`).join(' + ');
    const countsStr = validLines.map(c => String(c.qty)).join(', ');
    const ratesStr = validLines.map(c => String(c.price)).join(', ');
    const productIdsStr = validLines.map(c => String(c.id)).join(', ');
    const sizesStr = validLines.map(c => c.size).join(', ');
    const colorsStr = validLines.map(c => c.color).join(', ');

    // 4. Ensure next order ID is valid and collision-free
    let assignedId = state.nextTxnId;
    if (!assignedId || isNaN(parseInt(assignedId, 10))) {
      assignedId = '0001';
    }
    const existingIds = new Set(state.transactions.map(t => t.id));
    if (existingIds.has(assignedId)) {
      const maxNum = state.transactions.reduce((max, t) => {
        const n = parseInt(t.id, 10);
        return !isNaN(n) && n > max ? n : max;
      }, 0);
      assignedId = String(maxNum + 1).padStart(4, '0');
      console.warn(`[Falcon ERP] ID collision detected. Auto-adjusted nextTxnId to #${assignedId}`);
    }

    // 5. Generate Batch ID and Tracking Number generator for every transaction items list
    // Ensures multi-item orders are clearly segmented by batch in transaction metadata
    const batchMeta = generateBatchTrackingMetadata(assignedId, validLines, safeDate);
    const effectiveBatchId = chosenBatchId && chosenBatchId.trim() ? chosenBatchId.trim() : batchMeta.batchId;

    // Evaluate optional instant POS settlement (Paid Full or Partial Advance)
    const rawPaidAmt =
      options?.paymentMode === 'paid'
        ? totalAmount
        : options?.paymentMode === 'partial'
        ? Math.max(0, Math.min(totalAmount, Number(options.paidAmount) || 0))
        : 0;
    const isPaidFull = rawPaidAmt >= totalAmount && totalAmount > 0;
    const paymentMethodUsed = rawPaidAmt > 0 ? options?.paymentMethod || 'Cash' : null;

    const newTxn: Transaction = {
      id: assignedId,
      date: safeDate,
      time: safeTime,
      total: totalAmount,
      itemCount: totalItems,
      itemCounts: countsStr,
      itemRates: ratesStr,
      itemProductIds: productIdsStr,
      paid: isPaidFull,
      method: paymentMethodUsed,
      itemsSummary: summaryStr,
      factory: safeCustomer,
      colors: colorsStr,
      sizes: sizesStr,
      confirmed: Boolean(options?.confirmed || rawPaidAmt > 0),
      device: 'POS-Terminal',
      batchId: effectiveBatchId,
      trackingNumber: batchMeta.trackingNumber,
      itemBatches: batchMeta.itemBatches,
      itemTrackingNumbers: batchMeta.itemTrackingNumbers,
      rawDeducted: true,
      batchNotes: options?.notes || undefined,
      customerSignature: options?.customerSignature || undefined
    };

    console.info('[Falcon ERP] handleCheckoutUnpaid: New transaction created & validated:', {
      orderId: newTxn.id,
      customer: newTxn.factory,
      itemCount: newTxn.itemCount,
      total: newTxn.total,
      paid: newTxn.paid,
      paidAmt: rawPaidAmt,
      batchId: newTxn.batchId,
      lineItemsCount: validLines.length
    });

    // 6. Calculate next order id, e.g. "0005" -> "0006"
    const nextNum = parseInt(assignedId, 10) + 1;
    const nextIdStr = String(nextNum).padStart(4, '0');

    // 7. Append Debit entry (and optional instant payment Credit entry) in this factory's customer ledger
    const noteSuffix = options?.notes ? ` · ${options.notes}` : '';
    const ledgerDesc = `Order #${assignedId} (${summaryStr})${newTxn.batchId ? ` · [${newTxn.batchId}]` : ''}${noteSuffix}`;
    let updatedCustomerLedgers = prevCustomerLedgersAddDebit(
      state.customerLedgers,
      safeCustomer,
      ledgerDesc,
      totalAmount,
      safeDate
    );

    let updatedCustomerPayments = state.customerPayments;
    if (rawPaidAmt > 0) {
      const paymentRecord = {
        id: generateId('pay'),
        txnId: assignedId,
        amount: rawPaidAmt,
        date: safeDate,
        time: safeTime,
        method: paymentMethodUsed || 'Cash',
        detail: options?.paymentDetail || `POS Settlement (${paymentMethodUsed || 'Cash'})`
      };
      updatedCustomerPayments = [...state.customerPayments, paymentRecord];

      updatedCustomerLedgers = updatedCustomerLedgers.map(cl => {
        if (cl.name === safeCustomer) {
          return {
            ...cl,
            entries: [
              ...cl.entries,
              {
                id: generateId('cledger'),
                date: safeDate,
                time: safeTime,
                desc: `Payment for Order #${assignedId} (${options?.paymentDetail || paymentMethodUsed || 'Cash'})`,
                debit: 0,
                credit: rawPaidAmt,
                method: paymentMethodUsed || 'Cash',
                txnId: assignedId,
                batchId: effectiveBatchId
              }
            ]
          };
        }
        return cl;
      });
    }

    // 7. Deduct true raw materials from raw stock inventory based on product recipe BOM (weight in kg & pieces in pcs)
    let updatedRawStock = (state.rawStock || []).map(rs => ({ ...rs }));
    validLines.forEach(c => {
      const prod = state.products.find(p => p.id === c.id || p.name === c.name);
      if (prod && prod.recipe && prod.recipe.length > 0) {
        prod.recipe.forEach(r => {
          if (!r.material) return;
          const targetMat = r.material.toLowerCase().trim();
          updatedRawStock = updatedRawStock.map(rs => {
            const rsName = rs.name.toLowerCase().trim();
            const isMatch =
              rsName === targetMat ||
              rsName.includes(targetMat) ||
              targetMat.includes(rsName) ||
              (targetMat.includes('steel pipe') && rsName.includes('steel pipe')) ||
              (targetMat.includes('heavy pipe') && rsName.includes('heavy pipe')) ||
              (targetMat.includes('bolt') && rsName.includes('bolt')) ||
              (targetMat.includes('bushing') && rsName.includes('bushing')) ||
              (targetMat.includes('bush') && rsName.includes('bush'));

            if (isMatch) {
              const deductKg = (r.weightPerUnit || 0) * c.qty;
              const deductPieces = (r.itemsPerUnit || 0) * c.qty;

              const currentWeight = rs.weight !== undefined ? rs.weight : (rs.initialWeight || 0);
              const currentQty = rs.quantity !== undefined ? rs.quantity : (rs.items || rs.initialQuantity || 0);

              const newWeight = deductKg > 0 ? Math.max(0, currentWeight - deductKg) : currentWeight;
              const newQty = deductPieces > 0 ? Math.max(0, currentQty - deductPieces) : currentQty;

              return {
                ...rs,
                weight: newWeight,
                quantity: newQty,
                items: newQty,
                lastUpdated: safeDate
              };
            }
            return rs;
          });
        });
      }
    });

    // Automatically decrement finished goods inventory stock if tracked
    const cartProductQty: Record<string, number> = {};
    validLines.forEach(c => {
      cartProductQty[c.name] = (cartProductQty[c.name] || 0) + c.qty;
    });
    const updatedProducts = state.products.map(p => {
      const soldQty = cartProductQty[p.name];
      if (soldQty && p.stock !== undefined) {
        return { ...p, stock: Math.max(0, p.stock - soldQty) };
      }
      return p;
    });

    // 8. Dispatch categorized mobile lockscreen notification if enabled
    notifyOrderEvent({
      type: rawPaidAmt > 0 ? 'payment' : 'created',
      orderId: assignedId,
      customerName: safeCustomer,
      amount: totalAmount,
      summary: rawPaidAmt > 0 ? `${summaryStr} · Paid ${fmt(rawPaidAmt)}` : summaryStr
    }).catch(() => {});

    const updatedState: AppState = {
      ...state,
      cart: [],
      products: updatedProducts,
      rawStock: updatedRawStock,
      transactions: [newTxn, ...state.transactions],
      customerPayments: updatedCustomerPayments,
      customerLedgers: updatedCustomerLedgers,
      nextTxnId: nextIdStr
    };

    pushStateImmediately(updatedState);
    setState(updatedState);

    // 9. Sync newly created transaction to Google Sheets live mirror if connected
    workspaceSync.syncTransactionToSheets(newTxn, updatedState);

    // 10. Trigger high-priority order success toast with instant Print Slip and Gate Pass actions
    setOrderSuccessToast({ txn: newTxn });

    // 11. Print thermal receipt on explicit Book & Print click OR autoPrintOnSale setting
    try {
      const printerCfg = getPrinterSettings();
      if (options?.printReceipt || printerCfg.autoPrintOnSale) {
        printThermalReceiptDocument({
          transaction: newTxn,
          customerPayments: updatedState.customerPayments,
          companyName: state.companyName,
          autoPrint: true
        });
      }
    } catch (_) {}

    console.info(`[Falcon ERP] State committed with Order #${assignedId}. Total transactions in state: ${updatedState.transactions.length}`);

    if (!options?.stayInPos) {
      setActiveView('transactions');
    }
  };

  const prevCustomerLedgersAddDebit = (
    ledgers: AppState['customerLedgers'],
    factoryName: string,
    desc: string,
    amount: number,
    date: string
  ) => {
    const existing = ledgers.find(l => l.name === factoryName);
    const newEntry = {
      id: generateId('cledger'),
      date,
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      desc,
      debit: amount,
      credit: 0
    };

    if (existing) {
      return ledgers.map(l =>
        l.name === factoryName ? { ...l, entries: [...l.entries, newEntry] } : l
      );
    } else {
      return [...ledgers, { name: factoryName, entries: [newEntry] }];
    }
  };

  // ----------------------------------------------------
  // TRANSACTION ACTIONS
  // ----------------------------------------------------
  const handleConfirmOrder = (id: string) => {
    hapticTap();
    console.info(`[Falcon ERP] handleConfirmOrder called for Order #${id}`);
    setState(prev => {
      const target = prev.transactions.find(t => t.id === id);
      if (!target) {
        console.warn(`[Falcon ERP] handleConfirmOrder: Order #${id} not found in state transactions.`);
        return prev;
      }
      if (target.confirmed) {
        console.info(`[Falcon ERP] Order #${id} is already confirmed in sales.`);
        return prev;
      }

      let updatedRawStock = prev.rawStock;
      if (!target.rawDeducted) {
        let stockCopy = (prev.rawStock || []).map(rs => ({ ...rs }));
        const rawIds = (target.itemProductIds || '').split(',').map(s => s.trim()).filter(Boolean);
        const rawCounts = (target.itemCounts || '').split(',').map(s => parseFloat(s.trim()) || 0);

        rawIds.forEach((pid, idx) => {
          const qty = rawCounts[idx] || 1;
          const prod = prev.products.find(p => String(p.id) === pid);
          if (prod?.recipe && prod.recipe.length > 0) {
            prod.recipe.forEach(r => {
              if (!r.material) return;
              const targetMat = r.material.toLowerCase().trim();
              stockCopy = stockCopy.map(rs => {
                const rsName = rs.name.toLowerCase().trim();
                const isMatch =
                  rsName.includes(targetMat) ||
                  targetMat.includes(rsName) ||
                  (targetMat.includes('steel pipe') && rsName.includes('steel pipe')) ||
                  (targetMat.includes('bolt') && rsName.includes('bolt')) ||
                  (targetMat.includes('bush') && rsName.includes('bush'));

                if (isMatch) {
                  const deductKg = (r.weightPerUnit || 0) * qty;
                  const deductPieces = (r.itemsPerUnit || 0) * qty;
                  const currentWeight = rs.weight !== undefined ? rs.weight : (rs.initialWeight || 0);
                  const currentQty = rs.quantity !== undefined ? rs.quantity : (rs.items || rs.initialQuantity || 0);

                  return {
                    ...rs,
                    weight: deductKg > 0 ? Math.max(0, currentWeight - deductKg) : currentWeight,
                    quantity: deductPieces > 0 ? Math.max(0, currentQty - deductPieces) : currentQty,
                    items: deductPieces > 0 ? Math.max(0, currentQty - deductPieces) : currentQty,
                    lastUpdated: todayISO()
                  };
                }
                return rs;
              });
            });
          }
        });
        updatedRawStock = stockCopy;
      }

      const updatedTransactions = prev.transactions.map(t => {
        if (t.id === id) {
          const isDelivered = !!t.receiptUrl;
          return {
            ...t,
            confirmed: true,
            rawDeducted: true,
            gatePassVerified: isDelivered ? true : (t.gatePassVerified ?? false)
          };
        }
        return t;
      });

      const confirmedTxn = updatedTransactions.find(t => t.id === id)!;
      console.info(`[Falcon ERP] Order #${id} successfully confirmed into sales with raw stock reconciliation.`, {
        orderId: id,
        customer: confirmedTxn.factory,
        total: confirmedTxn.total,
        receiptUrl: confirmedTxn.receiptUrl ? 'Present' : 'None',
        gatePassVerified: confirmedTxn.gatePassVerified,
        rawDeducted: confirmedTxn.rawDeducted
      });

      // Synchronize confirmed status with Google Sheets live mirror if connected
      workspaceSync.syncTransactionToSheets(confirmedTxn, { ...prev, transactions: updatedTransactions, rawStock: updatedRawStock });

      notifyOrderEvent({
        type: 'confirmed',
        orderId: id,
        customerName: confirmedTxn.factory || 'Customer',
        amount: confirmedTxn.total || 0,
        summary: confirmedTxn.itemsSummary
      }).catch(() => {});

      if (!confirmedTxn.receiptUrl && !confirmedTxn.gatePass) {
        notifyGatePassEvent({
          direction: 'required',
          orderOrSeq: id,
          partyName: confirmedTxn.factory || 'Walk-in Customer',
          detail: `Order confirmed (Rs ${fmt(confirmedTxn.total || 0)}) — Attach outward dispatch gate pass`
        }).catch(() => {});
      }

      return {
        ...prev,
        transactions: updatedTransactions,
        rawStock: updatedRawStock
      };
    });
  };

  const handleRecordPayment = (txnId: string, amount: number, method: string, detail: string) => {
    hapticTransactionComplete();
    const payment = {
      id: generateId('pay'),
      txnId,
      amount,
      date: todayISO(),
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      method,
      detail
    };

    setState(prev => {
      const targetTxn = prev.transactions.find(t => t.id === txnId);
      const updatedPayments = [...prev.customerPayments, payment];

      // If fully paid, mark transaction paid
      const totalPaidForTxn = updatedPayments
        .filter(p => p.txnId === txnId)
        .reduce((sum, p) => sum + p.amount, 0);

      const isNowFullyPaid = targetTxn ? totalPaidForTxn >= targetTxn.total : false;

      // Also log credit in customer ledger if factory associated
      let updatedLedgers = prev.customerLedgers;
      if (targetTxn?.factory) {
        updatedLedgers = prev.customerLedgers.map(cl => {
          if (cl.name === targetTxn.factory) {
            return {
              ...cl,
              entries: [
                ...cl.entries,
                {
                  id: generateId('cledger'),
                  date: todayISO(),
                  time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
                  desc: `Payment for Order #${txnId} (${detail || method})`,
                  debit: 0,
                  credit: amount,
                  method
                }
              ]
            };
          }
          return cl;
        });
      }

      notifyOrderEvent({
        type: 'payment',
        orderId: txnId,
        customerName: targetTxn?.factory || 'Customer',
        amount,
        summary: `${detail || method}${isNowFullyPaid ? ' · Fully Settled' : ''}`
      }).catch(() => {});

      return {
        ...prev,
        customerPayments: updatedPayments,
        transactions: prev.transactions.map(t =>
          t.id === txnId ? { ...t, paid: isNowFullyPaid } : t
        ),
        customerLedgers: updatedLedgers
      };
    });
  };

  const handleAttachGatePass = (id: string, gatePass?: GatePassData) => {
    setState(prev => {
      const targetTxn = prev.transactions.find(t => t.id === id);
      const seq = gatePass?.gateSequence || getNextGateSequence(prev.transactions, prev.rawSuppliers);
      const seqNo = gatePass?.gateSequenceNo || formatGateSequence(seq);
      const receiver = gatePass?.receivedBy || 'Gate Officer: M. Tariq';
      const post = gatePass?.gatePost || 'Main Dispatch Gate 1';
      const role = gatePass?.receiverRole || 'Gate Officer / Receiver';

      notifyGatePassEvent({
        direction: 'outward',
        orderOrSeq: `${seqNo} · Order #${id}`,
        partyName: targetTxn?.factory || 'Customer',
        detail: `${receiver} (${post})`
      }).catch(() => {});

      return {
        ...prev,
        transactions: prev.transactions.map(t =>
          t.id === id
            ? {
                ...t,
                confirmed: true,
                receiptUrl: gatePass?.fileData || t.receiptUrl || 'attached_gate_pass',
                gatePass: gatePass
                  ? {
                      ...gatePass,
                      gateSequence: gatePass.gateSequence || seq,
                      gateSequenceNo: gatePass.gateSequenceNo || seqNo,
                      receivedBy: gatePass.receivedBy || receiver,
                      gatePost: gatePass.gatePost || post,
                      receiverRole: gatePass.receiverRole || role
                    }
                  : t.gatePass || {
                      fileData: 'attached_gate_pass',
                      fileName: `GatePass_${id}`,
                      fileType: 'pdf',
                      uploadedAt: todayISO(),
                      verified: true,
                      gateSequence: seq,
                      gateSequenceNo: seqNo,
                      receivedBy: receiver,
                      gatePost: post,
                      receiverRole: role
                    },
                gatePassVerified: true,
                gateSequence: seq,
                gateSequenceNo: seqNo,
                gateReceivedBy: receiver,
                gateReceivedAt: gatePass?.uploadedAt || todayISO(),
                gatePost: post,
                receiverRole: role
              }
            : t
        )
      };
    });
  };

  const handleNilOrder = (id: string) => {
    setState(prev => ({
      ...prev,
      transactions: prev.transactions.map(t => (t.id === id ? { ...t, paid: true } : t))
    }));
  };

  const handleDeleteTransaction = (id: string) => {
    hapticWarning();
    const targetTxn = state.transactions.find(t => t.id === id);
    if (!targetTxn) return;

    const associatedPayments = (state.customerPayments || []).filter(p => p.txnId === id);
    const associatedLedgerEntries = (state.customerLedgers || [])
      .find(cl => cl.name === targetTxn.factory)
      ?.entries.filter(e => e.desc.includes(`Order #${id}`) || e.desc.includes(`Order #${id} `)) || [];

    const binItem = buildRecycleBinItem({
      itemType: 'transaction',
      originalId: id,
      title: `Order #${id} - ${targetTxn.factory || 'Walk-in'}`,
      subtitle: `${targetTxn.itemCount || 0} items • PKR ${fmt(targetTxn.total)}`,
      amount: targetTxn.total,
      parentEntityName: targetTxn.factory || undefined,
      payload: {
        transaction: targetTxn,
        customerPayment: associatedPayments[0],
        customerPayments: associatedPayments,
        customerLedgerEntries: associatedLedgerEntries
      }
    });

    setState(prev => {
      // Remove order debit & payment credit entries from the customer ledger
      const updatedCustomerLedgers = prev.customerLedgers.map(cl => {
        if (targetTxn?.factory && cl.name === targetTxn.factory) {
          return {
            ...cl,
            entries: cl.entries.filter(
              e => !e.desc.includes(`Order #${id}`) && !e.desc.includes(`Order #${id} `)
            )
          };
        }
        return cl;
      });

      const newState: AppState = {
        ...prev,
        transactions: prev.transactions.filter(t => t.id !== id),
        customerPayments: prev.customerPayments.filter(p => p.txnId !== id),
        customerLedgers: updatedCustomerLedgers,
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };

      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, `Order #${id} moved to Recycle Bin`);
  };

  // ----------------------------------------------------
  // PRODUCT CATALOG ACTIONS
  // ----------------------------------------------------
  const handleSaveProduct = (productData: Product | Omit<Product, 'id'>, id?: number) => {
    const effectiveId = id ?? ('id' in productData ? (productData as Product).id : undefined);
    setState(prev => {
      let newState: AppState;
      const savedProduct: Product =
        effectiveId && prev.products.some(p => p.id === effectiveId)
          ? ({ ...productData, id: effectiveId } as Product)
          : ({
              ...productData,
              id: effectiveId || prev.products.reduce((max, p) => Math.max(max, p.id), 0) + 1
            } as Product);

      const updatedProducts =
        effectiveId && prev.products.some(p => p.id === effectiveId)
          ? prev.products.map(p => (p.id === effectiveId ? savedProduct : p))
          : [...prev.products, savedProduct];

      const mergeUnique = (list: string[] | undefined, value?: string) => {
        const base = list ? [...list] : [];
        const v = (value || '').trim();
        if (v && !base.includes(v)) base.push(v);
        return base;
      };

      newState = {
        ...prev,
        products: updatedProducts,
        productNames: mergeUnique(prev.productNames, savedProduct.name),
        productSizes: mergeUnique(prev.productSizes, savedProduct.size),
        productColours: mergeUnique(prev.productColours, savedProduct.color),
        productWeights: mergeUnique(prev.productWeights, savedProduct.weight)
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteProduct = (id: number) => {
    const prod = state.products.find(p => p.id === id);
    if (!prod) return;

    const binItem = buildRecycleBinItem({
      itemType: 'product',
      originalId: String(id),
      title: prod.name,
      subtitle: `${prod.cat || ''} • ${prod.size || ''} • PKR ${prod.price}`,
      amount: prod.price,
      payload: prod
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        products: prev.products.filter(p => p.id !== id),
        items: (prev.items || []).filter(p => p.id !== id),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, `${prod.name} moved to Recycle Bin`);
  };

  const handleUpdateProductStock = (productId: number, newStock: number) => {
    setState(prev => ({
      ...prev,
      products: prev.products.map(p => (p.id === productId ? { ...p, stock: Math.max(0, newStock) } : p))
    }));
  };

  const handleAdjustProductStock = (productId: number, deltaQty: number) => {
    if (!deltaQty) return;
    setState(prev => {
      const newState: AppState = {
        ...prev,
        products: prev.products.map(p =>
          p.id === productId
            ? { ...p, stock: Math.max(0, (p.stock || 0) + deltaQty) }
            : p
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  // ----------------------------------------------------
  // FACTORY & CUSTOMER LEDGER ACTIONS
  // ----------------------------------------------------
  const handleSaveFactory = (factory: Factory, oldName?: string) => {
    setState(prev => {
      let newState: AppState;
      if (oldName) {
        const hasLedger = prev.customerLedgers.some(cl => cl.name === oldName);
        newState = {
          ...prev,
          factories: prev.factories.map(f => (f.name === oldName ? factory : f)),
          customerLedgers: hasLedger
            ? prev.customerLedgers.map(cl =>
                cl.name === oldName ? { ...cl, name: factory.name } : cl
              )
            : [...prev.customerLedgers, { name: factory.name, entries: [] }]
        };
      } else {
        const hasLedger = prev.customerLedgers.some(cl => cl.name === factory.name);
        newState = {
          ...prev,
          factories: [...prev.factories, factory],
          customerLedgers: hasLedger
            ? prev.customerLedgers
            : [...prev.customerLedgers, { name: factory.name, entries: [] }]
        };
      }
      pushStateImmediately(newState);
      return newState;
    });
    if (oldName && selectedLedgerFactory === oldName) {
      setSelectedLedgerFactory(factory.name);
    }
  };

  const handleDeleteFactory = (name: string) => {
    const factory = state.factories.find(f => f.name === name);
    const ledger = state.customerLedgers.find(cl => cl.name === name);
    if (!factory && !ledger) return;

    const binItem = buildRecycleBinItem({
      itemType: 'factory',
      originalId: name,
      title: `Customer / Factory: ${name}`,
      subtitle: `${ledger?.entries?.length || 0} ledger entries`,
      payload: { factory, customerLedger: ledger }
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        factories: prev.factories.filter(f => f.name !== name),
        customerLedgers: prev.customerLedgers.filter(cl => cl.name !== name),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    if (selectedLedgerFactory === name) {
      setSelectedLedgerFactory(null);
    }

    triggerUndoToast(binItem, `${name} moved to Recycle Bin`);
  };

  const handleAddLedgerEntry = (factoryName: string, entryData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const exists = prev.customerLedgers.some(cl => cl.name === factoryName);
      const newEntry = { ...entryData, id: generateId('cledger') };
      const updatedCustomerLedgers = exists
        ? prev.customerLedgers.map(cl =>
            cl.name === factoryName
              ? { ...cl, entries: [...cl.entries, newEntry] }
              : cl
          )
        : [...prev.customerLedgers, { name: factoryName, entries: [newEntry] }];

      const newState: AppState = {
        ...prev,
        customerLedgers: updatedCustomerLedgers
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleUpdateLedgerEntry = (factoryName: string, entryId: string, updatedData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        customerLedgers: prev.customerLedgers.map(cl => {
          if (cl.name === factoryName) {
            return {
              ...cl,
              entries: cl.entries.map(e => (e.id === entryId ? { ...e, ...updatedData } : e))
            };
          }
          return cl;
        })
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteLedgerEntry = (factoryName: string, entryId: string) => {
    const targetEntry = state.customerLedgers
      .find(cl => cl.name === factoryName)
      ?.entries.find(e => e.id === entryId);

    if (targetEntry) {
      const binItem = buildRecycleBinItem({
        itemType: 'factory_ledger_entry',
        originalId: entryId,
        title: targetEntry.desc || 'Ledger Entry',
        subtitle: `${factoryName} • Debit: ${targetEntry.debit || 0} | Credit: ${targetEntry.credit || 0}`,
        amount: targetEntry.debit || targetEntry.credit || 0,
        parentEntityName: factoryName,
        payload: targetEntry
      });

      setState(prev => {
        const newState: AppState = {
          ...prev,
          customerLedgers: prev.customerLedgers.map(cl => {
            if (cl.name === factoryName) {
              return {
                ...cl,
                entries: cl.entries.filter(e => e.id !== entryId)
              };
            }
            return cl;
          }),
          recycleBin: [binItem, ...(prev.recycleBin || [])]
        };
        pushStateImmediately(newState);
        return newState;
      });

      triggerUndoToast(binItem, `Ledger entry moved to Recycle Bin`);
    }
  };

  // Custom Job-Work Ledgers
  const handleAddCustomLedger = (name: string) => {
    const newCl: CustomLedger = {
      id: generateId('custom_ledger'),
      name,
      entries: [],
      selfWeightStock: 0
    };
    setState(prev => {
      const newState: AppState = {
        ...prev,
        customLedgersList: [...(prev.customLedgersList || []), newCl]
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleAddCustomLedgerEntry = (ledgerId: string, entryData: any) => {
    hapticTransactionComplete();
    const newEntry = { ...entryData, id: generateId('c_entry') };
    setState(prev => {
      const newState: AppState = {
        ...prev,
        customLedgersList: (prev.customLedgersList || []).map(cl =>
          cl.id === ledgerId
            ? { ...cl, entries: [...cl.entries, newEntry] }
            : cl
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
    if (selectedCustomLedger?.id === ledgerId) {
      setSelectedCustomLedger(prev =>
        prev
          ? {
              ...prev,
              entries: [...prev.entries, newEntry]
            }
          : null
      );
    }
  };

  const handleUpdateCustomLedgerEntry = (ledgerId: string, entryId: string, updatedData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        customLedgersList: (prev.customLedgersList || []).map(cl =>
          cl.id === ledgerId
            ? {
                ...cl,
                entries: cl.entries.map(e => (e.id === entryId ? { ...e, ...updatedData } : e))
              }
            : cl
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
    if (selectedCustomLedger?.id === ledgerId) {
      setSelectedCustomLedger(prev =>
        prev
          ? {
              ...prev,
              entries: prev.entries.map(e => (e.id === entryId ? { ...e, ...updatedData } : e))
            }
          : null
      );
    }
  };

  const handleDeleteCustomLedgerEntry = (ledgerId: string, entryId: string) => {
    const targetLedger = (state.customLedgersList || []).find(cl => cl.id === ledgerId);
    const targetEntry = targetLedger?.entries.find(e => e.id === entryId);

    if (targetEntry) {
      const binItem = buildRecycleBinItem({
        itemType: 'custom_ledger_entry',
        originalId: entryId,
        title: targetEntry.desc || 'Custom Entry',
        subtitle: `${targetLedger?.name || 'Custom'} • Debit: ${targetEntry.debit || 0} | Credit: ${targetEntry.credit || 0}`,
        amount: targetEntry.debit || targetEntry.credit || 0,
        parentEntityName: ledgerId,
        payload: targetEntry
      });

      setState(prev => {
        const newState: AppState = {
          ...prev,
          customLedgersList: (prev.customLedgersList || []).map(cl =>
            cl.id === ledgerId ? { ...cl, entries: cl.entries.filter(e => e.id !== entryId) } : cl
          ),
          recycleBin: [binItem, ...(prev.recycleBin || [])]
        };
        pushStateImmediately(newState);
        return newState;
      });

      if (selectedCustomLedger?.id === ledgerId) {
        setSelectedCustomLedger(prev =>
          prev ? { ...prev, entries: prev.entries.filter(e => e.id !== entryId) } : null
        );
      }

      triggerUndoToast(binItem, `Custom entry moved to Recycle Bin`);
    }
  };

  const handleDeleteCustomLedger = (ledgerId: string) => {
    const targetLedger = (state.customLedgersList || []).find(cl => cl.id === ledgerId);
    if (!targetLedger) return;

    const binItem = buildRecycleBinItem({
      itemType: 'custom_ledger',
      originalId: ledgerId,
      title: `Custom Ledger: ${targetLedger.name}`,
      subtitle: `${targetLedger.entries?.length || 0} entries`,
      payload: targetLedger
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        customLedgersList: (prev.customLedgersList || []).filter(cl => cl.id !== ledgerId),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    if (selectedCustomLedger?.id === ledgerId) {
      setSelectedCustomLedger(null);
    }

    triggerUndoToast(binItem, `${targetLedger.name} moved to Recycle Bin`);
  };

  const handleUpdateSelfWeightStock = (ledgerId: string, deltaKg: number) => {
    setState(prev => {
      const updatedList = (prev.customLedgersList || []).map(cl =>
        cl.id === ledgerId
          ? { ...cl, selfWeightStock: Math.max(0, (cl.selfWeightStock || 0) + deltaKg) }
          : cl
      );
      const nextState: AppState = { ...prev, customLedgersList: updatedList };
      pushStateImmediately(nextState);
      return nextState;
    });
    if (selectedCustomLedger?.id === ledgerId) {
      setSelectedCustomLedger(prev =>
        prev
          ? { ...prev, selfWeightStock: Math.max(0, (prev.selfWeightStock || 0) + deltaKg) }
          : null
      );
    }
  };

  // ----------------------------------------------------
  // PAINTER LEDGER ACTIONS
  // ----------------------------------------------------
  const handleSavePainter = (painter: Painter, oldName?: string) => {
    setState(prev => {
      let newState: AppState;
      if (oldName) {
        newState = {
          ...prev,
          painters: prev.painters.map(p => (p.name === oldName ? painter : p))
        };
      } else {
        newState = {
          ...prev,
          painters: [...prev.painters, painter]
        };
      }
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeletePainter = (name: string) => {
    const painter = (state.painters || []).find(p => p.name === name);
    if (!painter) return;

    const binItem = buildRecycleBinItem({
      itemType: 'painter',
      originalId: name,
      title: `Painter: ${name}`,
      subtitle: `${painter.entries?.length || 0} entries`,
      payload: painter
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        painters: prev.painters.filter(p => p.name !== name),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, `${name} moved to Recycle Bin`);
  };

  const handleAddPaintEntry = (painterName: string, entryData: any) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        painters: prev.painters.map(p =>
          p.name === painterName
            ? { ...p, entries: [...p.entries, { ...entryData, id: generateId('paint') }] }
            : p
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleUpdatePaintEntry = (painterName: string, entryId: string, updatedData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        painters: prev.painters.map(p =>
          p.name === painterName
            ? {
                ...p,
                entries: p.entries.map(e => (e.id === entryId ? { ...e, ...updatedData } : e))
              }
            : p
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeletePaintEntry = (painterName: string, entryId: string) => {
    const painter = (state.painters || []).find(p => p.name === painterName);
    const targetEntry = painter?.entries.find(e => e.id === entryId);
    if (targetEntry) {
      const binItem = buildRecycleBinItem({
        itemType: 'paint_entry',
        originalId: entryId,
        title: `Paint Entry: ${targetEntry.color || targetEntry.desc || 'Batch'}`,
        subtitle: `${painterName} • Count: ${targetEntry.itemCount || 0}`,
        parentEntityName: painterName,
        payload: targetEntry
      });

      setState(prev => {
        const newState: AppState = {
          ...prev,
          painters: prev.painters.map(p =>
            p.name === painterName ? { ...p, entries: p.entries.filter(e => e.id !== entryId) } : p
          ),
          recycleBin: [binItem, ...(prev.recycleBin || [])]
        };
        pushStateImmediately(newState);
        return newState;
      });

      triggerUndoToast(binItem, `Paint entry moved to Recycle Bin`);
    }
  };

  const handleToggleChequeStatus = (
    painterName: string,
    entryId: string,
    status: 'cleared' | 'bounced'
  ) => {
    setState(prev => ({
      ...prev,
      painters: prev.painters.map(p =>
        p.name === painterName
          ? {
              ...p,
              entries: p.entries.map(e => (e.id === entryId ? { ...e, chequeStatus: status } : e))
            }
          : p
      )
    }));
  };

  // ----------------------------------------------------
  // RAW MATERIAL SUPPLIER ACTIONS
  // ----------------------------------------------------
  const handleSaveSupplier = (supplier: RawSupplier, oldName?: string) => {
    setState(prev => {
      let newState: AppState;
      if (oldName) {
        newState = {
          ...prev,
          rawSuppliers: prev.rawSuppliers.map(s => (s.name === oldName ? supplier : s))
        };
      } else {
        newState = {
          ...prev,
          rawSuppliers: [...prev.rawSuppliers, supplier]
        };
      }
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteSupplier = (name: string) => {
    const supplier = (state.rawSuppliers || []).find(s => s.name === name);
    if (!supplier) return;

    const binItem = buildRecycleBinItem({
      itemType: 'supplier',
      originalId: name,
      title: `Supplier: ${name}`,
      subtitle: `${supplier.entries?.length || 0} entries`,
      payload: supplier
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        rawSuppliers: prev.rawSuppliers.filter(s => s.name !== name),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, `${name} moved to Recycle Bin`);
  };

  const handleAddRawEntry = (supplierName: string, entryData: any) => {
    setState(prev => {
      // Also update inventory raw stock if weightIn/itemsIn logged
      let updatedStock = prev.rawStock;
      if (entryData.stockName && (entryData.weightIn || entryData.itemsIn)) {
        updatedStock = prev.rawStock.map(rs => {
          if (rs.name === entryData.stockName) {
            return {
              ...rs,
              weight: (rs.weight || 0) + (entryData.weightIn || 0),
              items: (rs.items || 0) + (entryData.itemsIn || 0)
            };
          }
          return rs;
        });
      }

      // Compute sequential gate order tracking for incoming material/deliveries
      let finalEntry: RawEntry = { ...entryData, id: generateId('raw') };
      if (finalEntry.gatePass || finalEntry.receivedBy || finalEntry.weightIn || finalEntry.itemsIn) {
        const seq = finalEntry.gateSequence || finalEntry.gatePass?.gateSequence || getNextGateSequence(prev.transactions, prev.rawSuppliers);
        const seqNo = finalEntry.gateSequenceNo || finalEntry.gatePass?.gateSequenceNo || formatGateSequence(seq);
        const receiver = finalEntry.receivedBy || finalEntry.gatePass?.receivedBy || 'Gate Inward Officer: M. Tariq';
        const post = finalEntry.gatePost || finalEntry.gatePass?.gatePost || 'Raw Material Inward Gate';

        finalEntry = {
          ...finalEntry,
          gateSequence: seq,
          gateSequenceNo: seqNo,
          receivedBy: receiver,
          gatePost: post,
          gatePass: finalEntry.gatePass
            ? {
                ...finalEntry.gatePass,
                gateSequence: seq,
                gateSequenceNo: seqNo,
                receivedBy: receiver,
                gatePost: post
              }
            : finalEntry.gatePass
        };

        notifyGatePassEvent({
          direction: 'inward',
          orderOrSeq: seqNo,
          partyName: supplierName,
          detail: `${finalEntry.stockName || 'Raw Material'} • ${receiver}`
        }).catch(() => {});
      }

      return {
        ...prev,
        rawStock: updatedStock,
        rawSuppliers: prev.rawSuppliers.map(s =>
          s.name === supplierName
            ? { ...s, entries: [...s.entries, finalEntry] }
            : s
        )
      };
    });
  };

  const handleAttachRawGatePass = (supplierName: string, entryId: string, gatePass: GatePassData) => {
    setState(prev => {
      const seq = gatePass.gateSequence || getNextGateSequence(prev.transactions, prev.rawSuppliers);
      const seqNo = gatePass.gateSequenceNo || formatGateSequence(seq);
      const receiver = gatePass.receivedBy || 'Gate Inward Officer: M. Tariq';
      const post = gatePass.gatePost || 'Raw Material Inward Gate';

      notifyGatePassEvent({
        direction: 'inward',
        orderOrSeq: seqNo,
        partyName: supplierName,
        detail: `${gatePass.fileName || 'Supplier Gate Slip'} • ${receiver}`
      }).catch(() => {});

      return {
        ...prev,
        rawSuppliers: prev.rawSuppliers.map(s =>
          s.name === supplierName
            ? {
                ...s,
                entries: s.entries.map(e =>
                  e.id === entryId
                    ? {
                        ...e,
                        gatePass: {
                          ...gatePass,
                          gateSequence: seq,
                          gateSequenceNo: seqNo,
                          receivedBy: receiver,
                          gatePost: post
                        },
                        receiptUrl: gatePass.fileData,
                        gateSequence: seq,
                        gateSequenceNo: seqNo,
                        receivedBy: receiver,
                        gatePost: post
                      }
                    : e
                )
              }
            : s
        )
      };
    });
  };

  const handleUpdateRawEntry = (supplierName: string, entryId: string, updatedData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        rawSuppliers: prev.rawSuppliers.map(s =>
          s.name === supplierName
            ? {
                ...s,
                entries: s.entries.map(e => (e.id === entryId ? { ...e, ...updatedData } : e))
              }
            : s
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteRawEntry = (supplierName: string, entryId: string) => {
    const supplier = (state.rawSuppliers || []).find(s => s.name === supplierName);
    const targetEntry = supplier?.entries.find(e => e.id === entryId);
    if (targetEntry) {
      const binItem = buildRecycleBinItem({
        itemType: 'raw_entry',
        originalId: entryId,
        title: `Raw Entry: ${targetEntry.desc || 'Material Delivery'}`,
        subtitle: `${supplierName} • Weight: ${targetEntry.weightIn || 0} kg`,
        parentEntityName: supplierName,
        payload: targetEntry
      });

      setState(prev => {
        const newState: AppState = {
          ...prev,
          rawSuppliers: prev.rawSuppliers.map(s =>
            s.name === supplierName ? { ...s, entries: s.entries.filter(e => e.id !== entryId) } : s
          ),
          recycleBin: [binItem, ...(prev.recycleBin || [])]
        };
        pushStateImmediately(newState);
        return newState;
      });

      triggerUndoToast(binItem, `Raw entry moved to Recycle Bin`);
    }
  };

  // ----------------------------------------------------
  // LABOUR LEDGER ACTIONS
  // ----------------------------------------------------
  const handleSaveWorker = (worker: Worker, oldName?: string) => {
    setState(prev => {
      let newState: AppState;
      const matchName = oldName || worker.name;
      const idx = prev.workers.findIndex(w => w.name === matchName);
      if (idx >= 0) {
        const existing = prev.workers[idx];
        const mergedWorker: Worker = {
          ...existing,
          ...worker,
          entries: worker.entries && worker.entries.length > 0 ? worker.entries : existing.entries
        };
        const updated = [...prev.workers];
        updated[idx] = mergedWorker;
        newState = { ...prev, workers: updated };
      } else {
        newState = { ...prev, workers: [...prev.workers, worker] };
      }
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteWorker = (name: string) => {
    const worker = (state.workers || []).find(w => w.name === name);
    if (!worker) return;

    const binItem = buildRecycleBinItem({
      itemType: 'worker',
      originalId: name,
      title: `Worker: ${name}`,
      subtitle: `${worker.workType || 'Labour'} • ${worker.entries?.length || 0} entries`,
      payload: worker
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        workers: prev.workers.filter(w => w.name !== name),
        labourWorkers: (prev.labourWorkers || []).filter(w => w.name !== name),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, `${name} moved to Recycle Bin`);
  };

  const handleAddLabourEntry = (workerName: string, entryData: any) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        workers: prev.workers.map(w =>
          w.name === workerName
            ? { ...w, entries: [...w.entries, { ...entryData, id: generateId('labour') }] }
            : w
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleUpdateLabourEntry = (workerName: string, entryId: string, updatedData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        workers: prev.workers.map(w =>
          w.name === workerName
            ? {
                ...w,
                entries: w.entries.map(e => (e.id === entryId ? { ...e, ...updatedData } : e))
              }
            : w
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteLabourEntry = (workerName: string, entryId: string) => {
    const worker = (state.workers || []).find(w => w.name === workerName);
    const targetEntry = worker?.entries.find(e => e.id === entryId);
    if (targetEntry) {
      const binItem = buildRecycleBinItem({
        itemType: 'labour_entry',
        originalId: entryId,
        title: `Labour: ${targetEntry.note || targetEntry.kind}`,
        subtitle: `${workerName} • Debit: ${targetEntry.debit || 0} | Credit: ${targetEntry.credit || 0}`,
        amount: targetEntry.debit || targetEntry.credit || 0,
        parentEntityName: workerName,
        payload: targetEntry
      });

      setState(prev => {
        const newState: AppState = {
          ...prev,
          workers: prev.workers.map(w =>
            w.name === workerName ? { ...w, entries: w.entries.filter(e => e.id !== entryId) } : w
          ),
          recycleBin: [binItem, ...(prev.recycleBin || [])]
        };
        pushStateImmediately(newState);
        return newState;
      });

      triggerUndoToast(binItem, `Labour entry moved to Recycle Bin`);
    }
  };

  const handleBulkAttendance = (
    attendanceMap: Record<string, 'present' | 'half' | 'absent' | 'leave'>,
    date: string,
    batchId?: string
  ) => {
    setState(prev => {
      const normalizedBatch = batchId && batchId.trim() ? batchId.trim().toUpperCase() : undefined;
      const updatedWorkers = prev.workers.map(w => {
        const status = attendanceMap[w.name];
        if (!status || (w.rateType !== 'daily' && w.rateType !== 'both')) return w;

        const isNonWorking = status === 'absent' || status === 'leave';
        const credit = status === 'present' ? w.rate : status === 'half' ? Math.round(w.rate / 2) : 0;
        const shifts = status === 'present' ? 1 : status === 'half' ? 0.5 : 0;

        // Avoid duplicating a pure daily-attendance entry on the same date
        const existingIdx = w.entries.findIndex(
          e =>
            e.kind === 'attendance' &&
            e.date === date &&
            e.workMode !== 'product' &&
            !e.itemName &&
            !e.productName
        );

        const baseEntry: LabourEntry = {
          id: existingIdx >= 0 ? w.entries[existingIdx].id : generateId('labour'),
          date,
          time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          kind: 'attendance',
          status,
          workMode: isNonWorking ? 'non_working' : 'work_type',
          dutyShift: status === 'half' ? 'half' : status === 'present' ? 'full' : undefined,
          shifts,
          units: shifts,
          dailyWageRate: isNonWorking ? undefined : w.rate,
          rate: isNonWorking ? undefined : w.rate,
          batchId: isNonWorking ? undefined : normalizedBatch || w.entries[existingIdx]?.batchId,
          debit: 0,
          credit,
          workType: isNonWorking ? undefined : w.workType,
          note: `Daily Attendance (${status})${!isNonWorking && normalizedBatch ? ` · ${normalizedBatch}` : ''}`
        };

        if (existingIdx >= 0) {
          const nextEntries = [...w.entries];
          nextEntries[existingIdx] = baseEntry;
          return { ...w, entries: nextEntries };
        }

        return {
          ...w,
          entries: [...w.entries, baseEntry]
        };
      });

      const newState: AppState = { ...prev, workers: updatedWorkers };
      pushStateImmediately(newState);
      return newState;
    });
  };

  // ----------------------------------------------------
  // SCRAP LEDGER ACTIONS
  // ----------------------------------------------------
  const handleSaveScrapBuyer = (buyer: ScrapBuyer, oldName?: string) => {
    setState(prev => {
      let newState: AppState;
      if (oldName) {
        newState = {
          ...prev,
          scrapBuyers: prev.scrapBuyers.map(b => (b.name === oldName ? buyer : b))
        };
      } else {
        newState = { ...prev, scrapBuyers: [...prev.scrapBuyers, buyer] };
      }
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteScrapBuyer = (name: string) => {
    const buyer = (state.scrapBuyers || []).find(b => b.name === name);
    if (!buyer) return;

    const binItem = buildRecycleBinItem({
      itemType: 'scrap_buyer',
      originalId: name,
      title: `Scrap Buyer: ${name}`,
      subtitle: `${buyer.entries?.length || 0} entries`,
      payload: buyer
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        scrapBuyers: prev.scrapBuyers.filter(b => b.name !== name),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, `${name} moved to Recycle Bin`);
  };

  const handleAddScrapEntry = (buyerName: string, entryData: any) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        scrapBuyers: prev.scrapBuyers.map(b =>
          b.name === buyerName
            ? { ...b, entries: [...b.entries, { ...entryData, id: generateId('scrap') }] }
            : b
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleUpdateScrapEntry = (buyerName: string, entryId: string, updatedData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        scrapBuyers: prev.scrapBuyers.map(b =>
          b.name === buyerName
            ? {
                ...b,
                entries: b.entries.map(e => (e.id === entryId ? { ...e, ...updatedData } : e))
              }
            : b
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteScrapEntry = (buyerName: string, entryId: string) => {
    const buyer = (state.scrapBuyers || []).find(b => b.name === buyerName);
    const targetEntry = buyer?.entries.find(e => e.id === entryId);
    if (targetEntry) {
      const binItem = buildRecycleBinItem({
        itemType: 'scrap_entry',
        originalId: entryId,
        title: `Scrap: ${targetEntry.desc || targetEntry.itemName || 'Scrap Sale'}`,
        subtitle: `${buyerName} • Weight: ${targetEntry.weight || 0} kg`,
        parentEntityName: buyerName,
        payload: targetEntry
      });

      setState(prev => {
        const newState: AppState = {
          ...prev,
          scrapBuyers: prev.scrapBuyers.map(b =>
            b.name === buyerName ? { ...b, entries: b.entries.filter(e => e.id !== entryId) } : b
          ),
          recycleBin: [binItem, ...(prev.recycleBin || [])]
        };
        pushStateImmediately(newState);
        return newState;
      });

      triggerUndoToast(binItem, `Scrap entry moved to Recycle Bin`);
    }
  };

  // ----------------------------------------------------
  // WITHDRAWALS ACTIONS
  // ----------------------------------------------------
  const handleAddWithdrawal = (entryData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        withdrawals: [{ ...entryData, id: generateId('wdraw') }, ...prev.withdrawals]
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleUpdateWithdrawal = (withdrawalId: string, updatedData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        withdrawals: prev.withdrawals.map(w =>
          w.id === withdrawalId
            ? {
                ...w,
                ...updatedData,
                amount: typeof updatedData.amount === 'number' && updatedData.amount > 0
                  ? updatedData.amount
                  : updatedData.debit || updatedData.credit || w.amount
              }
            : w
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleReverseWithdrawal = (id: string) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        withdrawals: prev.withdrawals.map(w => (w.id === id ? { ...w, isReversed: true } : w))
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  // ----------------------------------------------------
  // INVESTMENTS & INVESTOR PROFILES ACTIONS
  // ----------------------------------------------------
  const handleSaveInvestor = (
    investorData: Omit<InvestorProfile, 'id' | 'createdAt'>,
    existingId?: string
  ): string => {
    hapticTransactionComplete();
    const targetId = existingId || generateId('inv_prof');
    setState(prev => {
      const existingList = prev.investors || [];
      let nextInvestors: InvestorProfile[];
      if (existingId && existingList.some(i => i.id === existingId)) {
        nextInvestors = existingList.map(i =>
          i.id === existingId ? { ...i, ...investorData } : i
        );
      } else {
        const created: InvestorProfile = {
          ...investorData,
          id: targetId,
          createdAt: new Date().toISOString()
        };
        nextInvestors = [...existingList, created];
      }
      // Keep investorName synced on linked records if renamed
      const nextInvestments = (prev.investments || []).map(rec =>
        rec.investorId === targetId ? { ...rec, investorName: investorData.name } : rec
      );
      const newState: AppState = {
        ...prev,
        investors: nextInvestors,
        investments: nextInvestments
      };
      pushStateImmediately(newState);
      return newState;
    });
    return targetId;
  };

  const handleDeleteInvestor = (investorId: string) => {
    setState(prev => {
      const target = (prev.investors || []).find(i => i.id === investorId);
      if (!target) return prev;
      const linkedRecords = (prev.investments || []).filter(r => r.investorId === investorId);
      const binEntry = buildRecycleBinItem({
        itemType: 'investor',
        originalId: target.id,
        title: `Investor: ${target.name}`,
        subtitle: `${target.roleOrRelation || 'Partner'} · ${linkedRecords.length} ledger records`,
        amount: linkedRecords.filter(r => r.type === 'investment' && !r.isReversed).reduce((s, r) => s + (r.amount || 0), 0),
        payload: { investor: target, records: linkedRecords }
      });
      const newState: AppState = {
        ...prev,
        investors: (prev.investors || []).filter(i => i.id !== investorId),
        investments: (prev.investments || []).filter(r => r.investorId !== investorId),
        recycleBin: [binEntry, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleAddInvestmentRecord = (
    recordData: Omit<InvestmentRecord, 'id'>
  ) => {
    hapticTransactionComplete();
    setState(prev => {
      const created: InvestmentRecord = {
        ...recordData,
        id: generateId('inv_rec')
      };
      const newState: AppState = {
        ...prev,
        investments: [created, ...(prev.investments || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleUpdateInvestmentRecord = (
    recordId: string,
    updated: Partial<InvestmentRecord>
  ) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        investments: (prev.investments || []).map(r =>
          r.id === recordId ? { ...r, ...updated } : r
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleToggleReverseInvestment = (recordId: string) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        investments: (prev.investments || []).map(r =>
          r.id === recordId ? { ...r, isReversed: !r.isReversed } : r
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteInvestmentRecord = (recordId: string) => {
    setState(prev => {
      const target = (prev.investments || []).find(r => r.id === recordId);
      if (!target) return prev;
      const binEntry = buildRecycleBinItem({
        itemType: 'investment_record',
        originalId: target.id,
        title: `${target.type === 'investment' ? 'Investment' : target.type === 'payback' ? 'Payback' : 'Profit Payout'}: ${target.investorName}`,
        subtitle: `${target.date} · ${target.purposeOrNote || target.method || ''}`,
        amount: target.amount,
        parentEntityName: target.investorName,
        payload: target
      });
      const newState: AppState = {
        ...prev,
        investments: (prev.investments || []).filter(r => r.id !== recordId),
        recycleBin: [binEntry, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  // ----------------------------------------------------
  // MONTHLY DIVIDEND SCHEDULE MANAGEMENT & AUTO-EXECUTION
  // ----------------------------------------------------
  const checkedAutoScheduleRef = useRef<Set<string>>(new Set());

  const applyDividendScheduleExecution = (
    prevState: AppState,
    scheduleIds: string[],
    mode: 'automatic' | 'manual'
  ): { nextState: AppState; executedCount: number; totalPaid: number } => {
    const schedules = prevState.dividendSchedules || [];
    const investors = prevState.investors || [];
    if (schedules.length === 0 || investors.length === 0) {
      return { nextState: prevState, executedCount: 0, totalPaid: 0 };
    }

    const monthlyFin = computeSystemFinancials(prevState, 'monthly', 'monthly');
    const portfolio = computeInvestmentPortfolioSummary({
      investors,
      investments: prevState.investments || [],
      operatingProfitBeforeInvestments: monthlyFin.periodOperatingProfitBeforeInvestments,
      profitShareBasis: 'net_after_deductions'
    });

    const investorMap = new Map(investors.map(i => [i.id, i]));
    const nowDate = new Date();
    const todayStr = todayISO();
    const nowTime = nowDate.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const nowIso = nowDate.toISOString();

    const targetIdSet = new Set(scheduleIds);
    const createdRecords: InvestmentRecord[] = [];
    let executedCount = 0;
    let totalPaid = 0;

    const updatedSchedules = schedules.map(sched => {
      if (!targetIdSet.has(sched.id)) return sched;
      const status = getMonthlyScheduleStatus(sched, nowDate);
      if (sched.lastExecutedMonth === status.currentMonthKey) return sched;

      const dist = computeDividendScheduleDistribution({
        schedule: sched,
        investorSummaries: portfolio.investorSummaries,
        monthlyNetProfit: monthlyFin.periodNetProfit,
        operatingProfitBeforeInvestments: monthlyFin.periodOperatingProfitBeforeInvestments
      });

      const payableRows = dist.rows.filter(r => r.payoutAmount > 0);
      if (payableRows.length === 0 || dist.totalAllocated <= 0) {
        return sched;
      }

      const breakdown = payableRows.map(row => {
        const invProfile = investorMap.get(row.investorId);
        createdRecords.push({
          id: generateId('inv_rec'),
          investorId: row.investorId,
          investorName: row.investorName,
          type: 'profit_payout',
          date: todayStr,
          time: nowTime,
          amount: row.payoutAmount,
          method: sched.method || 'Bank',
          referenceNo: `DIV-${status.currentMonthKey}`,
          purposeOrNote: `Monthly Dividend (${sched.name} · ${status.currentMonthKey} · ${row.sharePct}%)`,
          subtractFromProfit: sched.subtractFromProfit,
          attachmentSignatureUrl: invProfile?.signatureUrl
        });
        return {
          investorId: row.investorId,
          investorName: row.investorName,
          amount: row.payoutAmount,
          sharePct: row.sharePct
        };
      });

      const logEntry: DividendExecutionLog = {
        id: generateId('div_log'),
        monthKey: status.currentMonthKey,
        executedDate: todayStr,
        executedAt: nowIso,
        totalDistributed: dist.totalAllocated,
        investorCount: payableRows.length,
        mode,
        breakdown
      };

      executedCount += 1;
      totalPaid += dist.totalAllocated;

      return {
        ...sched,
        lastExecutedMonth: status.currentMonthKey,
        lastExecutedAt: nowIso,
        executionHistory: [logEntry, ...(sched.executionHistory || [])].slice(0, 36)
      };
    });

    if (executedCount === 0 || createdRecords.length === 0) {
      return { nextState: prevState, executedCount: 0, totalPaid: 0 };
    }

    return {
      nextState: {
        ...prevState,
        investments: [...createdRecords, ...(prevState.investments || [])],
        dividendSchedules: updatedSchedules
      },
      executedCount,
      totalPaid
    };
  };

  useEffect(() => {
    const schedules = state.dividendSchedules || [];
    if (schedules.length === 0 || (state.investors || []).length === 0) return;

    const nowDate = new Date();
    const dueIds: string[] = [];

    schedules.forEach(sched => {
      if (!sched.isActive || !sched.autoExecuteOnDueDate) return;
      const status = getMonthlyScheduleStatus(sched, nowDate);
      const dedupeKey = `${sched.id}_${status.currentMonthKey}`;
      if (status.isDueNow && !checkedAutoScheduleRef.current.has(dedupeKey)) {
        checkedAutoScheduleRef.current.add(dedupeKey);
        dueIds.push(sched.id);
      }
    });

    if (dueIds.length === 0) return;

    setState(prev => {
      const { nextState, executedCount } = applyDividendScheduleExecution(prev, dueIds, 'automatic');
      if (executedCount > 0) {
        pushStateImmediately(nextState);
        return nextState;
      }
      return prev;
    });
  }, [state.dividendSchedules, state.investors?.length]);

  const handleSaveDividendSchedule = (
    scheduleData: Omit<DividendSchedule, 'id' | 'createdAt'>,
    existingId?: string
  ) => {
    setState(prev => {
      const current = prev.dividendSchedules || [];
      let nextSchedules: DividendSchedule[];
      if (existingId) {
        nextSchedules = current.map(s =>
          s.id === existingId ? { ...s, ...scheduleData } : s
        );
      } else {
        const created: DividendSchedule = {
          ...scheduleData,
          id: generateId('div_sched'),
          createdAt: new Date().toISOString()
        };
        nextSchedules = [created, ...current];
      }
      const nextState: AppState = {
        ...prev,
        dividendSchedules: nextSchedules
      };
      pushStateImmediately(nextState);
      return nextState;
    });
  };

  const handleSavePortfolioMemo = (memo: string) => {
    const trimmed = memo.trim();
    setState(prev => {
      const nextState: AppState = {
        ...prev,
        investmentPortfolioMemo: trimmed,
        investmentPortfolioMemoUpdatedAt: trimmed ? new Date().toISOString() : undefined
      };
      pushStateImmediately(nextState);
      return nextState;
    });
  };

  const handleDeleteDividendSchedule = (scheduleId: string) => {
    setState(prev => {
      const nextState: AppState = {
        ...prev,
        dividendSchedules: (prev.dividendSchedules || []).filter(s => s.id !== scheduleId)
      };
      pushStateImmediately(nextState);
      return nextState;
    });
  };

  const handleToggleDividendScheduleActive = (scheduleId: string) => {
    setState(prev => {
      const nextState: AppState = {
        ...prev,
        dividendSchedules: (prev.dividendSchedules || []).map(s =>
          s.id === scheduleId ? { ...s, isActive: !s.isActive } : s
        )
      };
      pushStateImmediately(nextState);
      return nextState;
    });
  };

  const handleRunDividendScheduleNow = (scheduleId: string): { executed: boolean; totalPaid: number } => {
    let result = { executed: false, totalPaid: 0 };
    hapticTransactionComplete();
    setState(prev => {
      const { nextState, executedCount, totalPaid } = applyDividendScheduleExecution(
        prev,
        [scheduleId],
        'manual'
      );
      if (executedCount > 0) {
        result = { executed: true, totalPaid };
        pushStateImmediately(nextState);
        return nextState;
      }
      return prev;
    });
    return result;
  };

  // ----------------------------------------------------
  // STOCK MANAGEMENT ACTIONS
  // ----------------------------------------------------
  const handleUpdateRawStock = (name: string, deltaWeight: number, deltaItems: number) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        rawStock: prev.rawStock.map(rs =>
          rs.name === name
            ? {
                ...rs,
                weight: (rs.weight || 0) + deltaWeight,
                items: (rs.items || 0) + deltaItems
              }
            : rs
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleResetRawStock = (name: string) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        rawStock: prev.rawStock.map(rs =>
          rs.name === name ? { ...rs, weight: 0, items: 0, initialWeight: 0, initialItems: 0 } : rs
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleAddRawStock = (newItem: RawStockItem) => {
    setState(prev => {
      const currentList = prev.rawStock || [];
      const trimmedName = newItem.name.trim();
      const existingIdx = currentList.findIndex(
        rs => rs.name.trim().toLowerCase() === trimmedName.toLowerCase()
      );
      let updatedRawStock: RawStockItem[];

      const incomingWeight = newItem.initialWeight !== undefined ? newItem.initialWeight : (newItem.weight || 0);
      const incomingItems = newItem.initialQuantity !== undefined ? newItem.initialQuantity : (newItem.items || newItem.quantity || 0);

      if (existingIdx >= 0) {
        // If material with this name already exists, increase its initial & current stock quantities and update supplier
        updatedRawStock = currentList.map((rs, idx) =>
          idx === existingIdx
            ? {
                ...rs,
                initialWeight: Math.max(0, (rs.initialWeight || 0) + Math.max(0, incomingWeight)),
                weight: Math.max(0, (rs.weight !== undefined ? rs.weight : (rs.initialWeight || 0)) + incomingWeight),
                initialQuantity: Math.max(0, (rs.initialQuantity || 0) + Math.max(0, incomingItems)),
                quantity: Math.max(0, (rs.quantity !== undefined ? rs.quantity : (rs.initialQuantity || 0)) + incomingItems),
                initialItems: Math.max(0, (rs.initialItems || 0) + Math.max(0, incomingItems)),
                items: Math.max(0, (rs.items !== undefined ? rs.items : (rs.initialItems || 0)) + incomingItems),
                category: newItem.category || rs.category || 'Raw Material',
                supplier: newItem.supplier || rs.supplier,
                supplierAssociation: newItem.supplierAssociation || newItem.supplier || rs.supplierAssociation,
                lowStockThreshold: newItem.lowStockThreshold || rs.lowStockThreshold,
                reorderLevel: newItem.reorderLevel || rs.reorderLevel,
                unit: newItem.unit || rs.unit || (incomingWeight > 0 ? 'kg' : 'pcs'),
                lastUpdated: new Date().toISOString().split('T')[0]
              }
            : rs
        );
      } else {
        const preparedItem: RawStockItem = {
          ...newItem,
          id: newItem.id || `rs_${Date.now()}`,
          name: trimmedName,
          category: newItem.category || 'Raw Material',
          initialWeight: incomingWeight,
          weight: incomingWeight,
          initialQuantity: incomingItems,
          quantity: incomingItems,
          initialItems: incomingItems,
          items: incomingItems,
          unit: newItem.unit || (incomingWeight > 0 ? 'kg' : 'pcs'),
          supplier: newItem.supplier || undefined,
          supplierAssociation: newItem.supplierAssociation || newItem.supplier || undefined,
          lowStockThreshold: newItem.lowStockThreshold,
          reorderLevel: newItem.reorderLevel,
          lastUpdated: newItem.lastUpdated || new Date().toISOString().split('T')[0]
        };
        updatedRawStock = [...currentList, preparedItem];
      }

      const newState: AppState = {
        ...prev,
        rawStock: updatedRawStock
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  // ----------------------------------------------------
  // PRODUCTION PROJECT COSTING ACTIONS
  // ----------------------------------------------------
  const handleSaveProductionProject = (project: ProductionProjectCostEstimate) => {
    setState(prev => {
      const list = prev.productionProjects || [];
      const exists = list.some(p => p.id === project.id);
      const updated = exists
        ? list.map(p => (p.id === project.id ? { ...project, updatedAt: todayISO() } : p))
        : [{ ...project, createdAt: todayISO(), updatedAt: todayISO() }, ...list];
      const newState: AppState = { ...prev, productionProjects: updated };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteProductionProject = (id: string) => {
    setState(prev => {
      const list = prev.productionProjects || [];
      const updated = list.filter(p => p.id !== id);
      const newState: AppState = { ...prev, productionProjects: updated };
      pushStateImmediately(newState);
      return newState;
    });
  };

  // ----------------------------------------------------
  // PRODUCT RETURNS ACTIONS
  // ----------------------------------------------------
  const handleLogReturn = (entryData: Omit<ProductReturn, 'id' | 'status'>): boolean => {
    const trimmedReason = String(entryData?.reason ?? '').trim();
    if (!trimmedReason) {
      return false;
    }

    hapticTransactionComplete();
    const qtyVal = Math.max(1, Number(entryData.qty ?? entryData.quantity ?? 1) || 1);
    const productLabel = (entryData.productName || entryData.product || 'Product').trim();
    const estProcessingRaw = Number(entryData.estimatedProcessingCost ?? 0);
    const estProcessingCost =
      Number.isFinite(estProcessingRaw) && estProcessingRaw > 0
        ? Math.round(estProcessingRaw * 100) / 100
        : undefined;
    const newReturn: ProductReturn = {
      ...entryData,
      id: generateId('ret'),
      productName: productLabel,
      qty: qtyVal,
      factory: (entryData.factory || 'Walk-in Customer').trim(),
      reason: trimmedReason,
      estimatedProcessingCost: estProcessingCost,
      loggedAt: new Date().toISOString(),
      status: 'pending'
    };
    setState(prev => {
      const newState: AppState = {
        ...prev,
        productReturns: [newReturn, ...prev.productReturns]
      };
      pushStateImmediately(newState);
      return newState;
    });
    return true;
  };

  const handleResolveReturn = (
    id: string,
    resolution: 'reworked' | 'scrapped',
    notes?: string,
    extra?: {
      reworkCost?: number;
      logReworkExpense?: boolean;
      logScrapRecovery?: boolean;
      scrapBuyerName?: string;
      scrapWeightKg?: number;
      scrapRatePerKg?: number;
      scrapAmount?: number;
    }
  ) => {
    hapticTransactionComplete();
    setState(prev => {
      const target = prev.productReturns.find(r => r.id === id);
      if (!target) return prev;

      const returnQty = Number(target.qty ?? target.quantity ?? 0) || 0;
      const targetName = target.productName || target.product || '';
      const wasReworked = target.status === 'resolved' && target.resolution === 'reworked';

      let updatedProducts = prev.products;
      if (target.status === 'pending' && resolution === 'reworked' && returnQty > 0) {
        updatedProducts = prev.products.map(p =>
          p.name === targetName ? { ...p, stock: (p.stock || 0) + returnQty } : p
        );
      } else if (wasReworked && resolution === 'scrapped' && returnQty > 0) {
        updatedProducts = prev.products.map(p =>
          p.name === targetName ? { ...p, stock: Math.max(0, (p.stock || 0) - returnQty) } : p
        );
      }

      const reworkCostVal = extra?.reworkCost && extra.reworkCost > 0 ? extra.reworkCost : target.reworkCost;
      let updatedExpenses = prev.expenses;
      let updatedCategories = prev.expenseCategories;
      if (extra?.logReworkExpense && extra.reworkCost && extra.reworkCost > 0) {
        const reworkExpense: Expense = {
          id: generateId('exp'),
          date: todayISO(),
          time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          desc: `Rework Cost: ${targetName} (${returnQty} pcs · ${target.factory || 'Customer'})${notes ? ` — ${notes}` : ''}`,
          category: 'Repair/Rework',
          amount: extra.reworkCost,
          method: 'Cash',
          paidTo: 'Workshop Rework',
          detail: `Return #${id.slice(-6)}`
        };
        updatedExpenses = [reworkExpense, ...prev.expenses];
        if (!updatedCategories.includes('Repair/Rework')) {
          updatedCategories = [...updatedCategories, 'Repair/Rework'];
        }
      }

      let updatedScrapBuyers = prev.scrapBuyers;
      if (
        resolution === 'scrapped' &&
        extra?.logScrapRecovery &&
        extra.scrapBuyerName &&
        extra.scrapAmount &&
        extra.scrapAmount > 0
      ) {
        const newScrapEntry: ScrapEntry = {
          id: generateId('scrap'),
          date: todayISO(),
          time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          desc: `Scrapped Return: ${targetName} (${returnQty} pcs · ${target.factory || 'Customer'})${notes ? ` — ${notes}` : ''}`,
          itemName: targetName || 'Defective / Rejected Rods',
          weight: extra.scrapWeightKg && extra.scrapWeightKg > 0 ? extra.scrapWeightKg : undefined,
          rate: extra.scrapRatePerKg && extra.scrapRatePerKg > 0 ? extra.scrapRatePerKg : undefined,
          debit: Math.round(extra.scrapAmount * 100) / 100,
          credit: 0,
          detail: `Return #${id.slice(-6)}`,
          returnId: id
        };
        updatedScrapBuyers = prev.scrapBuyers.map(b =>
          b.name === extra.scrapBuyerName ? { ...b, entries: [...b.entries, newScrapEntry] } : b
        );
      }

      const newState: AppState = {
        ...prev,
        products: updatedProducts,
        expenses: updatedExpenses,
        expenseCategories: updatedCategories,
        scrapBuyers: updatedScrapBuyers,
        productReturns: prev.productReturns.map(r =>
          r.id === id
            ? {
                ...r,
                status: 'resolved',
                resolution,
                resolutionNotes: notes,
                resolvedAt: new Date().toISOString(),
                reworkCost: reworkCostVal
              }
            : r
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleReopenReturn = (id: string) => {
    setState(prev => {
      const target = prev.productReturns.find(r => r.id === id);
      if (!target || target.status === 'pending') return prev;
      const returnQty = Number(target.qty ?? target.quantity ?? 0) || 0;
      const targetName = target.productName || target.product || '';
      const updatedProducts =
        target.resolution === 'reworked' && returnQty > 0
          ? prev.products.map(p =>
              p.name === targetName ? { ...p, stock: Math.max(0, (p.stock || 0) - returnQty) } : p
            )
          : prev.products;

      const newState: AppState = {
        ...prev,
        products: updatedProducts,
        productReturns: prev.productReturns.map(r =>
          r.id === id
            ? {
                ...r,
                status: 'pending',
                resolution: undefined,
                resolutionNotes: undefined,
                resolvedAt: undefined
              }
            : r
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteReturn = (id: string) => {
    const ret = (state.productReturns || []).find(r => r.id === id);
    if (!ret) return;
    const prodName = ret.productName || ret.product || 'Product';
    const retQty = ret.qty ?? ret.quantity ?? 1;

    const binItem = buildRecycleBinItem({
      itemType: 'product_return',
      originalId: id,
      title: `Return: ${prodName} (${retQty} pcs)`,
      subtitle: `${ret.factory || 'Customer'} • ${ret.date}${ret.reason ? ` • ${ret.reason}` : ''}`,
      payload: ret
    });

    setState(prev => {
      const updatedProducts =
        ret.status === 'resolved' && ret.resolution === 'reworked' && retQty > 0
          ? prev.products.map(p =>
              p.name === prodName ? { ...p, stock: Math.max(0, (p.stock || 0) - retQty) } : p
            )
          : prev.products;
      const newState: AppState = {
        ...prev,
        products: updatedProducts,
        productReturns: prev.productReturns.filter(r => r.id !== id),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, 'Product return moved to Recycle Bin');
  };

  // ----------------------------------------------------
  // OVERHEAD EXPENSES ACTIONS
  // ----------------------------------------------------
  const handleAddExpense = (expenseData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        expenses: [{ ...expenseData, id: generateId('exp') }, ...prev.expenses]
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleUpdateExpense = (expenseId: string, updatedData: any) => {
    hapticTransactionComplete();
    setState(prev => {
      const newState: AppState = {
        ...prev,
        expenses: prev.expenses.map(e =>
          e.id === expenseId
            ? {
                ...e,
                ...updatedData,
                amount: typeof updatedData.amount === 'number' && updatedData.amount > 0
                  ? updatedData.amount
                  : updatedData.debit || updatedData.credit || e.amount
              }
            : e
        )
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteExpense = (id: string) => {
    const exp = (state.expenses || []).find(e => e.id === id);
    if (!exp) return;

    const binItem = buildRecycleBinItem({
      itemType: 'expense',
      originalId: id,
      title: `Expense: ${exp.desc || exp.category}`,
      subtitle: `${exp.category} • PKR ${fmt(exp.amount)}`,
      amount: exp.amount,
      payload: exp
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        expenses: prev.expenses.filter(e => e.id !== id),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, `Expense moved to Recycle Bin`);
  };

  const handleBulkDeleteExpenses = (ids: string[]) => {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const targets = (state.expenses || []).filter(e => idSet.has(e.id));
    if (targets.length === 0) return;

    const binItems = targets.map(exp =>
      buildRecycleBinItem({
        itemType: 'expense',
        originalId: exp.id,
        title: `Expense: ${exp.desc || exp.category}`,
        subtitle: `${exp.category} • PKR ${fmt(exp.amount)}`,
        amount: exp.amount,
        payload: exp
      })
    );

    setState(prev => {
      const newState: AppState = {
        ...prev,
        expenses: prev.expenses.filter(e => !idSet.has(e.id)),
        recycleBin: [...binItems, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    if (binItems[0]) {
      triggerUndoToast(binItems[0], `${targets.length} expense${targets.length > 1 ? 's' : ''} moved to Recycle Bin`);
    }
  };

  const handleAddCategory = (category: string) => {
    setState(prev => ({
      ...prev,
      expenseCategories: Array.from(new Set([...prev.expenseCategories, category]))
    }));
  };

  // ----------------------------------------------------
  // INQUIRIES & NOTIFICATIONS ACTIONS
  // ----------------------------------------------------
  const handleAddInquiry = (inquiryData: any) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        inquiries: [{ ...inquiryData, id: generateId('inq'), resolved: false }, ...prev.inquiries]
      };
      pushStateImmediately(newState);
      return newState;
    });
    notifyInquiryEvent(inquiryData).catch(() => {});
  };

  const handleResolveInquiry = (id: string) => {
    setState(prev => {
      const newState: AppState = {
        ...prev,
        inquiries: prev.inquiries.map(i => (i.id === id ? { ...i, resolved: true } : i))
      };
      pushStateImmediately(newState);
      return newState;
    });
  };

  const handleDeleteInquiry = (id: string) => {
    const inq = (state.inquiries || []).find(i => i.id === id);
    if (!inq) return;

    const binItem = buildRecycleBinItem({
      itemType: 'inquiry',
      originalId: id,
      title: `Inquiry: ${inq.party}`,
      subtitle: inq.detail,
      payload: inq
    });

    setState(prev => {
      const newState: AppState = {
        ...prev,
        inquiries: prev.inquiries.filter(i => i.id !== id),
        recycleBin: [binItem, ...(prev.recycleBin || [])]
      };
      pushStateImmediately(newState);
      return newState;
    });

    triggerUndoToast(binItem, `Inquiry moved to Recycle Bin`);
  };

  // ----------------------------------------------------
  // VISUAL SETTINGS & BRANDING
  // ----------------------------------------------------
  const handleUpdateVisualSettings = (settings: Partial<VisualSettings>) => {
    setState(prev => {
      const next = {
        ...prev,
        visualSettings: { ...prev.visualSettings, ...settings }
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        localStorage.setItem('falcon_erp_state_version', String(Date.now()));
      } catch (e) {
        console.error('Error saving visual settings:', e);
      }
      pushStateImmediately(next);
      return next;
    });
  };

  const handleUpdateBranding = (companyName: string, companyTagline: string) => {
    setState(prev => {
      const next = {
        ...prev,
        companyName,
        companyTagline,
        exportCompanyName: companyName
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        localStorage.setItem('falcon_erp_state_version', String(Date.now()));
      } catch (e) {
        console.error('Error saving branding settings:', e);
      }
      pushStateImmediately(next);
      return next;
    });
  };

  const handleUpdateSignatures = (
    signatureUrl: string | undefined,
    stampUrl: string | undefined
  ) => {
    saveSignatureAssets(signatureUrl, stampUrl);
    setState(prev => {
      const next: AppState = {
        ...prev,
        signatureUrl,
        stampUrl
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        localStorage.setItem('falcon_erp_state_version', String(Date.now()));
      } catch (e) {
        console.error('Error saving signature assets:', e);
      }
      pushStateImmediately(next);
      return next;
    });
  };

  const handleRestoreState = (restored: AppState) => {
    const normalizedProducts = Array.isArray(restored.products) ? restored.products : INITIAL_STATE.products;
    const normalizedWorkers =
      Array.isArray(restored.workers) && restored.workers.length > 0
        ? restored.workers
        : Array.isArray(restored.labourWorkers)
        ? restored.labourWorkers
        : INITIAL_STATE.labourWorkers;
    const rawReturns =
      Array.isArray(restored.productReturns) && restored.productReturns.length > 0
        ? restored.productReturns
        : Array.isArray(restored.returns)
        ? restored.returns
        : INITIAL_STATE.productReturns;
    const normalizedReturns = rawReturns.map(r => ({
      ...r,
      reason: String(r?.reason ?? '').trim() || 'Customer Return'
    }));

    const normalized: AppState = {
      ...INITIAL_STATE,
      ...restored,
      products: normalizedProducts,
      items: Array.isArray(restored.items) && restored.items.length > 0 ? restored.items : INITIAL_STATE.items,
      factories: Array.isArray(restored.factories) ? restored.factories : INITIAL_STATE.factories,
      customerLedgers: restored.customerLedgers ?? INITIAL_STATE.customerLedgers,
      painters: Array.isArray(restored.painters) ? restored.painters : INITIAL_STATE.painters,
      rawSuppliers: Array.isArray(restored.rawSuppliers) ? restored.rawSuppliers : INITIAL_STATE.rawSuppliers,
      labourWorkers: normalizedWorkers,
      workers: normalizedWorkers,
      scrapBuyers: Array.isArray(restored.scrapBuyers) ? restored.scrapBuyers : INITIAL_STATE.scrapBuyers,
      withdrawals: Array.isArray(restored.withdrawals) ? restored.withdrawals : INITIAL_STATE.withdrawals,
      customLedgersList: Array.isArray(restored.customLedgersList) ? restored.customLedgersList : INITIAL_STATE.customLedgersList,
      returns: normalizedReturns,
      productReturns: normalizedReturns,
      expenses: Array.isArray(restored.expenses) ? restored.expenses : INITIAL_STATE.expenses,
      transactions: Array.isArray(restored.transactions) ? restored.transactions : INITIAL_STATE.transactions,
      customerPayments: Array.isArray(restored.customerPayments) ? restored.customerPayments : INITIAL_STATE.customerPayments,
      rawStock: Array.isArray(restored.rawStock) ? restored.rawStock : INITIAL_STATE.rawStock,
      inquiries: Array.isArray(restored.inquiries) ? restored.inquiries : INITIAL_STATE.inquiries,
      cart: Array.isArray(restored.cart) ? restored.cart : [],
      recycleBin: Array.isArray(restored.recycleBin) ? restored.recycleBin : [],
      chequeStatusLogs: Array.isArray(restored.chequeStatusLogs) ? restored.chequeStatusLogs : [],
      investors: Array.isArray(restored.investors) ? restored.investors : INITIAL_STATE.investors || [],
      investments: Array.isArray(restored.investments) ? restored.investments : INITIAL_STATE.investments || [],
      dividendSchedules: Array.isArray(restored.dividendSchedules) ? restored.dividendSchedules : INITIAL_STATE.dividendSchedules || [],
      batchNotes: restored.batchNotes && typeof restored.batchNotes === 'object' ? restored.batchNotes : {},
      visualSettings: {
        ...INITIAL_STATE.visualSettings,
        ...(restored.visualSettings || {})
      }
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      localStorage.setItem('falcon_erp_state_version', String(Date.now()));
    } catch (err) {
      console.warn('Could not persist restored state synchronously to localStorage:', err);
    }

    saveSignatureAssets(normalized.signatureUrl, normalized.stampUrl);
    setState(normalized);
    pushStateImmediately(normalized).catch(() => {});
  };

  const handleOpenPrinterConfig = () => {
    setActiveView('printer');
    setPrinterTabTrigger(prev => prev + 1);
    setTimeout(() => {
      const el =
        document.getElementById('section-printer') ||
        document.getElementById('settings-printer-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  const activeInquiryCount = (state.inquiries || []).filter(i => !i.resolved).length;
  const chequeAlertCount = useMemo(() => {
    const list = extractAllCheques(state);
    return list.filter(c => c.status === 'overdue' || c.status === 'bounced').length;
  }, [state]);

  // ----------------------------------------------------
  // LOCK SCREEN CHECK
  // ----------------------------------------------------
  if (isLocked) {
    return (
      <>
        {showOpeningSplash && (
          <AppOpeningSplash
            onComplete={() => setShowOpeningSplash(false)}
            companyName={state.companyName}
            companyTagline={state.companyTagline}
            language={state.language}
          />
        )}
        <LockScreen
          pin={state.pin || '321'}
          recoveryAnswer={state.recoveryAnswer || 'Umar'}
          language={state.language}
          companyName={state.companyName}
          companyTagline={state.companyTagline}
          visualSettings={state.visualSettings}
          syncState={syncState}
          pendingQueueCount={pendingQueueCount}
          activeAlertCount={activeInquiryCount + chequeAlertCount}
          onToggleLanguage={(lang: AppLanguage) => setState(prev => ({ ...prev, language: lang }))}
          onUnlock={() => {
            setIsLocked(false);
            lastActiveTimestampRef.current = Date.now();
            try {
              sessionStorage.setItem('falcon_last_active_time', String(Date.now()));
            } catch {}
            // Seamlessly trigger auto-sync upon unlocking
            workspaceSync.autoSyncNow().catch(() => {});
          }}
          onUpdatePin={newPin => setState(prev => ({ ...prev, pin: newPin }))}
          onUpdateVisualSettings={handleUpdateVisualSettings}
        />
        <OfflineIndicator
          isOnline={isOnline}
          syncState={syncState}
          pendingQueueCount={pendingQueueCount}
          lastSyncTime={lastSyncTime}
          language={state.language}
          appState={state}
          onForceSyncNow={() => {
            forceSyncNow();
            workspaceSync.autoSyncNow().catch(() => {});
          }}
        />
      </>
    );
  }

  const effectiveBgStyle =
    state.visualSettings.backgroundStyle ||
    (state.visualSettings.showBlueprintGrid === false ? 'clean_matte' : 'blueprint');
  const bgIntensityOpacity =
    state.visualSettings.backgroundIntensity === 'subtle'
      ? 'opacity-45'
      : state.visualSettings.backgroundIntensity === 'vivid'
      ? 'opacity-100'
      : 'opacity-80';

  return (
    <div
      className={`h-screen h-[100dvh] max-h-screen flex flex-col bg-[var(--canvas)] text-[var(--text)] transition-colors duration-200 overflow-hidden relative ${
        effectiveBgStyle === 'blueprint' && state.visualSettings.showBlueprintGrid ? 'blueprint-bg' : ''
      }`}
    >
      {/* Configurable App Background Ambience Layer */}
      {effectiveBgStyle === 'blueprint' && state.visualSettings.showBlueprintGrid && (
        <div
          className={`fixed inset-0 pointer-events-none z-0 blueprint-grid-overlay animate-in fade-in duration-300 ${bgIntensityOpacity}`}
          style={{
            '--grid-minor': `${state.visualSettings.blueprintGridScale || 20}px`,
            '--grid-major': `${(state.visualSettings.blueprintGridScale || 20) * 5}px`
          } as React.CSSProperties}
          aria-hidden="true"
        />
      )}
      {effectiveBgStyle === 'steel_mesh' && (
        <div
          className={`fixed inset-0 pointer-events-none z-0 bg-overlay-steel animate-in fade-in duration-300 ${bgIntensityOpacity}`}
          aria-hidden="true"
        />
      )}
      {effectiveBgStyle === 'radial_glow' && (
        <div
          className={`fixed inset-0 pointer-events-none z-0 bg-overlay-gradient animate-in fade-in duration-300 ${bgIntensityOpacity}`}
          aria-hidden="true"
        />
      )}
      {effectiveBgStyle === 'clean_matte' && (
        <div
          className={`fixed inset-0 pointer-events-none z-0 bg-style-clean-matte ${bgIntensityOpacity}`}
          aria-hidden="true"
        />
      )}

      {/* Blueprint Grid Numeric Coordinate Rulers & Floating Quick-Toggle HUD */}
      <BlueprintRulerOverlay
        gridScale={state.visualSettings.blueprintGridScale || 20}
        showGrid={effectiveBgStyle === 'blueprint' && !!state.visualSettings.showBlueprintGrid}
        theme={state.visualSettings.theme === 'light' ? 'light' : 'dark'}
        onToggleGrid={() => {
          const nextShow = !(effectiveBgStyle === 'blueprint' && state.visualSettings.showBlueprintGrid);
          handleUpdateVisualSettings({
            showBlueprintGrid: nextShow,
            backgroundStyle: nextShow ? 'blueprint' : 'clean_matte'
          });
        }}
      />

      {/* Top Navigation Bar */}
      <TopBar
        theme={state.visualSettings.theme === 'light' ? 'light' : 'dark'}
        language={state.language}
        companyName={state.companyName}
        companyTagline={state.companyTagline}
        notificationCount={activeInquiryCount}
        syncState={syncState}
        pendingQueueCount={pendingQueueCount}
        workspaceStatus={workspaceSync.workspaceStatus}
        workspaceBadgeText={workspaceSync.statusBadgeText}
        workspaceTooltip={workspaceSync.statusBadgeTooltip}
        sheetsConnected={workspaceSync.sheetsConnected}
        driveConnected={workspaceSync.driveConnected}
        isSyncingWorkspace={workspaceSync.isSyncingSheets || workspaceSync.isUploadingDrive}
        isAutoAuthenticating={workspaceSync.isAutoAuthenticating}
        showBlueprintGrid={!!state.visualSettings.showBlueprintGrid}
        onToggleBlueprintGrid={() =>
          handleUpdateVisualSettings({ showBlueprintGrid: !state.visualSettings.showBlueprintGrid })
        }
        onOpenWorkspaceModal={() => setIsWorkspaceModalOpen(true)}
        onOpenSyncModal={() => setIsSyncModalOpen(true)}
        onToggleTheme={() => {
          const next = state.visualSettings.theme === 'dark' ? 'light' : 'dark';
          handleUpdateVisualSettings({ theme: next });
        }}
        onToggleLanguage={(lang: AppLanguage) => setState(prev => ({ ...prev, language: lang }))}
        onOpenSearch={() => setIsSearchModalOpen(true)}
        onOpenVoice={() => setIsVoiceModalOpen(true)}
        onOpenNotifications={() => setActiveView('notifications')}
        onRefreshOverview={() => setActiveView('overview')}
        onLock={() => setIsLocked(true)}
        onToggleMenu={() => setIsSidebarOpen(prev => !prev)}
        onOpenPrinterConfig={handleOpenPrinterConfig}
        isPrinterConfigActive={activeView === 'printer'}
        recycleBinCount={state.recycleBin?.length || 0}
        onOpenRecycleBin={() => setIsRecycleBinOpen(true)}
        onOpenGmailVault={() => setIsGmailVaultOpen(true)}
        onOpenSettings={() => {
          setSettingsInitialTab('all');
          setActiveView('settings');
        }}
        isSettingsActive={activeView === 'settings' || activeView === 'visual_studio' || activeView === 'visualstudio'}
      />

      {/* Mobile Permissions & Push Notifications Ambient Status Bar */}
      <MobilePermissionsBanner
        language={state.language}
        onOpenNotifications={() => setActiveView('notifications')}
        onOpenSettings={() => setActiveView('settings')}
      />

      {/* Main App Layout */}
      <div className="flex-1 flex overflow-hidden relative min-h-0 min-w-0 max-w-full">
        {/* Collapsible Industrial Sidebar */}
        <Sidebar
          currentView={activeView}
          activeCat={activeCategory}
          language={state.language}
          companyName={state.companyName}
          companyTagline={state.companyTagline}
          notificationCount={activeInquiryCount}
          chequeAlertCount={chequeAlertCount}
          investorsCount={(state.investors || []).length}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          onOpenGateReceipts={() => setIsUnifiedGateReceiptsOpen(true)}
          recycleBinCount={state.recycleBin?.length || 0}
          onOpenRecycleBin={() => setIsRecycleBinOpen(true)}
          onOpenGmailVault={() => setIsGmailVaultOpen(true)}
          onSelectView={view => {
            setActiveView(view);
            setIsSidebarOpen(false);
          }}
          onSelectCategory={cat => {
            setActiveCategory(cat);
            setActiveView('products');
            setIsSidebarOpen(false);
          }}
          onOpenAbout={() => setActiveView('settings')}
        />

        {/* Viewport Content Area with Native Pull-To-Refresh */}
        <main
          ref={mainScrollRef}
          onTouchStart={activeView === 'overview' ? handleTouchStart : undefined}
          onTouchMove={activeView === 'overview' ? handleTouchMove : undefined}
          onTouchEnd={activeView === 'overview' ? handleTouchEnd : undefined}
          onMouseDown={activeView === 'overview' ? handleMouseDown : undefined}
          onMouseMove={activeView === 'overview' ? handleMouseMove : undefined}
          onMouseUp={activeView === 'overview' ? handleMouseUp : undefined}
          className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 lg:p-6 pb-36 sm:pb-24 pb-safe relative select-text min-h-0 min-w-0 max-w-full touch-pan-y"
          style={{ WebkitOverflowScrolling: 'touch', overscrollBehaviorY: 'contain' }}
        >
          {/* Pull-To-Refresh Animated Indicator */}
          <div
            style={{
              height: pullDistance > 0 ? `${pullDistance}px` : 0,
              opacity: pullDistance > 8 ? Math.min(1, pullDistance / 35) : 0
            }}
            className="overflow-hidden transition-[height,opacity] duration-150 flex items-center justify-center pointer-events-none mb-1"
          >
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--panel-raised)] border border-[var(--steel-line)] shadow-md text-xs font-mono">
              {isPullRefreshing ? (
                pullSuccess ? (
                  <>
                    <Check size={14} className="text-emerald-400" />
                    <span className="text-emerald-400 font-bold">
                      {state.language === 'ur' ? 'اوورویو تازہ ہو گیا!' : 'Overview Updated!'}
                    </span>
                  </>
                ) : (
                  <>
                    <RefreshCw size={14} className="text-[var(--yellow)] animate-spin" />
                    <span className="text-[var(--yellow)] font-semibold">
                      {state.language === 'ur' ? 'اوورویو تازہ ہو رہا ہے…' : 'Updating Overview…'}
                    </span>
                  </>
                )
              ) : (
                <>
                  <ArrowDown
                    size={14}
                    className={`transition-transform duration-200 ${
                      pullDistance >= 50 ? 'rotate-180 text-[var(--yellow)]' : 'text-[var(--text-dim)]'
                    }`}
                  />
                  <span className={pullDistance >= 50 ? 'text-[var(--yellow)] font-bold' : 'text-[var(--text-dim)]'}>
                    {pullDistance >= 50
                      ? state.language === 'ur'
                        ? 'تازہ کرنے کے لیے چھوڑیں'
                        : 'Release to update overview'
                      : state.language === 'ur'
                      ? 'اوورویو تازہ کرنے کے لیے نیچے کھینچیں'
                      : 'Pull down to update overview'}
                  </span>
                </>
              )}
            </div>
          </div>

          {activeView === 'overview' && (
            <OverviewView
              state={state}
              language={state.language}
              onNavigate={view => setActiveView(view)}
              onOpenCustomerLedger={(factoryName: string) => {
                setSelectedLedgerFactory(factoryName);
                setActiveView('factories');
              }}
              onUpdateState={setState}
              onLogReturn={handleLogReturn}
              onConfigureQuickActions={() => {
                setSettingsInitialTab('quick_actions');
                setActiveView('settings');
              }}
              onOpenTaxReportModal={() => setIsTaxGstModalOpen(true)}
            />
          )}

          {(activeView === 'products' || activeView === 'sales') && (
            <div className="flex flex-col lg:flex-row gap-4 items-start">
              <div className="flex-1 w-full min-w-0">
                <ProductsView
                  products={state.products}
                  activeCat={activeCategory}
                  language={state.language}
                  rawMaterialNames={state.rawItemNames || []}
                  rawStock={state.rawStock || []}
                  rawSuppliers={state.rawSuppliers || []}
                  cart={state.cart}
                  nextTxnId={state.nextTxnId}
                  productColors={state.productColours || []}
                  productSizes={state.productSizes || []}
                  productWeights={state.productWeights || []}
                  onSelectCategory={setActiveCategory}
                  onAddToCart={handleAddToCart}
                  onUpdateCartQty={handleUpdateCartQty}
                  onScrollToCart={() => {
                    document.getElementById('cart-panel-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  onSaveProduct={handleSaveProduct}
                  onDeleteProduct={handleDeleteProduct}
                />
              </div>
              <CartPanel
                cart={state.cart}
                factories={state.factories}
                products={state.products}
                accessoryItems={state.items || []}
                rawStock={state.rawStock}
                rawSuppliers={state.rawSuppliers}
                transactions={state.transactions}
                customerLedgers={state.customerLedgers}
                nextTxnId={state.nextTxnId}
                language={state.language}
                onAddToCart={handleAddToCart}
                onUpdateQty={handleUpdateCartQty}
                onSetQty={handleSetCartQty}
                onUpdateLinePrice={handleUpdateCartPrice}
                onRemoveLine={handleRemoveCartLine}
                onReplaceCart={handleReplaceCart}
                onClearCart={handleClearCart}
                onCheckoutUnpaid={handleCheckoutUnpaid}
                onScrollToProducts={() => {
                  mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
              {/* Mobile Quick Cart Jump Floating Pill */}
              {state.cart.length > 0 && (
                <div className="lg:hidden fixed bottom-6 left-1/2 -translate-x-1/2 z-30">
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById('cart-panel-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[var(--yellow)] text-black font-bold text-xs shadow-2xl border-2 border-black/20 active:scale-95 transition cursor-pointer"
                  >
                    <ShoppingCart size={14} />
                    <span>
                      Order #{state.nextTxnId} ({state.cart.reduce((s, l) => s + l.qty, 0)} items)
                    </span>
                    <ArrowDown size={13} />
                  </button>
                </div>
              )}
            </div>
          )}

          {activeView === 'transactions' && (
            <TransactionsView
              transactions={state.transactions}
              factories={state.factories}
              rawSuppliers={state.rawSuppliers}
              customerPayments={state.customerPayments}
              rawStock={state.rawStock}
              products={state.products}
              expenses={state.expenses}
              productionProjects={state.productionProjects || []}
              language={state.language}
              companyName={state.companyName}
              onConfirmOrder={handleConfirmOrder}
              onRecordPayment={handleRecordPayment}
              onAttachGatePass={handleAttachGatePass}
              onNilOrder={handleNilOrder}
              onDeleteTransaction={handleDeleteTransaction}
              onBookNewOrder={() => setActiveView('products')}
              onOpenTaxReportModal={() => setIsTaxGstModalOpen(true)}
            />
          )}

          {activeView === 'factories' && (
            <FactoriesView
              factories={state.factories}
              customerLedgers={state.customerLedgers}
              customLedgersList={state.customLedgersList || []}
              transactions={state.transactions}
              customerPayments={state.customerPayments}
              rawStock={state.rawStock}
              products={state.products}
              language={state.language}
              companyName={state.companyName}
              selectedLedgerFactory={selectedLedgerFactory}
              onSelectLedgerFactory={setSelectedLedgerFactory}
              onSaveFactory={handleSaveFactory}
              onDeleteFactory={handleDeleteFactory}
              onAddLedgerEntry={handleAddLedgerEntry}
              onDeleteLedgerEntry={handleDeleteLedgerEntry}
              onUpdateLedgerEntry={handleUpdateLedgerEntry}
              onAddCustomLedger={handleAddCustomLedger}
              onOpenCustomLedgerDetail={cl => setSelectedCustomLedger(cl)}
              onAddRawStock={handleAddRawStock}
              onAdjustProductStock={handleAdjustProductStock}
            />
          )}

          {(activeView === 'paint_ledger' || activeView === 'paint') && (
            <PaintLedgerView
              painters={state.painters}
              language={state.language}
              companyName={state.companyName}
              onSavePainter={handleSavePainter}
              onDeletePainter={handleDeletePainter}
              onAddPaintEntry={handleAddPaintEntry}
              onDeletePaintEntry={handleDeletePaintEntry}
              onUpdatePaintEntry={handleUpdatePaintEntry}
              onToggleChequeStatus={handleToggleChequeStatus}
            />
          )}

          {(activeView === 'raw_material' || activeView === 'rawmaterial') && (
            <RawMaterialView
              suppliers={state.rawSuppliers}
              rawStock={state.rawStock}
              products={state.products}
              productionProjects={state.productionProjects || []}
              factories={state.factories}
              customLedgers={state.customLedgersList}
              workers={state.workers || state.labourWorkers || []}
              transactions={state.transactions}
              language={state.language}
              companyName={state.companyName}
              rawItemNames={state.rawStock.map(r => r.name)}
              onSaveSupplier={handleSaveSupplier}
              onDeleteSupplier={handleDeleteSupplier}
              onAddRawEntry={handleAddRawEntry}
              onDeleteRawEntry={handleDeleteRawEntry}
              onUpdateRawEntry={handleUpdateRawEntry}
              onAttachGatePass={handleAttachRawGatePass}
              onAddRawStock={handleAddRawStock}
              onAdjustProductStock={handleAdjustProductStock}
              onSaveProject={handleSaveProductionProject}
              onDeleteProject={handleDeleteProductionProject}
              onNavigate={setActiveView}
            />
          )}

          {(activeView === 'labour_ledger' || activeView === 'labourledger') && (
            <LabourLedgerView
              workers={state.workers}
              products={state.products}
              transactions={state.transactions}
              productionProjects={state.productionProjects}
              language={state.language}
              companyName={state.companyName}
              onSaveWorker={handleSaveWorker}
              onDeleteWorker={handleDeleteWorker}
              onAddLabourEntry={handleAddLabourEntry}
              onDeleteLabourEntry={handleDeleteLabourEntry}
              onUpdateLabourEntry={handleUpdateLabourEntry}
              onBulkAttendance={handleBulkAttendance}
            />
          )}

          {activeView === 'scrapledger' && (
            <ScrapLedgerView
              buyers={state.scrapBuyers}
              rawStock={state.rawStock}
              transactions={state.transactions}
              productReturns={state.productReturns}
              language={state.language}
              companyName={state.companyName}
              onSaveBuyer={handleSaveScrapBuyer}
              onDeleteBuyer={handleDeleteScrapBuyer}
              onAddScrapEntry={handleAddScrapEntry}
              onDeleteScrapEntry={handleDeleteScrapEntry}
              onUpdateScrapEntry={handleUpdateScrapEntry}
            />
          )}

          {activeView === 'withdrawal' && (
            <WithdrawalView
              withdrawals={state.withdrawals}
              language={state.language}
              companyName={state.companyName}
              onAddWithdrawal={handleAddWithdrawal}
              onReverseWithdrawal={handleReverseWithdrawal}
              onUpdateWithdrawal={handleUpdateWithdrawal}
            />
          )}

          {activeView === 'investments' && (
            <InvestmentsView
              state={state}
              language={state.language}
              companyName={state.companyName || 'Falcon Rod Maker'}
              onSaveInvestor={handleSaveInvestor}
              onDeleteInvestor={handleDeleteInvestor}
              onAddInvestmentRecord={handleAddInvestmentRecord}
              onUpdateInvestmentRecord={handleUpdateInvestmentRecord}
              onToggleReverseInvestment={handleToggleReverseInvestment}
              onDeleteInvestmentRecord={handleDeleteInvestmentRecord}
              onSaveDividendSchedule={handleSaveDividendSchedule}
              onDeleteDividendSchedule={handleDeleteDividendSchedule}
              onToggleDividendScheduleActive={handleToggleDividendScheduleActive}
              onRunDividendScheduleNow={handleRunDividendScheduleNow}
              onSavePortfolioMemo={handleSavePortfolioMemo}
            />
          )}

          {activeView === 'stock' && (
            <StockView
              rawStock={state.rawStock}
              products={state.products}
              transactions={state.transactions}
              language={state.language}
              companyName={state.companyName}
              onUpdateRawStock={handleUpdateRawStock}
              onResetRawStock={handleResetRawStock}
              onAttachGatePass={handleAttachGatePass}
              onUpdateProductStock={handleUpdateProductStock}
              onNavigate={setActiveView}
            />
          )}

          {(activeView === 'inventory_forecast' || activeView === 'forecast') && (
            <InventoryForecastView
              state={state}
              language={state.language}
              companyName={state.companyName}
              onNavigate={setActiveView}
              onAddRawEntry={handleAddRawEntry}
              onUpdateRawStock={handleUpdateRawStock}
            />
          )}

          {(activeView === 'returns' || activeView === 'productreturns') && (
            <ProductReturnsView
              returns={state.productReturns}
              factories={state.factories}
              products={state.products}
              transactions={state.transactions}
              scrapBuyers={state.scrapBuyers}
              language={state.language}
              companyName={state.companyName}
              onLogReturn={handleLogReturn}
              onResolveReturn={handleResolveReturn}
              onReopenReturn={handleReopenReturn}
              onDeleteReturn={handleDeleteReturn}
            />
          )}

          {activeView === 'expenses' && (
            <ExpensesView
              expenses={state.expenses}
              categories={state.expenseCategories}
              language={state.language}
              companyName={state.companyName}
              onAddExpense={handleAddExpense}
              onDeleteExpense={handleDeleteExpense}
              onBulkDeleteExpenses={handleBulkDeleteExpenses}
              onUpdateExpense={handleUpdateExpense}
              onAddCategory={handleAddCategory}
              onOpenTaxReportModal={() => setIsTaxGstModalOpen(true)}
            />
          )}

          {(activeView === 'visual_studio' || activeView === 'visualstudio' || activeView === 'settings' || activeView === 'printer') && (
            <SettingsView
              visualSettings={state.visualSettings}
              companyName={state.companyName}
              companyTagline={state.companyTagline}
              pin={state.pin || '321'}
              recoveryAnswer={state.recoveryAnswer || 'Umar'}
              language={state.language}
              initialTab={
                activeView === 'printer'
                  ? 'printer'
                  : activeView === 'visual_studio' || activeView === 'visualstudio'
                  ? 'visual_studio'
                  : settingsInitialTab
              }
              printerTabTrigger={printerTabTrigger}
              onUpdateVisualSettings={handleUpdateVisualSettings}
              onUpdateBranding={handleUpdateBranding}
              onUpdateSignatures={handleUpdateSignatures}
              onUpdatePin={newPin => setState(prev => {
                const next = { ...prev, pin: newPin };
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
                  localStorage.setItem('falcon_erp_state_version', String(Date.now()));
                } catch (e) {}
                pushStateImmediately(next);
                return next;
              })}
              onUpdateRecoveryAnswer={newAnswer => setState(prev => {
                const next = { ...prev, recoveryAnswer: newAnswer };
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
                  localStorage.setItem('falcon_erp_state_version', String(Date.now()));
                } catch (e) {}
                pushStateImmediately(next);
                return next;
              })}
              onUpdateAutolock={(sec, lockOnMin) => setState(prev => {
                const next = {
                  ...prev,
                  autolockSeconds: sec,
                  autolockMinutes: Math.round(sec / 60),
                  ...(lockOnMin !== undefined ? { lockOnMinimize: lockOnMin } : {})
                };
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
                  localStorage.setItem('falcon_erp_state_version', String(Date.now()));
                } catch (e) {}
                pushStateImmediately(next);
                return next;
              })}
              onLockTerminal={() => setIsLocked(true)}
              appState={state}
              syncState={syncState}
              lastSyncTime={lastSyncTime}
              terminalId={terminalId}
              terminalName={terminalName}
              pendingQueueCount={pendingQueueCount}
              isOnline={isOnline}
              syncErrorMsg={syncErrorMsg}
              onForceSyncNow={forceSyncNow}
              onNavigateToBackup={(tab) => {
                if (tab) setBackupInitialTab(tab);
                setActiveView('backup');
              }}
              onOpenSyncInfo={() => setIsSyncInfoModalOpen(true)}
            />
          )}

          {(activeView === 'gallery' || activeView === 'exports') && (
            <GalleryView
              products={state.products}
              language={state.language}
              companyName={state.companyName || 'Falcon Rod Maker'}
              initialTab={activeView === 'exports' ? 'exports' : 'catalog'}
              onAddToCart={handleAddToCart}
              onNavigateToPos={() => setActiveView('products')}
              onSaveProduct={handleSaveProduct}
              onDeleteProduct={handleDeleteProduct}
              onOpenTaxReportModal={() => setIsTaxGstModalOpen(true)}
            />
          )}

          {activeView === 'backup' && (
            <BackupView
              appState={state}
              language={state.language}
              initialTab={backupInitialTab}
              onRestoreState={handleRestoreState}
              onUpdateSignatures={handleUpdateSignatures}
              syncState={syncState}
              lastSyncTime={lastSyncTime}
              terminalId={terminalId}
              terminalName={terminalName}
              pendingQueueCount={pendingQueueCount}
              isOnline={isOnline}
              syncErrorMsg={syncErrorMsg}
              onForceSyncNow={forceSyncNow}
              onOpenRecycleBin={() => setIsRecycleBinOpen(true)}
              onOpenGmailVault={() => setIsGmailVaultOpen(true)}
              onOpenSyncInfo={() => setIsSyncInfoModalOpen(true)}
              onNavigateToSettings={(tab) => {
                if (tab) setSettingsInitialTab(tab as any);
                setActiveView('settings');
              }}
            />
          )}

          {activeView === 'notifications' && (
            <NotificationsView
              inquiries={state.inquiries}
              rawStock={state.rawStock}
              transactions={state.transactions}
              language={state.language}
              companyName={state.companyName}
              state={state}
              onUpdateState={setState}
              onAddInquiry={handleAddInquiry}
              onResolveInquiry={handleResolveInquiry}
              onDeleteInquiry={handleDeleteInquiry}
              onAttachGatePass={handleAttachGatePass}
              onNavigate={(view, id) => {
                setActiveView(view);
                if (view === 'batch_tracking') setSelectedBatchTrackingId(id || null);
              }}
            />
          )}

          {activeView === 'cheques' && (
            <ChequesView
              state={state}
              onUpdateState={setState}
              language={state.language}
              onNavigateToView={setActiveView}
            />
          )}

          {activeView === 'batch_tracking' && (
            <BatchTrackingDashboardView
              state={state}
              language={state.language}
              onNavigate={setActiveView}
              onOpenCustomerLedger={(factoryName: string) => {
                setSelectedLedgerFactory(factoryName);
                setActiveView('factories');
              }}
              initialSelectedBatchId={selectedBatchTrackingId}
            />
          )}

          {activeView === 'sms_hub' && (
            <SmsHubView
              state={state}
              onUpdateState={setState}
              language={state.language}
              companyName={state.companyName}
              onNavigate={setActiveView}
            />
          )}
        </main>
      </div>

      {/* Floating Global Modals */}
      {isVoiceModalOpen && (
        <VoiceModal
          language={state.language}
          onClose={() => setIsVoiceModalOpen(false)}
          onNavigate={view => setActiveView(view)}
          onLock={() => setIsLocked(true)}
        />
      )}

      {isSearchModalOpen && (
        <GlobalSearchModal
          appState={state}
          onClose={() => setIsSearchModalOpen(false)}
          onNavigate={(view, id) => {
            setActiveView(view);
            if (view === 'factories' && id) setSelectedLedgerFactory(id);
            if (view === 'batch_tracking') setSelectedBatchTrackingId(id || null);
          }}
        />
      )}

      {selectedCustomLedger && (
        <CustomLedgerDetailModal
          customLedger={selectedCustomLedger}
          language={state.language}
          companyName={state.companyName}
          onClose={() => setSelectedCustomLedger(null)}
          onAddEntry={handleAddCustomLedgerEntry}
          onDeleteEntry={handleDeleteCustomLedgerEntry}
          onUpdateEntry={handleUpdateCustomLedgerEntry}
          onUpdateSelfWeightStock={handleUpdateSelfWeightStock}
          onDeleteCustomLedger={handleDeleteCustomLedger}
        />
      )}

      {/* Floating Page Scroll Down / Back-to-Top Helper for Extended Pages & Ledgers */}
      {(pageScrollState.canScrollDown || pageScrollState.canScrollUp) && (
        <div
          className={`fixed right-3 sm:right-5 z-40 flex flex-col gap-2 transition-all ${
            undoToast || cartUndoToast || orderSuccessToast
              ? 'bottom-28 sm:bottom-32'
              : 'bottom-16 sm:bottom-6'
          }`}
        >
          {pageScrollState.canScrollUp && (
            <button
              type="button"
              onClick={handleScrollViewportTop}
              title={state.language === 'ur' ? 'اوپر جائیں' : 'Scroll to Top'}
              aria-label="Scroll to top"
              className="w-10 h-10 rounded-full bg-[var(--panel-raised)]/95 hover:bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] shadow-xl backdrop-blur-sm flex items-center justify-center transition active:scale-95 cursor-pointer"
            >
              <ArrowUp size={16} />
            </button>
          )}
          {pageScrollState.canScrollDown && (
            <button
              type="button"
              onClick={handleScrollViewportDown}
              title={state.language === 'ur' ? 'نیچے سکرول کریں' : 'Scroll Down'}
              aria-label="Scroll down"
              className="h-10 px-3 rounded-full bg-[var(--yellow)] hover:brightness-105 text-black font-bold text-xs shadow-xl border border-black/15 flex items-center justify-center gap-1 transition active:scale-95 cursor-pointer whitespace-nowrap"
            >
              <ArrowDown size={15} />
              <span className="hidden sm:inline font-mono">
                {state.language === 'ur' ? 'نیچے' : 'Down'}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Multi-Terminal Cloud POS Sync Status & Configuration Modal */}
      <TerminalSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        syncState={syncState}
        lastSyncTime={lastSyncTime}
        terminalId={terminalId}
        terminalName={terminalName}
        onUpdateTerminalName={setTerminalName}
        onForceSync={forceSyncNow}
        language={state.language}
        syncErrorMsg={syncErrorMsg}
        pendingQueueCount={pendingQueueCount}
        isOnline={isOnline}
        activeTerminals={activeTerminals}
        onOpenWorkspaceSync={() => setIsWorkspaceModalOpen(true)}
        onOpenSyncInfo={() => setIsSyncInfoModalOpen(true)}
      />

      {/* Dedicated Multi-Terminal Synchronization & Write-Conflict Guide Modal */}
      <MultiTerminalSyncInfoModal
        isOpen={isSyncInfoModalOpen}
        onClose={() => setIsSyncInfoModalOpen(false)}
        language={state.language}
        syncState={syncState}
        lastSyncTime={lastSyncTime}
        terminalId={terminalId}
        terminalName={terminalName}
        activeTerminals={activeTerminals}
        pendingQueueCount={pendingQueueCount}
        isOnline={isOnline}
        onForceSync={forceSyncNow}
        onOpenTerminalSettings={() => setIsSyncModalOpen(true)}
      />

      {/* Google Sheets & Google Drive Live Sync Hub Modal */}
      <WorkspaceSyncModal
        isOpen={isWorkspaceModalOpen}
        onClose={() => setIsWorkspaceModalOpen(false)}
        appState={state}
        sheetsConnected={workspaceSync.sheetsConnected}
        spreadsheetId={workspaceSync.spreadsheetId}
        spreadsheetTitle={workspaceSync.spreadsheetTitle}
        spreadsheetUrl={workspaceSync.spreadsheetUrl}
        lastSheetsSync={workspaceSync.lastSheetsSync}
        sheetsAutoSync={workspaceSync.sheetsAutoSync}
        isSyncingSheets={workspaceSync.isSyncingSheets}
        sheetsError={workspaceSync.sheetsError}
        sheetsSuccessMsg={workspaceSync.sheetsSuccessMsg}
        onSyncAllSheets={workspaceSync.syncAllSheets}
        onConnectSheets={workspaceSync.connectSheets}
        onDisconnectSheets={workspaceSync.disconnectSheets}
        onToggleSheetsAutoSync={workspaceSync.toggleSheetsAutoSync}
        driveConnected={workspaceSync.driveConnected}
        driveFolderId={workspaceSync.driveFolderId}
        lastDriveBackup={workspaceSync.lastDriveBackup}
        driveAutoBackup={workspaceSync.driveAutoBackup}
        driveAutoBackupInterval={workspaceSync.driveAutoBackupInterval}
        nextScheduledDriveBackup={workspaceSync.nextScheduledDriveBackup}
        driveBackupCountdown={workspaceSync.driveBackupCountdown}
        isUploadingDrive={workspaceSync.isUploadingDrive}
        driveError={workspaceSync.driveError}
        driveSuccessMsg={workspaceSync.driveSuccessMsg}
        driveBackupsCount={workspaceSync.driveBackupsCount}
        onBackupToDrive={workspaceSync.backupToDrive}
        onBackupAllFilesToDrive={workspaceSync.backupAllFilesToDrive}
        onConnectDrive={workspaceSync.connectDrive}
        onDisconnectDrive={workspaceSync.disconnectDrive}
        onToggleDriveAutoBackup={workspaceSync.toggleDriveAutoBackup}
        onChangeDriveAutoBackupInterval={workspaceSync.changeDriveAutoBackupInterval}
        onAutoSyncNow={workspaceSync.autoSyncNow}
        isAutoAuthenticating={workspaceSync.isAutoAuthenticating}
        onNavigateToBackupTab={tab => {
          setBackupInitialTab(tab);
          setActiveView('backup');
        }}
        syncState={syncState}
        pendingQueueCount={pendingQueueCount}
      />

      {/* Unified Gate Receipts Registry Modal (Factory Deliveries & Customer Sales) */}
      {isUnifiedGateReceiptsOpen && (
        <UnifiedGateReceiptsModal
          transactions={state.transactions}
          rawSuppliers={state.rawSuppliers}
          language={state.language}
          companyName={state.companyName}
          onClose={() => setIsUnifiedGateReceiptsOpen(false)}
          onOpenGatePassUploadForTxn={_txn => {
            setIsUnifiedGateReceiptsOpen(false);
            setActiveView('transactions');
          }}
        />
      )}

      {/* Document Export Studio Modal (PDF & JPG with Full Customization) */}
      <ExportCustomizerModal
        isOpen={isGlobalExportOpen}
        onClose={() => {
          setIsGlobalExportOpen(false);
          setGlobalExportPayload(null);
        }}
        payload={globalExportPayload}
      />

      {/* Recycle Bin & Accidental Delete Recovery Modal */}
      <RecycleBinModal
        isOpen={isRecycleBinOpen}
        onClose={() => setIsRecycleBinOpen(false)}
        items={state.recycleBin || []}
        language={state.language}
        onRestoreItem={handleRestoreBinItem}
        onRestoreSelected={handleRestoreSelectedBinItems}
        onRestoreAll={handleRestoreAllBinItems}
        onPurgeItem={handlePurgeBinItem}
        onPurgeSelected={handlePurgeSelectedBinItems}
        onEmptyBin={handleEmptyBin}
      />

      {/* Gmail Cloud Vault & Multi-Phone Sync / Recovery Modal */}
      <GmailCloudVaultModal
        isOpen={isGmailVaultOpen}
        onClose={() => setIsGmailVaultOpen(false)}
        language={state.language}
        currentEmail="umarzaman7777777@gmail.com"
        syncState={syncState}
        lastSyncTime={lastSyncTime}
        pendingQueueCount={pendingQueueCount}
        isOnline={isOnline}
        onForceSyncNow={forceSyncNow}
        onRestoreFromVault={restoreFromGmailVault}
      />

      {/* Instant Accidental Delete Recovery Floating Toast */}
      {undoToast && (
        <div
          className="fixed bottom-5 right-5 z-[99] max-w-sm w-[90vw] sm:w-auto bg-slate-950/95 text-white border border-rose-500/40 rounded-2xl p-3.5 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-3 duration-200"
          dir={state.language === 'ur' ? 'rtl' : 'ltr'}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
              <Trash2 size={16} />
            </div>
            <div className="truncate">
              <p className="text-xs font-semibold text-white truncate">{undoToast.message}</p>
              <p className="text-[10px] text-slate-400">
                {state.language === 'ur' ? 'کوڑا دان میں محفوظ کیا گیا' : 'Safely kept in Recycle Bin'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => handleRestoreBinItem(undoToast.binItem)}
              className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-black flex items-center gap-1 transition-all active:scale-95 shadow-sm cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>{state.language === 'ur' ? 'بحال کریں' : 'Undo'}</span>
            </button>
            <button
              onClick={() => {
                setUndoToast(null);
                setIsRecycleBinOpen(true);
              }}
              className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              title="Open Recycle Bin"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Cart Clear Undo Floating Toast */}
      {cartUndoToast && (
        <div
          className="fixed bottom-5 right-5 z-[99] max-w-sm w-[90vw] sm:w-auto bg-slate-950/95 text-white border border-amber-500/40 rounded-2xl p-3.5 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-3 duration-200 font-mono"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
              <ShoppingCart size={16} />
            </div>
            <div className="truncate">
              <p className="text-xs font-semibold text-white truncate">
                Cleared Invoice ({cartUndoToast.count} items)
              </p>
              <p className="text-[10px] text-amber-400 font-bold">
                {fmt(cartUndoToast.total)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRestoreCart}
              className="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-black flex items-center gap-1 transition-all active:scale-95 shadow-sm cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>Restore</span>
            </button>
            <button
              type="button"
              onClick={() => setCartUndoToast(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              title="Dismiss"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Instant Order Placed Confirmation & Action Bar */}
      {orderSuccessToast && (
        <div
          className="fixed bottom-5 right-5 z-[99] max-w-md w-[92vw] sm:w-auto bg-[var(--panel)] text-[var(--text)] border border-emerald-500/50 rounded-2xl p-4 shadow-2xl backdrop-blur-md space-y-2.5 animate-in fade-in slide-in-from-bottom-3 duration-200 font-mono"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-[var(--green)] border border-emerald-500/40 flex items-center justify-center shrink-0">
                <CheckCircle2 size={18} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-[var(--green)] uppercase">
                    {orderSuccessToast.txn.paid ? 'Order Paid & Booked' : 'Order Booked'}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold">
                    #{orderSuccessToast.txn.id}
                  </span>
                  {orderSuccessToast.txn.batchId && (
                    <span className="text-[10px] text-[var(--text-dim)]">
                      Lot: {orderSuccessToast.txn.batchId}
                    </span>
                  )}
                </div>
                <p className="text-xs font-semibold text-[var(--text)] truncate mt-0.5">
                  {orderSuccessToast.txn.factory} · {fmt(orderSuccessToast.txn.total)}
                </p>
                <p className="text-[10px] text-[var(--text-dim)] truncate">
                  {orderSuccessToast.txn.itemsSummary}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOrderSuccessToast(null)}
              className="text-[var(--text-dim)] hover:text-[var(--text)] p-1 rounded-lg cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--steel-line)]/50">
            <button
              type="button"
              onClick={() => {
                printThermalReceiptDocument({
                  transaction: orderSuccessToast.txn,
                  customerPayments: state.customerPayments,
                  companyName: state.companyName
                });
              }}
              className="flex-1 py-1.5 px-2.5 rounded-lg bg-[var(--yellow)] hover:opacity-90 text-black font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer shadow-xs"
            >
              <Printer size={13} />
              <span>Print Slip</span>
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap();
                shareOrderOnWhatsApp({
                  transaction: orderSuccessToast.txn,
                  customerPayments: state.customerPayments,
                  companyName: state.companyName,
                  factories: state.factories,
                  variant: 'order'
                });
              }}
              className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 border border-emerald-500/45 text-emerald-700 dark:text-emerald-300 hover:text-black font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              title="Send formatted order summary directly via WhatsApp"
            >
              <MessageCircle size={13} />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap();
                shareOrderViaSms({
                  transaction: orderSuccessToast.txn,
                  customerPayments: state.customerPayments,
                  companyName: state.companyName,
                  factories: state.factories,
                  variant: 'order'
                });
              }}
              className="flex-1 py-1.5 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500 border border-sky-500/45 text-sky-700 dark:text-sky-300 hover:text-black font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              title="Send short order & remaining balance summary via cellular SMS"
            >
              <MessageSquare size={13} />
              <span>SMS</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setGlobalUploadGatePassTxn(orderSuccessToast.txn);
                setOrderSuccessToast(null);
              }}
              className="flex-1 py-1.5 px-2.5 rounded-lg bg-[var(--panel-raised)] hover:border-[var(--yellow)] border border-[var(--steel-line)] text-xs font-bold text-[var(--text)] flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <UploadCloud size={13} className="text-[var(--yellow)]" />
              <span>Gate Pass</span>
            </button>
            {activeView !== 'transactions' && (
              <button
                type="button"
                onClick={() => {
                  setActiveView('transactions');
                  setOrderSuccessToast(null);
                }}
                className="py-1.5 px-2.5 rounded-lg bg-[var(--panel-raised)] hover:border-[var(--yellow)] border border-[var(--steel-line)] text-xs font-bold text-[var(--text)] transition cursor-pointer shrink-0"
              >
                Orders
              </button>
            )}
          </div>
        </div>
      )}

      {/* Global Gate Pass Upload Modal */}
      {globalUploadGatePassTxn && (
        <GatePassUploadModal
          transaction={globalUploadGatePassTxn}
          language={state.language}
          companyName={state.companyName}
          onClose={() => setGlobalUploadGatePassTxn(null)}
          onConfirmUpload={(id, gatePass) => {
            handleAttachGatePass(id, gatePass);
            setGlobalUploadGatePassTxn(null);
          }}
        />
      )}
      {/* Monthly Tax & GST Accounting Summary Exporter Modal */}
      {isTaxGstModalOpen && (
        <MonthlyTaxGstExportModal
          isOpen={isTaxGstModalOpen}
          onClose={() => setIsTaxGstModalOpen(false)}
          state={state}
          onUpdateTaxRegistration={(ntn, salesTaxReg) => {
            setState(prev => {
              const next = { ...prev, ntn, salesTaxReg };
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
                localStorage.setItem('falcon_erp_state_version', String(Date.now()));
              } catch (e) {}
              pushStateImmediately(next);
              return next;
            });
          }}
        />
      )}
      {/* Global Export Download Toast Notification */}
      <ExportDownloadToast />
      {/* Global Print & Thermal Document Preview Modal */}
      <PrintPreviewModal />
      {/* PWA Offline Connectivity & Reconnect Sync Status Indicator */}
      <OfflineIndicator
        isOnline={isOnline}
        syncState={syncState}
        pendingQueueCount={pendingQueueCount}
        lastSyncTime={lastSyncTime}
        language={state.language}
        appState={state}
        onOpenNotifications={() => setActiveView('notifications')}
        onForceSyncNow={() => {
          forceSyncNow();
          workspaceSync.autoSyncNow().catch(() => {});
        }}
      />
    </div>
  );
};

export default App;
