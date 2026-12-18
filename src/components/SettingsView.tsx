import React, { useState, useEffect, useMemo } from 'react';
import {
  Settings,
  Sliders,
  MoveHorizontal,
  MoveVertical,
  Minus,
  Plus,
  AlignLeft,
  AlignCenter,
  Check,
  RotateCcw,
  Palette,
  Building,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Grid,
  Ruler,
  Smartphone,
  Fingerprint,
  Mail,
  MessageSquare,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Printer,
  Wifi,
  Bluetooth,
  Usb,
  RefreshCw,
  Database,
  HardDrive,
  Activity,
  Server,
  Cloud,
  FileSpreadsheet,
  ArrowRight,
  FileDown,
  Bug,
  Save,
  Search,
  LayoutGrid,
  Copy,
  AlertTriangle,
  X,
  Zap,
  PackagePlus,
  Banknote,
  FileBarChart2,
  PlusCircle,
  Truck,
  Boxes,
  Receipt,
  Layers,
  Users,
  Info,
  PenTool,
  Stamp,
  Landmark
} from 'lucide-react';
import { OfficialCertificationStudio } from './OfficialCertificationStudio';
import { OAuthDebugLogsSection } from './OAuthDebugLogsSection';
import { getOAuthDebugLogs, OAUTH_LOG_EVENT } from '../utils/oauthDebugLogger';
import {
  AppState,
  VisualSettings,
  ThemeMode,
  LogoTheme,
  AppLanguage,
  PrinterSettings,
  ExportDocumentConfig,
  OverviewQuickActionId
} from '../types';
import {
  OVERVIEW_QUICK_ACTIONS,
  getResolvedQuickActionsMap,
  getVisibleQuickActionCount
} from '../utils/quickActionsConfig';
import {
  getSavedExportConfig,
  saveExportConfig,
  openExportModal,
  EXPORT_THEME_PRESETS
} from '../utils/exportSettingsHelper';
import { auth, db } from '../firebase/config';
import { doc, getDoc } from 'firebase/firestore';
import { signOut, onAuthStateChanged, User } from 'firebase/auth';
import { performUniversalGoogleSignIn } from '../utils/googleAuthHelper';
import {
  calculateDatabaseMetrics,
  generateSyncDiagnosticReport,
  exportLocalDatabaseJSON,
  exportLocalDatabaseSQL
} from '../utils/syncReport';
import {
  authenticateWithFingerprint,
  checkBiometricSupport,
  clearBiometricEnrollment,
  BiometricStatus
} from '../utils/biometricAuth';
import {
  getPrinterSettings,
  savePrinterSettings,
  subscribeToPrinterSettings,
  scanAndConnectBluetooth,
  runTestPrint,
  validateWifiPrinterEndpoint,
  hasActiveBluetoothGattSession
} from '../utils/printerManager';
import { PrintPageSetupModal } from './PrintPageSetupModal';
import { PAPER_SIZE_SPECS, MARGIN_SPECS } from '../utils/printSetupHelper';
import {
  hapticAddToCart,
  hapticTransactionComplete,
  hapticPullComplete,
  triggerHaptic
} from '../utils/haptics';
import { MobilePermissionsCard } from './MobilePermissionsCard';
import {
  getSavedSignatureAssets,
  saveSignatureAssets,
  SignatureAssets,
  subscribeToSignatureAssets
} from '../utils/signatureStore';

export const LOGO_THEME_OPTIONS: { id: LogoTheme; name: string; color: string }[] = [
  { id: 'amber', name: 'Imperial Gold', color: '#f59e0b' },
  { id: 'ocean', name: 'Laser Cyan', color: '#06b6d4' },
  { id: 'emerald', name: 'Precision Green', color: '#10b981' },
  { id: 'sunset', name: 'Molten Flame', color: '#f97316' },
  { id: 'royal', name: 'Royal Purple', color: '#a855f7' },
  { id: 'crimson', name: 'Industrial Red', color: '#ef4444' },
  { id: 'steel', name: 'Chrome Steel', color: '#94a3b8' }
];

type SettingsSectionId =
  | 'all'
  | 'quick_actions'
  | 'branding'
  | 'visual_studio'
  | 'logo'
  | 'printer'
  | 'export_studio'
  | 'certification'
  | 'security'
  | 'permissions'
  | 'sync'
  | 'debug_logs';

interface SettingsViewProps {
  visualSettings: VisualSettings;
  companyName: string;
  companyTagline: string;
  pin: string;
  recoveryAnswer: string;
  language: AppLanguage;
  initialTab?: 'all' | 'quick_actions' | 'logo' | 'visual_studio' | 'branding' | 'security' | 'printer' | 'sync' | 'debug_logs';
  printerTabTrigger?: number;
  onUpdateVisualSettings: (settings: Partial<VisualSettings>) => void;
  onUpdateBranding: (name: string, tagline: string) => void;
  onUpdateSignatures?: (signatureUrl: string | undefined, stampUrl: string | undefined) => void;
  onUpdatePin: (newPin: string) => void;
  onUpdateRecoveryAnswer?: (newAnswer: string) => void;
  onUpdateAutolock?: (seconds: number, lockOnMinimize?: boolean) => void;
  onLockTerminal: () => void;
  appState?: AppState;
  syncState?: 'synced' | 'syncing' | 'offline' | 'error';
  lastSyncTime?: string | null;
  terminalId?: string;
  terminalName?: string;
  pendingQueueCount?: number;
  isOnline?: boolean;
  syncErrorMsg?: string | null;
  onForceSyncNow?: (overrideState?: any) => void;
  onNavigateToBackup?: (
    tab?: 'cloud_status' | 'google_drive' | 'google_sheets' | 'sql_export' | 'json_backup' | 'signatures'
  ) => void;
  onOpenSyncInfo?: () => void;
}

const SECTION_SEARCH_INDEX: Record<Exclude<SettingsSectionId, 'all'>, string> = {
  quick_actions: 'quick action configuration overview dashboard shortcuts add product record payment generate report book order gate passes inward pipe daily expense customer khata labour wages visibility',
  branding: 'branding business identity company name tagline address invoice header workshop title',
  visual_studio: 'theme visual studio palette dark light blueprint foundry amber grid density font size haptic vibration audio appearance',
  logo: 'logo lock screen move resize height inline stacked frame badge emblem vector alignment',
  printer: 'printer hardware bluetooth thermal esc pos wifi usb direct paper 58mm 80mm a4 orientation margins scale monochrome test print qr code order link receipt',
  export_studio: 'export pdf jpg studio invoice paper a4 a5 orientation margins watermark signature stamp zebra font theme',
  certification: 'company stamp official signature seal draw pad upload transparent rubber certify authorize pdf overlay',
  security: 'security pin lock password autolock biometric fingerprint timeout screen minimize google account recovery',
  permissions: 'permissions mobile push notification camera microphone storage sensor hardware',
  sync: 'sync backup cloud database sql json export latency ping offline online diagnostic restore drive sheets',
  debug_logs: 'debug logs oauth error trace google gmail'
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  visualSettings,
  companyName,
  companyTagline,
  pin,
  recoveryAnswer,
  language,
  initialTab = 'all',
  printerTabTrigger,
  onUpdateVisualSettings,
  onUpdateBranding,
  onUpdateSignatures,
  onUpdatePin,
  onUpdateRecoveryAnswer,
  onUpdateAutolock,
  onLockTerminal,
  appState,
  syncState = 'synced',
  lastSyncTime,
  terminalId = 'terminal_01',
  terminalName = 'Counter Terminal',
  pendingQueueCount = 0,
  isOnline = true,
  syncErrorMsg,
  onForceSyncNow,
  onNavigateToBackup,
  onOpenSyncInfo
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialTab || 'all');
  const [settingsSearch, setSettingsSearch] = useState('');
  const [showHiddenDebugTab, setShowHiddenDebugTab] = useState(false);
  const [oauthDebugLogsCount, setOauthDebugLogsCount] = useState<number>(() => getOAuthDebugLogs().length);

  // Sync debug logs listener
  useEffect(() => {
    const handleLogUpdate = () => {
      const logs = getOAuthDebugLogs();
      setOauthDebugLogsCount(logs.length);
      if (logs.length > 0 || initialTab === 'debug_logs') {
        setShowHiddenDebugTab(true);
      }
    };
    handleLogUpdate();
    window.addEventListener(OAUTH_LOG_EVENT, handleLogUpdate);
    return () => window.removeEventListener(OAUTH_LOG_EVENT, handleLogUpdate);
  }, [initialTab]);

  // Keep activeSection synced when user navigates via sidebar/topbar triggers
  useEffect(() => {
    const nextTab = initialTab || 'all';
    setActiveSection(nextTab);
    if (nextTab === 'debug_logs') {
      setShowHiddenDebugTab(true);
    }
  }, [initialTab, printerTabTrigger]);

  // Security Draft State (synced with incoming props)
  const resolvedInitialAutolock =
    appState?.autolockSeconds !== undefined
      ? appState.autolockSeconds
      : appState?.autolockMinutes !== undefined
      ? appState.autolockMinutes * 60
      : 300;
  const resolvedInitialLockMin = appState?.lockOnMinimize ?? false;

  const [newPinVal, setNewPinVal] = useState(pin);
  const [newRecoveryVal, setNewRecoveryVal] = useState(recoveryAnswer);
  const [selectedAutolockSec, setSelectedAutolockSec] = useState<number>(resolvedInitialAutolock);
  const [lockOnMinimizeVal, setLockOnMinimizeVal] = useState<boolean>(resolvedInitialLockMin);
  const [showPinMask, setShowPinMask] = useState(false);
  const [pinErrorMsg, setPinErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setNewPinVal(pin);
  }, [pin]);

  useEffect(() => {
    setNewRecoveryVal(recoveryAnswer);
  }, [recoveryAnswer]);

  useEffect(() => {
    setSelectedAutolockSec(resolvedInitialAutolock);
  }, [resolvedInitialAutolock]);

  useEffect(() => {
    setLockOnMinimizeVal(resolvedInitialLockMin);
  }, [resolvedInitialLockMin]);

  // Business Branding Draft State (kept local until explicitly saved — zero keystroke spam)
  const [draftCompanyName, setDraftCompanyName] = useState(companyName);
  const [draftCompanyTagline, setDraftCompanyTagline] = useState(companyTagline);

  useEffect(() => {
    setDraftCompanyName(companyName);
  }, [companyName]);

  useEffect(() => {
    setDraftCompanyTagline(companyTagline);
  }, [companyTagline]);

  // Export Studio & Printer Config State
  const [exportConf, setExportConf] = useState<ExportDocumentConfig>(() => getSavedExportConfig());
  const [printerConf, setPrinterConf] = useState<PrinterSettings>(() => getPrinterSettings());
  const [isScanningBt, setIsScanningBt] = useState(false);
  const [btScanMsg, setBtScanMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [testPrintSuccess, setTestPrintSuccess] = useState(false);
  const [isAdvancedPageSetupOpen, setIsAdvancedPageSetupOpen] = useState(false);
  const [sigAssets, setSigAssets] = useState<SignatureAssets>(() => ({
    signatureUrl: appState?.signatureUrl || getSavedSignatureAssets().signatureUrl,
    stampUrl: appState?.stampUrl || getSavedSignatureAssets().stampUrl
  }));

  useEffect(() => {
    setSigAssets({
      signatureUrl: appState?.signatureUrl || getSavedSignatureAssets().signatureUrl,
      stampUrl: appState?.stampUrl || getSavedSignatureAssets().stampUrl
    });
  }, [appState?.signatureUrl, appState?.stampUrl]);

  useEffect(() => {
    const unsubPrinter = subscribeToPrinterSettings(settings => {
      setPrinterConf(settings);
    });
    const unsubSig = subscribeToSignatureAssets(assets => {
      setSigAssets(assets);
    });
    return () => {
      unsubPrinter();
      unsubSig();
    };
  }, []);

  // Sync & Ping State
  const [settingsExportNotice, setSettingsExportNotice] = useState<string | null>(null);
  const [copiedSettingsReport, setCopiedSettingsReport] = useState(false);
  const [settingsPingLatency, setSettingsPingLatency] = useState<number | null>(null);
  const [isSettingsPinging, setIsSettingsPinging] = useState(false);
  const [showSettingsRawReport, setShowSettingsRawReport] = useState(false);

  // Save Notice & Confirmation Modal State
  const [saveBannerMsg, setSaveBannerMsg] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const showSavedBanner = (msg: string) => {
    setSaveBannerMsg(msg);
    setTimeout(() => {
      setSaveBannerMsg(prev => (prev === msg ? null : prev));
    }, 3200);
  };

  // Accurate Draft Dirty Tracking (compares draft form inputs directly against committed props)
  const cleanPin = newPinVal.trim();
  const cleanRecovery = newRecoveryVal.trim();
  const isPinFormatValid = /^\d{3,6}$/.test(cleanPin);

  const isBrandingDirty =
    draftCompanyName.trim() !== companyName.trim() ||
    draftCompanyTagline.trim() !== companyTagline.trim();

  const isSecurityDirty =
    cleanPin !== pin ||
    cleanRecovery !== recoveryAnswer ||
    selectedAutolockSec !== resolvedInitialAutolock ||
    lockOnMinimizeVal !== resolvedInitialLockMin;

  const dirtySections = useMemo(() => {
    const list: { name: string; sectionId: SettingsSectionId }[] = [];
    if (isBrandingDirty) list.push({ name: 'Business Identity', sectionId: 'branding' });
    if (isSecurityDirty) list.push({ name: 'Security & PIN', sectionId: 'security' });
    return list;
  }, [isBrandingDirty, isSecurityDirty]);

  const isDirty = dirtySections.length > 0;

  // Browser close protection when draft form inputs have unsaved edits
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'You have uncommitted settings changes. Are you sure you want to leave?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const persistStateDirectly = (partialUpdates: Record<string, any>): any => {
    try {
      const currentStateRaw = localStorage.getItem('falcon_rod_erp_state_v1');
      const existing = currentStateRaw ? JSON.parse(currentStateRaw) : appState || {};
      const updatedState: Record<string, any> = { ...existing, ...partialUpdates };
      if (partialUpdates.visualSettings) {
        updatedState.visualSettings = {
          ...(existing.visualSettings || {}),
          ...partialUpdates.visualSettings
        };
      }
      localStorage.setItem('falcon_rod_erp_state_v1', JSON.stringify(updatedState));
      localStorage.setItem('falcon_erp_state_version', String(Date.now()));
      return updatedState;
    } catch (e) {
      console.warn('Direct local storage commit warning:', e);
      return null;
    }
  };

  const handleSaveBranding = () => {
    const trimmedName = draftCompanyName.trim() || 'Falcon Rod Maker';
    const trimmedTag = draftCompanyTagline.trim();
    setDraftCompanyName(trimmedName);
    setDraftCompanyTagline(trimmedTag);
    onUpdateBranding(trimmedName, trimmedTag);
    const updated = persistStateDirectly({
      companyName: trimmedName,
      companyTagline: trimmedTag,
      exportCompanyName: trimmedName
    });
    onForceSyncNow?.(updated || undefined);
    triggerHaptic('success');
    showSavedBanner('Workshop identity saved and synced.');
  };

  const handleSaveSecurity = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isPinFormatValid) {
      setPinErrorMsg('Terminal PIN must be 3 to 6 numeric digits.');
      return;
    }
    setPinErrorMsg(null);
    onUpdatePin(cleanPin);
    if (onUpdateRecoveryAnswer && cleanRecovery) {
      onUpdateRecoveryAnswer(cleanRecovery);
    }
    if (onUpdateAutolock) {
      onUpdateAutolock(selectedAutolockSec, lockOnMinimizeVal);
    }
    const updated = persistStateDirectly({
      pin: cleanPin,
      recoveryAnswer: cleanRecovery || undefined,
      autolockSeconds: selectedAutolockSec,
      autolockMinutes: Math.round(selectedAutolockSec / 60),
      lockOnMinimize: lockOnMinimizeVal
    });
    onForceSyncNow?.(updated || undefined);
    triggerHaptic('success');
    showSavedBanner('Security PIN, auto-lock timer, and recovery credentials saved.');
  };

  const handleSaveAllSettings = () => {
    if (isSecurityDirty && !isPinFormatValid) {
      setActiveSection('security');
      setPinErrorMsg('Terminal PIN must be 3 to 6 numeric digits before saving.');
      return;
    }
    setPinErrorMsg(null);

    const trimmedName = draftCompanyName.trim() || 'Falcon Rod Maker';
    const trimmedTag = draftCompanyTagline.trim();
    onUpdateBranding(trimmedName, trimmedTag);

    if (isPinFormatValid) onUpdatePin(cleanPin);
    if (onUpdateRecoveryAnswer && cleanRecovery) onUpdateRecoveryAnswer(cleanRecovery);
    if (onUpdateAutolock) onUpdateAutolock(selectedAutolockSec, lockOnMinimizeVal);

    onUpdateVisualSettings(visualSettings);
    savePrinterSettings(printerConf);
    saveExportConfig(exportConf);

    const updated = persistStateDirectly({
      companyName: trimmedName,
      companyTagline: trimmedTag,
      exportCompanyName: trimmedName,
      pin: isPinFormatValid ? cleanPin : undefined,
      recoveryAnswer: cleanRecovery || undefined,
      autolockSeconds: selectedAutolockSec,
      autolockMinutes: Math.round(selectedAutolockSec / 60),
      lockOnMinimize: lockOnMinimizeVal,
      visualSettings
    });

    onForceSyncNow?.(updated || undefined);
    triggerHaptic('success');
    showSavedBanner('All terminal settings committed to storage and synced.');
  };

  const handleUpdateExportConfig = (updates: Partial<ExportDocumentConfig>) => {
    const next = saveExportConfig({ ...exportConf, ...updates });
    setExportConf(next);
    showSavedBanner('Export layout defaults updated.');
  };

  const handleSaveCertificationAssets = (
    nextSig: string | undefined,
    nextStamp: string | undefined,
    notice?: string
  ) => {
    saveSignatureAssets(nextSig, nextStamp);
    setSigAssets({ signatureUrl: nextSig, stampUrl: nextStamp });
    onUpdateSignatures?.(nextSig, nextStamp);
    if (notice) {
      showSavedBanner(notice);
    }
  };

  const handleLaunchExportStudioPreview = () => {
    openExportModal({
      title: 'Factory Customer Ledger & Financial Audit',
      headers: ['Date', 'Description', 'Debit (PKR)', 'Credit (PKR)', 'Method', 'Tax'],
      rows: [
        ['2026-09-20', 'Ceiling Fan Down Rods (24 Heavy) x 500', '175,000', '0', 'Credit Invoice', '0'],
        ['2026-09-21', 'Bank Alfalah Cheque Deposit #4401', '0', '100,000', 'Bank Cheque', '0'],
        ['2026-09-22', 'Exhaust Fan Mounting Rods x 200', '48,000', '0', 'Credit Invoice', '0'],
        ['2026-09-22', 'Cash Partial Payment Receipt', '0', '45,000', 'Cash', '0']
      ],
      filename: 'Sample_Financial_Ledger',
      companyName: draftCompanyName || companyName || 'Falcon Rod Maker',
      subtitle: 'Industrial Fan Accessories & Workshop ERP · Gujrat',
      balanceFooterText: 'Net Balance Receivable: Rs 78,000 (Seventy-Eight Thousand Rupees Only)',
      defaultFormat: 'pdf',
      initialOrientation: exportConf.orientation,
      initialPaperSize: exportConf.paperSize
    });
  };

  const handleUpdatePrinter = (updated: Partial<PrinterSettings>) => {
    const next = savePrinterSettings(updated);
    setPrinterConf(next);
    onUpdateVisualSettings({ printerSettings: next });
  };

  const handleScanBluetooth = async () => {
    setIsScanningBt(true);
    setBtScanMsg(null);
    const res = await scanAndConnectBluetooth();
    setIsScanningBt(false);
    if (res.success) {
      const modeNote =
        res.mode === 'ble-gatt' ? 'Live BLE GATT ESC/POS Ready' : 'Paired via OS Print Spooler Fallback';
      setBtScanMsg({
        type: 'success',
        text: `Connected: ${res.name || 'Mobile ESC/POS Printer'} (${modeNote})`
      });
      setPrinterConf(getPrinterSettings());
    } else {
      setBtScanMsg({ type: 'error', text: res.error || 'Bluetooth device selection cancelled.' });
    }
  };

  const handleRunTestPrint = () => {
    if (printerConf.connectionType === 'wifi') {
      const check = validateWifiPrinterEndpoint(
        printerConf.wifiIpAddress || '',
        printerConf.wifiPort || 9100
      );
      if (!check.valid) {
        setBtScanMsg({ type: 'error', text: check.reason || 'Invalid Wi-Fi printer IP/Port.' });
        return;
      }
    }
    setBtScanMsg(null);
    runTestPrint(printerConf, draftCompanyName || companyName);
    setTestPrintSuccess(true);
    setTimeout(() => setTestPrintSuccess(false), 3000);
  };

  // Biometric & Google Auth State
  const [biometricStatus, setBiometricStatus] = useState<BiometricStatus | null>(null);
  const [bioTesting, setBioTesting] = useState(false);
  const [bioMsg, setBioMsg] = useState<string | null>(null);
  const [bioError, setBioError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(auth.currentUser);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleMsg, setGoogleMsg] = useState<string | null>(null);

  useEffect(() => {
    checkBiometricSupport().then(status => setBiometricStatus(status));
    const unsubscribe = onAuthStateChanged(auth, user => setCurrentUser(user));
    return () => unsubscribe();
  }, []);

  const handleTestBiometric = async () => {
    setBioTesting(true);
    setBioMsg(null);
    setBioError(null);
    try {
      const res = await authenticateWithFingerprint(currentUser?.email || 'umarzaman7777777@gmail.com');
      if (res.success) {
        setBioMsg('Fingerprint sensor confirmed and ready.');
        const updated = await checkBiometricSupport();
        setBiometricStatus(updated);
      } else {
        setBioError(res.message);
      }
    } catch (e: any) {
      setBioError(e?.message || 'Biometric scan error');
    } finally {
      setBioTesting(false);
    }
  };

  const handleClearBiometrics = () => {
    clearBiometricEnrollment();
    checkBiometricSupport().then(status => setBiometricStatus(status));
    setBioMsg('Fingerprint enrollment cleared from this device.');
  };

  const handleTestGoogle = async () => {
    setGoogleLoading(true);
    setGoogleMsg(null);
    try {
      const res = await performUniversalGoogleSignIn({
        preferredEmail: currentUser?.email || 'umarzaman7777777@gmail.com'
      });
      setGoogleMsg(`Authenticated with Google: ${res.userEmail || currentUser?.email || 'Verified'}`);
    } catch (e: any) {
      setGoogleMsg(`Authentication notice: ${e.message || 'Authorization was closed or cancelled.'}`);
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOut(auth);
    setGoogleMsg('Google account signed out from this terminal.');
  };

  // Sync Diagnostics & Manual Exports
  const isFirebaseUnreachable =
    !isOnline || syncState === 'offline' || syncState === 'error' || settingsPingLatency === -1;
  const metrics = appState ? calculateDatabaseMetrics(appState) : null;
  const ownerAccount = currentUser?.email || 'umarzaman7777777@gmail.com';

  const handleExportJSON = () => {
    if (!appState) return;
    exportLocalDatabaseJSON(appState, ownerAccount, terminalId || 'default_terminal', !isFirebaseUnreachable);
    setSettingsExportNotice(`Full JSON snapshot exported (${metrics?.totalRecords || 0} records).`);
    setTimeout(() => setSettingsExportNotice(null), 4000);
  };

  const handleExportSQL = () => {
    if (!appState) return;
    exportLocalDatabaseSQL(appState, ownerAccount);
    setSettingsExportNotice('Relational ANSI SQL dump generated and downloaded.');
    setTimeout(() => setSettingsExportNotice(null), 4000);
  };

  const handlePingFirebase = async () => {
    setIsSettingsPinging(true);
    const start = performance.now();
    try {
      const syncDocRef = doc(db, 'sync_states', 'falcon_workshop');
      await getDoc(syncDocRef);
      setSettingsPingLatency(Math.round(performance.now() - start));
    } catch {
      setSettingsPingLatency(-1);
    } finally {
      setIsSettingsPinging(false);
    }
  };

  const handleCopySyncReport = () => {
    if (!appState) return;
    const reportText = generateSyncDiagnosticReport({
      appState,
      syncState: syncState || 'synced',
      isOnline: isOnline !== false,
      pingLatency: settingsPingLatency,
      lastSyncTime,
      terminalId: terminalId || 'terminal_01',
      terminalName: terminalName || 'Counter Terminal',
      pendingQueueCount: pendingQueueCount || 0,
      syncErrorMsg,
      userEmail: ownerAccount
    });
    navigator.clipboard.writeText(reportText).then(() => {
      setCopiedSettingsReport(true);
      setTimeout(() => setCopiedSettingsReport(false), 3000);
    });
  };

  // Lock Screen Logo state
  const [logoAsset] = useState<string>(() => {
    const saved = localStorage.getItem('falcon_logo_asset');
    return saved || '/falcon-theme-rod-logo.svg';
  });
  const logoPosition = visualSettings.lockLogoPosition || 'inline';
  const customHeight = typeof visualSettings.lockLogoHeight === 'number' ? visualSettings.lockLogoHeight : 30;
  const logoVariant = visualSettings.lockLogoVariant || 'image';
  const logoFrame = visualSettings.lockLogoFrame || 'badge';
  const logoAlignment = visualSettings.lockLogoAlignment || 'center';
  const activeLogoTheme = visualSettings.logoTheme || 'amber';
  const currentColor = LOGO_THEME_OPTIONS.find(o => o.id === activeLogoTheme)?.color || '#f59e0b';

  const updateLogoSettings = (updates: Partial<VisualSettings>) => {
    onUpdateVisualSettings(updates);
    try {
      const existing = localStorage.getItem('falcon_lock_logo_pref');
      const parsed = existing ? JSON.parse(existing) : {};
      const merged = {
        ...parsed,
        logoPosition: updates.lockLogoPosition ?? logoPosition,
        customHeight: updates.lockLogoHeight ?? customHeight,
        logoVariant: updates.lockLogoVariant ?? logoVariant,
        logoFrame: updates.lockLogoFrame ?? logoFrame,
        logoAlignment: updates.lockLogoAlignment ?? logoAlignment,
        activeLogoTheme: updates.logoTheme ?? activeLogoTheme
      };
      localStorage.setItem('falcon_lock_logo_pref', JSON.stringify(merged));
    } catch {
      // ignore storage quota errors
    }
  };

  const handleStepResize = (delta: number) => {
    updateLogoSettings({ lockLogoHeight: Math.max(18, Math.min(130, customHeight + delta)) });
  };

  const handleExecuteResetDefaults = () => {
    const defaultName = 'Falcon Rod Maker';
    const defaultTagline = 'Fan Accessories & Rod Specialist — Gujrat, Pakistan';
    const defaultVisual: Partial<VisualSettings> = {
      theme: 'dark',
      logoTheme: 'amber',
      showBlueprintGrid: true,
      blueprintGridScale: 20,
      backgroundStyle: 'blueprint',
      backgroundIntensity: 'balanced',
      density: 'comfortable',
      fontSize: 'normal',
      reduceMotion: false,
      hapticFeedback: true,
      hapticAudio: true,
      lockLogoPosition: 'inline',
      lockLogoHeight: 30,
      lockLogoVariant: 'image',
      lockLogoFrame: 'badge',
      lockLogoAlignment: 'center',
      overviewQuickActions: undefined
    };

    setDraftCompanyName(defaultName);
    setDraftCompanyTagline(defaultTagline);
    onUpdateBranding(defaultName, defaultTagline);
    onUpdateVisualSettings(defaultVisual);

    try {
      localStorage.setItem(
        'falcon_lock_logo_pref',
        JSON.stringify({
          logoPosition: 'inline',
          customHeight: 30,
          logoVariant: 'image',
          logoFrame: 'badge',
          logoAlignment: 'center',
          activeLogoTheme: 'amber'
        })
      );
    } catch {
      // ignore
    }

    const updated = persistStateDirectly({
      companyName: defaultName,
      companyTagline: defaultTagline,
      exportCompanyName: defaultName,
      visualSettings: defaultVisual
    });
    onForceSyncNow?.(updated || undefined);
    setConfirmResetOpen(false);
    triggerHaptic('success');
    showSavedBanner('Settings restored to factory defaults.');
  };

  const themes: { id: ThemeMode; name: string; desc: string; bg: string; border: string }[] = [
    {
      id: 'dark',
      name: 'Industrial Charcoal',
      desc: 'Warm gunmetal slate with high-visibility amber accents',
      bg: '#1C1F22',
      border: '#F5B700'
    },
    {
      id: 'light',
      name: 'Clean Daylight',
      desc: 'Crisp high-contrast light surface for bright factory floors',
      bg: '#F3F1EC',
      border: '#DFA000'
    },
    {
      id: 'blue',
      name: 'Technical Blueprint',
      desc: 'Draftsman navy canvas with precision cyan guides',
      bg: '#0a192f',
      border: '#38bdf8'
    },
    {
      id: 'retro',
      name: 'Foundry Amber',
      desc: 'Deep furnace dark finish with molten orange accents',
      bg: '#1a1005',
      border: '#fb923c'
    },
    {
      id: 'minimal',
      name: 'Obsidian Minimal',
      desc: 'Razor-sharp monochrome high-contrast layout',
      bg: '#09090b',
      border: '#e4e4e7'
    }
  ];

  const quickActionsMap = useMemo(
    () => getResolvedQuickActionsMap(visualSettings),
    [visualSettings]
  );
  const visibleQuickActionsCount = useMemo(
    () => getVisibleQuickActionCount(visualSettings),
    [visualSettings]
  );

  const handleToggleQuickAction = (actionId: OverviewQuickActionId) => {
    const nextMap = {
      ...quickActionsMap,
      [actionId]: !quickActionsMap[actionId]
    };
    onUpdateVisualSettings({ overviewQuickActions: nextMap });
    triggerHaptic('click');
  };

  const handleApplyQuickActionPreset = (preset: 'all' | 'core' | 'finance') => {
    const nextMap = {} as Record<OverviewQuickActionId, boolean>;
    const coreSet = new Set<OverviewQuickActionId>(['book_order', 'add_product', 'record_payment', 'generate_report']);
    const financeSet = new Set<OverviewQuickActionId>(['record_payment', 'generate_report', 'daily_expense', 'customer_khata']);
    OVERVIEW_QUICK_ACTIONS.forEach(item => {
      if (preset === 'all') nextMap[item.id] = true;
      else if (preset === 'core') nextMap[item.id] = coreSet.has(item.id);
      else nextMap[item.id] = financeSet.has(item.id);
    });
    onUpdateVisualSettings({ overviewQuickActions: nextMap });
    triggerHaptic('success');
    showSavedBanner(
      preset === 'all'
        ? 'All Overview quick actions enabled.'
        : preset === 'core'
        ? 'Core workflow actions preset applied.'
        : 'Finance & payments quick actions preset applied.'
    );
  };

  const getQuickActionIcon = (id: OverviewQuickActionId) => {
    switch (id) {
      case 'book_order':
        return PlusCircle;
      case 'add_product':
        return PackagePlus;
      case 'record_payment':
        return Banknote;
      case 'generate_report':
        return FileBarChart2;
      case 'gate_passes':
        return Truck;
      case 'inward_pipe':
        return Boxes;
      case 'daily_expense':
        return Receipt;
      case 'customer_khata':
        return Layers;
      case 'labour_wages':
        return Users;
      case 'batch_tracking':
        return Layers;
      case 'investments':
        return Landmark;
      case 'sms_hub':
        return MessageSquare;
    }
  };

  // Category navigation model (desktop rail + mobile pill strip)
  const navItems: {
    id: SettingsSectionId;
    label: string;
    group: 'workspace' | 'hardware' | 'system';
    icon: React.ComponentType<{ size?: number; className?: string }>;
    dirty?: boolean;
    badge?: string;
    hidden?: boolean;
  }[] = [
    { id: 'all', label: 'Overview & Quick Controls', group: 'workspace', icon: LayoutGrid },
    {
      id: 'quick_actions',
      label: 'Quick Action Configuration',
      group: 'workspace',
      icon: Zap,
      badge: `${visibleQuickActionsCount}/${OVERVIEW_QUICK_ACTIONS.length}`
    },
    { id: 'branding', label: 'Business Identity', group: 'workspace', icon: Building, dirty: isBrandingDirty },
    { id: 'visual_studio', label: 'Visual Studio & Theme', group: 'workspace', icon: Palette },
    { id: 'logo', label: 'Lock Screen Logo', group: 'workspace', icon: MoveHorizontal },
    { id: 'printer', label: 'Thermal & Network Printer', group: 'hardware', icon: Printer },
    { id: 'export_studio', label: 'PDF & JPG Export Studio', group: 'hardware', icon: FileDown },
    {
      id: 'certification',
      label: 'Stamp & Signature Studio',
      group: 'hardware',
      icon: Stamp,
      badge: sigAssets.signatureUrl && sigAssets.stampUrl ? 'Ready' : undefined
    },
    { id: 'security', label: 'Security, PIN & Biometrics', group: 'system', icon: ShieldCheck, dirty: isSecurityDirty },
    { id: 'permissions', label: 'Mobile Permissions', group: 'system', icon: Smartphone },
    { id: 'sync', label: 'Cloud Sync & Backup', group: 'system', icon: Database },
    {
      id: 'debug_logs',
      label: 'OAuth Debug Logs',
      group: 'system',
      icon: Bug,
      badge: oauthDebugLogsCount > 0 ? String(oauthDebugLogsCount) : undefined,
      hidden: !(showHiddenDebugTab || oauthDebugLogsCount > 0 || activeSection === 'debug_logs')
    }
  ];

  const isSearching = settingsSearch.trim().length > 0;
  const searchQuery = settingsSearch.trim().toLowerCase();

  const shouldRenderSection = (sectionId: Exclude<SettingsSectionId, 'all'>): boolean => {
    if (isSearching) {
      return SECTION_SEARCH_INDEX[sectionId].includes(searchQuery);
    }
    return activeSection === sectionId;
  };

  const visibleSearchMatchesCount = useMemo(() => {
    if (!isSearching) return 0;
    return (Object.keys(SECTION_SEARCH_INDEX) as Exclude<SettingsSectionId, 'all'>[]).filter(id => {
      if (id === 'debug_logs' && !(showHiddenDebugTab || oauthDebugLogsCount > 0)) return false;
      return SECTION_SEARCH_INDEX[id].includes(searchQuery);
    }).length;
  }, [isSearching, searchQuery, showHiddenDebugTab, oauthDebugLogsCount]);

  return (
    <div className="space-y-5 max-w-6xl max-w-full overflow-x-hidden break-words mx-auto pb-16">
      {/* Top Header Strip */}
      <div className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[var(--yellow)]/15 border border-[var(--yellow)]/35 flex items-center justify-center shrink-0">
            <img
              src="/falcon-theme-rod-logo.svg"
              alt="Falcon Rod Maker"
              className="h-7 w-auto object-contain select-none"
            />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-[var(--text)] tracking-tight flex items-center gap-2">
              <span>Settings & Terminal Preferences</span>
              <Settings size={17} className="text-[var(--yellow)] shrink-0" />
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-dim)] mt-0.5">
              <span className="font-medium text-[var(--text)] truncate max-w-[220px]">{companyName}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{visualSettings.theme || 'dark'} theme</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums uppercase">{printerConf.connectionType} ({printerConf.paperSize})</span>
              <span aria-hidden="true">·</span>
              <span className={isFirebaseUnreachable ? 'text-amber-400' : 'text-emerald-400'}>
                {isFirebaseUnreachable ? 'Offline Safe Mode' : 'Cloud Connected'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowHiddenDebugTab(prev => !prev);
              setActiveSection(prev => (prev === 'debug_logs' ? 'all' : 'debug_logs'));
              setSettingsSearch('');
            }}
            className={`px-3 py-2 rounded-xl border text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeSection === 'debug_logs'
                ? 'bg-purple-500/20 text-purple-300 border-purple-500/45'
                : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
            title="Inspect OAuth and Workspace sync logs"
          >
            <Bug size={14} className={oauthDebugLogsCount > 0 ? 'text-rose-400' : 'text-purple-400'} />
            <span>Debug Logs</span>
            {oauthDebugLogsCount > 0 && (
              <span className="font-mono tabular-nums text-[11px] text-rose-400 font-bold">
                ({oauthDebugLogsCount})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onLockTerminal}
            className="px-3 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Lock size={14} className="text-[var(--yellow)]" />
            <span>Lock Terminal</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="px-3 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-rose-400/60 text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw size={14} />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            onClick={handleSaveAllSettings}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              isDirty
                ? 'bg-[var(--yellow)] hover:opacity-90 text-black shadow-sm'
                : 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/25'
            }`}
          >
            {isDirty ? <Save size={14} /> : <CheckCircle2 size={14} />}
            <span>{isDirty ? `Save All (${dirtySections.length})` : 'Save & Sync All'}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {saveBannerMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-xs sm:text-sm font-medium flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{saveBannerMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveBannerMsg(null)}
            className="p-1 rounded hover:bg-black/15 shrink-0 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Search Bar + Mobile Category Tabs */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
          <input
            type="text"
            value={settingsSearch}
            onChange={e => setSettingsSearch(e.target.value)}
            placeholder="Search any setting (e.g. PIN, bluetooth, logo, theme, blueprint grid, paper size, backup)..."
            className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl pl-10 pr-24 py-2.5 text-xs sm:text-sm text-[var(--text)] placeholder-[var(--text-dim)] focus:outline-none focus:border-[var(--yellow)] transition-colors"
          />
          {settingsSearch && (
            <button
              type="button"
              onClick={() => setSettingsSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg text-xs text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)] cursor-pointer"
            >
              Clear ({visibleSearchMatchesCount})
            </button>
          )}
        </div>

        {/* Mobile / Tablet Category Navigation Strip */}
        {!isSearching && (
          <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {navItems
              .filter(n => !n.hidden)
              .map(item => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                        : 'bg-[var(--panel)] text-[var(--text-dim)] border-[var(--steel-line)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon size={14} />
                    <span>{item.label}</span>
                    {item.dirty && !active && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                    )}
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {/* Main Master-Detail Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)] gap-5 items-start">
        {/* Desktop Left Navigation Rail */}
        {!isSearching && (
          <aside className="hidden lg:flex flex-col gap-4 rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-3 sticky top-4">
            {(
              [
                { group: 'workspace', title: 'Workspace & Look' },
                { group: 'hardware', title: 'Printing & Exports' },
                { group: 'system', title: 'Security & Cloud' }
              ] as const
            ).map(groupMeta => {
              const itemsInGroup = navItems.filter(n => n.group === groupMeta.group && !n.hidden);
              if (itemsInGroup.length === 0) return null;
              return (
                <div key={groupMeta.group} className="space-y-1">
                  <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-dim)]">
                    {groupMeta.title}
                  </div>
                  {itemsInGroup.map(item => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveSection(item.id)}
                        className={`w-full px-3 py-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--yellow)] text-black font-bold shadow-xs'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon size={15} className="shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.dirty && !active && (
                          <span className="text-[10px] font-mono text-amber-400 shrink-0">Edited</span>
                        )}
                        {item.badge && (
                          <span
                            className={`text-[10px] font-mono tabular-nums shrink-0 ${
                              active ? 'text-black/80' : 'text-rose-400'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </aside>
        )}

        {/* Active Configuration Panels */}
        <div className={`space-y-5 min-w-0 ${isSearching ? 'lg:col-span-2' : ''}`}>
          {/* ========================================================================= */}
          {/* OVERVIEW & QUICK CONTROLS (Landing Dashboard)                             */}
          {/* ========================================================================= */}
          {!isSearching && activeSection === 'all' && (
            <div className="space-y-5">
              {/* Quick Controls Row */}
              <div className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[var(--text)]">Quick Terminal Controls</h2>
                    <p className="text-xs text-[var(--text-dim)] mt-0.5">
                      Adjust the most common settings directly or select a category to configure in detail.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRunTestPrint}
                    className="px-3 py-1.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Printer size={13} className="text-[var(--yellow)]" />
                    <span>{testPrintSuccess ? 'Test Ticket Sent' : 'Quick Test Print'}</span>
                  </button>
                </div>

                {/* Instant Theme Strip */}
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-[var(--text-dim)] block">Workspace Theme</span>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {themes.map(tOpt => {
                      const active = visualSettings.theme === tOpt.id;
                      return (
                        <button
                          key={tOpt.id}
                          type="button"
                          onClick={() => onUpdateVisualSettings({ theme: tOpt.id })}
                          className={`px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                            active
                              ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 text-[var(--text)] font-bold'
                              : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0"
                            style={{ backgroundColor: tOpt.bg }}
                          />
                          <span className="text-xs truncate">{tOpt.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Quick Toggles Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateVisualSettings({ showBlueprintGrid: !visualSettings.showBlueprintGrid })
                    }
                    className="p-3 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)]/60 text-left flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[var(--text)]">CAD Blueprint Grid</div>
                      <div className="text-[11px] text-[var(--text-dim)] font-mono tabular-nums mt-0.5">
                        {visualSettings.showBlueprintGrid
                          ? `On · ${visualSettings.blueprintGridScale || 20}px pitch`
                          : 'Disabled'}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold ${
                        visualSettings.showBlueprintGrid ? 'text-sky-400' : 'text-[var(--text-dim)]'
                      }`}
                    >
                      {visualSettings.showBlueprintGrid ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateVisualSettings({
                        density: visualSettings.density === 'compact' ? 'comfortable' : 'compact'
                      })
                    }
                    className="p-3 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)]/60 text-left flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[var(--text)]">Table Density</div>
                      <div className="text-[11px] text-[var(--text-dim)] capitalize mt-0.5">
                        {visualSettings.density || 'comfortable'} spacing
                      </div>
                    </div>
                    <span className="text-[11px] font-bold text-[var(--yellow)] capitalize">
                      {visualSettings.density || 'comfortable'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateVisualSettings({ hapticFeedback: visualSettings.hapticFeedback === false })
                    }
                    className="p-3 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)]/60 text-left flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[var(--text)]">Shopfloor Haptics</div>
                      <div className="text-[11px] text-[var(--text-dim)] mt-0.5">
                        Vibration & tactile feedback
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold ${
                        visualSettings.hapticFeedback !== false ? 'text-emerald-400' : 'text-[var(--text-dim)]'
                      }`}
                    >
                      {visualSettings.hapticFeedback !== false ? 'ACTIVE' : 'MUTED'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Section Directory Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {[
                  {
                    id: 'quick_actions' as const,
                    title: 'Quick Action Configuration',
                    summary: `${visibleQuickActionsCount} of ${OVERVIEW_QUICK_ACTIONS.length} Overview shortcuts visible`,
                    icon: Zap,
                    color: 'text-[var(--yellow)]'
                  },
                  {
                    id: 'branding' as const,
                    title: 'Business Identity & Invoices',
                    summary: `${draftCompanyName} · ${draftCompanyTagline || 'Workshop tagline'}`,
                    icon: Building,
                    color: 'text-amber-400',
                    dirty: isBrandingDirty
                  },
                  {
                    id: 'visual_studio' as const,
                    title: 'Visual Studio & Appearance',
                    summary: `${themes.find(t => t.id === visualSettings.theme)?.name || 'Charcoal'} · Accent: ${activeLogoTheme}`,
                    icon: Palette,
                    color: 'text-cyan-400'
                  },
                  {
                    id: 'logo' as const,
                    title: 'Lock Screen Logo & Emblem',
                    summary: `${logoPosition === 'inline' ? 'Inline' : 'Stacked'} · ${customHeight}px · ${logoFrame}`,
                    icon: MoveHorizontal,
                    color: 'text-amber-400'
                  },
                  {
                    id: 'printer' as const,
                    title: 'Thermal & Network Printer',
                    summary: `${printerConf.connectionType.toUpperCase()} · ${printerConf.paperSize} · ${printerConf.printCopies || 1} copy`,
                    icon: Printer,
                    color: 'text-blue-400'
                  },
                  {
                    id: 'export_studio' as const,
                    title: 'PDF & JPG Export Studio',
                    summary: `${exportConf.presetId} theme · ${exportConf.paperSize.toUpperCase()} · ${exportConf.orientation}`,
                    icon: FileDown,
                    color: 'text-amber-400'
                  },
                  {
                    id: 'certification' as const,
                    title: 'Company Stamp & Official Signature',
                    summary: `${sigAssets.signatureUrl ? 'Signature ready' : 'No signature'} · ${sigAssets.stampUrl ? 'Stamp ready' : 'No stamp'}`,
                    icon: Stamp,
                    color: 'text-emerald-400'
                  },
                  {
                    id: 'security' as const,
                    title: 'Security PIN & Biometrics',
                    summary: `PIN set · Autolock ${selectedAutolockSec === 0 ? 'Off' : `${Math.round(selectedAutolockSec / 60)}m`} · ${biometricStatus?.hasPlatformSensor ? 'Biometric Ready' : 'Standby'}`,
                    icon: ShieldCheck,
                    color: 'text-emerald-400',
                    dirty: isSecurityDirty
                  },
                  {
                    id: 'permissions' as const,
                    title: 'Mobile Permissions Hub',
                    summary: 'Push notifications, camera scanner, storage & voice controls',
                    icon: Smartphone,
                    color: 'text-sky-400'
                  },
                  {
                    id: 'sync' as const,
                    title: 'Cloud Sync & Backup Portal',
                    summary: `${metrics?.totalRecords || 0} records · Queue: ${pendingQueueCount} · ${isFirebaseUnreachable ? 'Offline' : 'Connected'}`,
                    icon: Database,
                    color: 'text-sky-400'
                  }
                ].map(card => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setActiveSection(card.id)}
                      className="p-4 rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] hover:border-[var(--yellow)]/60 hover:bg-[var(--panel-raised)]/60 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={`p-2.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] shrink-0 ${card.color}`}>
                          <Icon size={18} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[var(--text)] group-hover:text-[var(--yellow)] transition-colors">
                              {card.title}
                            </span>
                            {card.dirty && (
                              <span className="text-[10px] font-mono text-amber-400 font-semibold">
                                · Unsaved
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-dim)] truncate mt-0.5">{card.summary}</p>
                        </div>
                      </div>
                      <ArrowRight
                        size={15}
                        className="text-[var(--text-dim)] group-hover:text-[var(--yellow)] group-hover:translate-x-0.5 transition-all shrink-0"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Search Empty State */}
          {isSearching && visibleSearchMatchesCount === 0 && (
            <div className="p-10 rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] text-center space-y-2">
              <Search size={24} className="mx-auto text-[var(--text-dim)] opacity-60" />
              <h3 className="text-sm font-bold text-[var(--text)]">No matching settings found</h3>
              <p className="text-xs text-[var(--text-dim)]">
                Try searching for PIN, theme, printer, logo, paper size, or backup.
              </p>
              <button
                type="button"
                onClick={() => setSettingsSearch('')}
                className="mt-2 px-3.5 py-1.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer"
              >
                Reset Search
              </button>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SECTION: QUICK ACTION CONFIGURATION (OVERVIEW DASHBOARD SHORTCUTS)        */}
          {/* ========================================================================= */}
          {shouldRenderSection('quick_actions') && (
            <section
              id="section-quick_actions"
              className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[var(--yellow)]/10 border border-[var(--yellow)]/30 text-[var(--yellow)]">
                    <Zap size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Quick Action Configuration
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Choose which workflow shortcuts appear in the Quick Actions bar on the Overview dashboard.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono tabular-nums font-semibold text-[var(--text)]">
                    {visibleQuickActionsCount} / {OVERVIEW_QUICK_ACTIONS.length} Visible
                  </span>
                  <span aria-hidden="true" className="text-[var(--text-dim)]">·</span>
                  <span className="text-emerald-400 font-medium flex items-center gap-1">
                    <CheckCircle2 size={14} /> Auto-saved live
                  </span>
                </div>
              </div>

              {/* Preset Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <span className="text-xs font-semibold text-[var(--text-dim)]">
                  Quick Presets:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleApplyQuickActionPreset('all')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
                  >
                    Show All ({OVERVIEW_QUICK_ACTIONS.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyQuickActionPreset('core')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] hover:border-sky-400 text-xs font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
                  >
                    Focused Core (4)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyQuickActionPreset('finance')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] bg-[var(--panel)] hover:border-emerald-400 text-xs font-semibold text-[var(--text)] transition cursor-pointer whitespace-nowrap"
                  >
                    Finance & Reports (4)
                  </button>
                </div>
              </div>

              {/* Warning if all shortcuts are hidden */}
              {visibleQuickActionsCount === 0 && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-400 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="shrink-0" />
                    <span>All Overview quick actions are currently hidden. Enable at least one action below to restore the bar on your Overview dashboard.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleApplyQuickActionPreset('all')}
                    className="px-2.5 py-1 rounded-lg bg-[var(--yellow)] text-black font-bold text-xs cursor-pointer whitespace-nowrap"
                  >
                    Restore All
                  </button>
                </div>
              )}

              {/* Grouped Action Visibility Toggles */}
              {(['Sales & Orders', 'Finance & Reports', 'Factory & Stock'] as const).map(category => {
                const categoryItems = OVERVIEW_QUICK_ACTIONS.filter(item => item.category === category);
                return (
                  <div key={category} className="space-y-2.5">
                    <div className="text-xs font-semibold text-[var(--text-dim)] flex items-center justify-between">
                      <span>{category}</span>
                      <span className="font-mono tabular-nums text-[11px]">
                        {categoryItems.filter(item => quickActionsMap[item.id]).length}/{categoryItems.length} active
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {categoryItems.map(item => {
                        const Icon = getQuickActionIcon(item.id);
                        const enabled = quickActionsMap[item.id];
                        return (
                          <div
                            key={item.id}
                            onClick={() => handleToggleQuickAction(item.id)}
                            className={`p-3.5 rounded-xl border transition flex items-center justify-between gap-3 cursor-pointer ${
                              enabled
                                ? 'bg-[var(--panel-raised)] border-[var(--yellow)]/45 hover:border-[var(--yellow)]'
                                : 'bg-[var(--panel-raised)]/40 border-[var(--steel-line)] opacity-75 hover:opacity-100'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <div
                                className={`p-2 rounded-lg border shrink-0 transition ${
                                  enabled
                                    ? 'bg-[var(--yellow)]/15 border-[var(--yellow)]/35 text-[var(--yellow)]'
                                    : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                                }`}
                              >
                                <Icon size={16} />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs sm:text-sm font-bold text-[var(--text)]">
                                    {item.label}
                                  </span>
                                  <span className="font-serif text-[11px] text-[var(--text-dim)]">
                                    {item.urduLabel}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[var(--text-dim)] mt-0.5 leading-snug">
                                  {item.description}
                                </p>
                                <div className="text-[10px] font-mono text-[var(--text-dim)]/80 mt-1">
                                  Opens: {item.targetLabel}
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={enabled}
                              aria-label={`Toggle ${item.label} on Overview dashboard`}
                              onClick={e => {
                                e.stopPropagation();
                                handleToggleQuickAction(item.id);
                              }}
                              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                                enabled ? 'bg-emerald-500' : 'bg-zinc-600'
                              }`}
                            >
                              <span
                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                                  enabled ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Live Overview Bar Preview */}
              <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text)]">Overview Command Bar Preview</span>
                  <span className="font-mono tabular-nums text-[11px] text-[var(--text-dim)]">
                    {visibleQuickActionsCount} visible tile{visibleQuickActionsCount === 1 ? '' : 's'}
                  </span>
                </div>
                {visibleQuickActionsCount > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {OVERVIEW_QUICK_ACTIONS.filter(item => quickActionsMap[item.id]).map(item => {
                      const Icon = getQuickActionIcon(item.id);
                      return (
                        <div
                          key={item.id}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-xs font-semibold text-[var(--text)]"
                        >
                          <Icon size={13} className="text-[var(--yellow)] shrink-0" />
                          <span>{item.label}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-dim)]">
                    No shortcuts selected — Overview command bar will collapse cleanly.
                  </p>
                )}
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: BUSINESS BRANDING & INVOICE HEADERS                              */}
          {/* ========================================================================= */}
          {shouldRenderSection('branding') && (
            <section id="section-branding" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-400/10 border border-amber-400/30 text-amber-400">
                    <Building size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Business Identity & Invoice Headers
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Displayed across printed invoices, PDF/JPG exports, and the terminal lock screen.
                    </p>
                  </div>
                </div>
                {isBrandingDirty && (
                  <span className="text-xs font-semibold text-amber-400">Unsaved draft</span>
                )}
              </div>

              {/* Live Header Preview */}
              <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-dim)]">Live Invoice Header Preview</span>
                <div className="text-base sm:text-lg font-bold text-[var(--text)]">
                  {draftCompanyName || 'Falcon Rod Maker'}
                </div>
                <div className="text-xs text-[var(--yellow)] font-medium">
                  {draftCompanyTagline || 'Fan Accessories & Rod Specialist — Gujrat, Pakistan'}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                    Company / Workshop Name
                  </label>
                  <input
                    type="text"
                    value={draftCompanyName}
                    onChange={e => setDraftCompanyName(e.target.value)}
                    placeholder="e.g. Falcon Rod Maker"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                    Location / Specialty Tagline
                  </label>
                  <input
                    type="text"
                    value={draftCompanyTagline}
                    onChange={e => setDraftCompanyTagline(e.target.value)}
                    placeholder="e.g. Fan Accessories & Rod Specialist — Gujrat"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] transition-colors"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-dim)]">
                  {isBrandingDirty
                    ? 'Click Save Identity to update receipts and cloud storage.'
                    : 'Branding matches saved device storage.'}
                </span>
                <button
                  type="button"
                  onClick={handleSaveBranding}
                  className="px-4 py-2 rounded-xl bg-[var(--yellow)] hover:opacity-90 text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Save size={14} />
                  <span>Save Identity</span>
                </button>
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: VISUAL STUDIO & ENVIRONMENT THEMES                               */}
          {/* ========================================================================= */}
          {shouldRenderSection('visual_studio') && (
            <section id="section-visual_studio" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-cyan-400/10 border border-cyan-400/30 text-cyan-400">
                    <Palette size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Visual Studio & Workspace Appearance
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Changes apply live to your workspace and save automatically to device storage.
                    </p>
                  </div>
                </div>
                <span className="text-xs text-emerald-400 font-medium flex items-center gap-1">
                  <CheckCircle2 size={14} /> Auto-saved live
                </span>
              </div>

              {/* Theme Archetypes */}
              <div className="space-y-3">
                <label className="text-xs font-semibold text-[var(--text)] block">
                  Workspace Environment Theme
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {themes.map(tOption => {
                    const isSelected = visualSettings.theme === tOption.id;
                    const isLightCard = tOption.id === 'light';
                    return (
                      <button
                        key={tOption.id}
                        type="button"
                        onClick={() => onUpdateVisualSettings({ theme: tOption.id })}
                        style={{ backgroundColor: tOption.bg }}
                        className={`p-4 rounded-xl border-2 text-left cursor-pointer transition flex flex-col justify-between min-h-[112px] ${
                          isSelected
                            ? 'border-[var(--yellow)] ring-2 ring-[var(--yellow)]/30 shadow-md'
                            : 'border-[var(--steel-line)] opacity-85 hover:opacity-100'
                        }`}
                      >
                        <div>
                          <div
                            className={`font-bold text-xs flex items-center justify-between ${
                              isLightCard ? 'text-slate-900' : 'text-white'
                            }`}
                          >
                            <span>{tOption.name}</span>
                            {isSelected && <Check size={14} className="text-amber-500 shrink-0" />}
                          </div>
                          <div
                            className={`text-[11px] mt-1 leading-snug ${
                              isLightCard ? 'text-slate-600' : 'text-zinc-400'
                            }`}
                          >
                            {tOption.desc}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 pt-2">
                          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: tOption.border }} />
                          <span className={`text-[10px] font-medium ${isLightCard ? 'text-slate-700' : 'text-zinc-400'}`}>
                            Accent Swatch
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Logo & Accent Glow Themes */}
              <div className="space-y-3">
                <label className="text-xs font-semibold text-[var(--text)] block">
                  Primary Accent & Emblem Color
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {LOGO_THEME_OPTIONS.map(lt => {
                    const isSelected = activeLogoTheme === lt.id;
                    return (
                      <button
                        key={lt.id}
                        type="button"
                        onClick={() => updateLogoSettings({ logoTheme: lt.id })}
                        className={`p-3 rounded-xl border cursor-pointer transition flex items-center justify-between bg-[var(--panel-raised)] hover:border-[var(--yellow)] ${
                          isSelected
                            ? 'border-[var(--yellow)] ring-1 ring-[var(--yellow)]/40 font-bold text-[var(--text)]'
                            : 'border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-4 h-4 rounded-full border border-black/20 shrink-0"
                            style={{ backgroundColor: lt.color }}
                          />
                          <span className="text-xs truncate">{lt.name}</span>
                        </div>
                        {isSelected && <Check size={14} className="text-[var(--yellow)] shrink-0 ml-1" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* App Background Style & Surface Ambience */}
              <div className="p-4 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-xs sm:text-sm text-[var(--text)]">
                      App & Lockscreen Background Ambience
                    </h3>
                    <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
                      Choose the surface texture shown behind workspaces, ledgers, and the login screen.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] p-0.5 text-[11px] font-mono">
                    {(['subtle', 'balanced', 'vivid'] as const).map(lvl => {
                      const activeInt = (visualSettings.backgroundIntensity || 'balanced') === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => onUpdateVisualSettings({ backgroundIntensity: lvl })}
                          className={`px-2 py-1 rounded-md capitalize transition cursor-pointer ${
                            activeInt
                              ? 'bg-[var(--yellow)] text-black font-bold'
                              : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          {lvl}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {[
                    {
                      id: 'blueprint' as const,
                      title: 'CAD Blueprint',
                      desc: 'Drafting pitch grid & technical rulers',
                      previewCls: 'blueprint-grid-overlay'
                    },
                    {
                      id: 'steel_mesh' as const,
                      title: 'Workshop Mesh',
                      desc: 'Fine micro-dot & diagonal steel weave',
                      previewCls: 'bg-overlay-steel'
                    },
                    {
                      id: 'radial_glow' as const,
                      title: 'Accent Horizon',
                      desc: 'Soft radial aura tinted to your emblem',
                      previewCls: 'bg-overlay-gradient'
                    },
                    {
                      id: 'clean_matte' as const,
                      title: 'Crisp Matte',
                      desc: 'Zero-distraction solid workshop canvas',
                      previewCls: 'bg-style-clean-matte'
                    }
                  ].map(opt => {
                    const currentBg = visualSettings.backgroundStyle || (visualSettings.showBlueprintGrid === false ? 'clean_matte' : 'blueprint');
                    const active = currentBg === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdateVisualSettings({
                            backgroundStyle: opt.id,
                            showBlueprintGrid: opt.id === 'blueprint'
                          })
                        }
                        className={`relative overflow-hidden rounded-xl border p-3 text-left transition cursor-pointer flex flex-col justify-between min-h-[82px] bg-[var(--bg)] ${
                          active
                            ? 'border-[var(--yellow)] ring-1 ring-[var(--yellow)]/40 shadow-sm'
                            : 'border-[var(--steel-line)] hover:border-[var(--text-dim)]'
                        }`}
                      >
                        <div className={`absolute inset-0 pointer-events-none opacity-85 ${opt.previewCls}`} />
                        <div className="relative z-10 flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-[var(--text)]">{opt.title}</span>
                          {active && <Check size={13} className="text-[var(--yellow)] shrink-0" />}
                        </div>
                        <span className="relative z-10 text-[10px] text-[var(--text-dim)] leading-snug mt-1">
                          {opt.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Blueprint Grid Overlay Controls */}
              <div className="p-4 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-3">
                    <div
                      className={`p-2.5 rounded-xl border transition ${
                        visualSettings.showBlueprintGrid
                          ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                          : 'bg-[var(--panel)] text-[var(--text-dim)] border-[var(--steel-line)]'
                      }`}
                    >
                      <Grid size={18} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-xs sm:text-sm text-[var(--text)]">
                          CAD Blueprint Grid Overlay
                        </h3>
                        <span className="text-[11px] font-mono text-[var(--text-dim)]">
                          · {visualSettings.showBlueprintGrid ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
                        Technical measurement drafting grid across workspace background.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={!!visualSettings.showBlueprintGrid}
                    onClick={() =>
                      onUpdateVisualSettings({ showBlueprintGrid: !visualSettings.showBlueprintGrid })
                    }
                    className={`relative inline-flex h-7 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      visualSettings.showBlueprintGrid ? 'bg-sky-500' : 'bg-zinc-600'
                    }`}
                  >
                    <span className="sr-only">Toggle Blueprint Grid overlay</span>
                    <span
                      className={`pointer-events-none inline-flex items-center justify-center h-6 w-6 transform rounded-full bg-white shadow transition ${
                        visualSettings.showBlueprintGrid ? 'translate-x-7 text-sky-600' : 'translate-x-0 text-zinc-500'
                      }`}
                    >
                      <Grid size={12} />
                    </span>
                  </button>
                </div>

                {/* Interactive Scaled Preview */}
                <div
                  onClick={() =>
                    onUpdateVisualSettings({ showBlueprintGrid: !visualSettings.showBlueprintGrid })
                  }
                  className={`relative overflow-hidden rounded-xl border p-3 cursor-pointer transition select-none ${
                    visualSettings.showBlueprintGrid
                      ? 'border-sky-500/40 bg-[var(--bg)]'
                      : 'border-[var(--steel-line)] bg-[var(--panel)] opacity-75'
                  }`}
                >
                  <div
                    className={`absolute inset-0 pointer-events-none transition-opacity ${
                      visualSettings.showBlueprintGrid ? 'opacity-100 blueprint-grid-overlay' : 'opacity-20 bg-overlay-grid'
                    }`}
                    style={
                      {
                        '--grid-minor': `${visualSettings.blueprintGridScale || 20}px`,
                        '--grid-major': `${(visualSettings.blueprintGridScale || 20) * 5}px`
                      } as React.CSSProperties
                    }
                  />
                  <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="font-semibold text-[var(--text)]">
                      {visualSettings.showBlueprintGrid
                        ? `CAD Grid (${visualSettings.blueprintGridScale || 20}px minor / ${(visualSettings.blueprintGridScale || 20) * 5}px major)`
                        : 'Grid Disabled (Solid Workspace)'}
                    </span>
                    <span className="text-[11px] text-[var(--text-dim)] flex items-center gap-1.5">
                      <Ruler size={12} className="text-[var(--yellow)]" />
                      <span>~{((visualSettings.blueprintGridScale || 20) * 0.264).toFixed(1)} mm pitch</span>
                    </span>
                  </div>
                </div>

                {/* Scale Slider & Presets */}
                <div className="pt-2 border-t border-[var(--steel-line)] space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                      <Sliders size={13} className="text-sky-400" />
                      Grid Scale Calibration
                    </span>
                    <span className="text-sky-400 font-bold">
                      {visualSettings.blueprintGridScale || 20}px / div
                    </span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="80"
                    step="1"
                    value={visualSettings.blueprintGridScale || 20}
                    onChange={e =>
                      onUpdateVisualSettings({ blueprintGridScale: parseInt(e.target.value, 10) })
                    }
                    className="w-full h-2 rounded-lg bg-[var(--panel)] accent-sky-400 cursor-pointer"
                  />
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[11px]">
                    {[
                      { px: 10, label: 'Micro (2.5mm)' },
                      { px: 20, label: 'Standard (5mm)' },
                      { px: 25, label: '1/4 Inch' },
                      { px: 38, label: '1.0 cm' },
                      { px: 50, label: '1/2 Inch' }
                    ].map(unit => {
                      const isSelected = (visualSettings.blueprintGridScale || 20) === unit.px;
                      return (
                        <button
                          key={unit.px}
                          type="button"
                          onClick={() => onUpdateVisualSettings({ blueprintGridScale: unit.px })}
                          className={`py-1.5 px-2 rounded-lg border text-center font-mono transition cursor-pointer ${
                            isSelected
                              ? 'bg-sky-500/20 border-sky-400 text-sky-300 font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                          }`}
                        >
                          {unit.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Density & Font Scale */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] space-y-1.5">
                  <label className="font-semibold text-[var(--text)] block">Data Table Density</label>
                  <select
                    value={visualSettings.density || 'comfortable'}
                    onChange={e => onUpdateVisualSettings({ density: e.target.value as any })}
                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  >
                    <option value="compact">Compact (High Density Rows)</option>
                    <option value="comfortable">Comfortable (Standard)</option>
                  </select>
                </div>

                <div className="p-3.5 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] space-y-1.5">
                  <label className="font-semibold text-[var(--text)] block">Interface Font Scale</label>
                  <select
                    value={visualSettings.fontSize || 'normal'}
                    onChange={e => onUpdateVisualSettings({ fontSize: e.target.value as any })}
                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--yellow)]"
                  >
                    <option value="small">Small (Industrial Terminal)</option>
                    <option value="normal">Normal (Desktop Standard)</option>
                    <option value="large">Large (High-Visibility Touch)</option>
                  </select>
                </div>
              </div>

              {/* Haptic Feedback Bench */}
              <div className="p-4 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--steel-line)] pb-2.5">
                  <div>
                    <div className="font-bold text-xs sm:text-sm text-[var(--text)]">
                      Haptic & Physical Confirmation
                    </div>
                    <div className="text-[11px] text-[var(--text-dim)]">
                      Vibration motor and tactile audio clicks for busy factory counters
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer bg-[var(--panel)] px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)]">
                      <input
                        type="checkbox"
                        checked={visualSettings.hapticFeedback !== false}
                        onChange={e => onUpdateVisualSettings({ hapticFeedback: e.target.checked })}
                        className="accent-[var(--yellow)] rounded"
                      />
                      <span className="font-medium text-[var(--text)]">Vibration</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer bg-[var(--panel)] px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)]">
                      <input
                        type="checkbox"
                        checked={visualSettings.hapticAudio !== false}
                        onChange={e => onUpdateVisualSettings({ hapticAudio: e.target.checked })}
                        className="accent-[var(--yellow)] rounded"
                      />
                      <span className="font-medium text-[var(--text)]">Audio Click</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => hapticAddToCart()}
                    className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-medium text-[var(--text)] active:scale-95 transition cursor-pointer"
                  >
                    Test Cart Tap
                  </button>
                  <button
                    type="button"
                    onClick={() => hapticTransactionComplete()}
                    className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-emerald-400 text-xs font-medium text-[var(--text)] active:scale-95 transition cursor-pointer"
                  >
                    Test Sale Complete
                  </button>
                  <button
                    type="button"
                    onClick={() => hapticPullComplete()}
                    className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-cyan-400 text-xs font-medium text-[var(--text)] active:scale-95 transition cursor-pointer"
                  >
                    Test Pull Refresh
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: LOCK SCREEN LOGO POSITIONING & RESIZING                           */}
          {/* ========================================================================= */}
          {shouldRenderSection('logo') && (
            <section id="section-logo" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-400/10 border border-amber-400/30 text-amber-400">
                    <MoveHorizontal size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Lock Screen Logo & Emblem Sizing
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Position the workshop crest inline or stacked on the PIN lock screen.
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-[var(--yellow)] font-semibold">
                  {customHeight}px · {logoPosition}
                </span>
              </div>

              {/* Lock Screen Simulated Live Render */}
              <div className="p-4 sm:p-5 bg-[var(--panel-raised)] rounded-xl border border-[var(--steel-line)] flex flex-col items-center justify-center text-center">
                <div className="w-full flex items-center justify-between text-[11px] text-[var(--text-dim)] mb-3">
                  <span>Lock Screen Live Preview</span>
                  <span className="font-mono tabular-nums text-[var(--yellow)]">{customHeight}px height</span>
                </div>

                <div className="w-full max-w-md py-5 px-4 bg-[#1C1F22] rounded-xl border border-slate-700/70 flex items-center justify-center">
                  {logoPosition === 'inline' ? (
                    <div
                      className={`flex items-center ${
                        logoAlignment === 'left' ? 'justify-start w-full' : 'justify-center'
                      } gap-3 max-w-full`}
                    >
                      <div
                        style={{
                          borderColor: logoFrame === 'badge' ? `${currentColor}80` : 'transparent',
                          boxShadow: logoFrame === 'badge' ? `0 4px 14px -2px ${currentColor}33` : 'none'
                        }}
                        className={`inline-flex items-center justify-center shrink-0 transition-all ${
                          logoFrame === 'badge' ? 'bg-white rounded-xl border p-1.5' : 'bg-transparent p-0'
                        }`}
                      >
                        <img
                          src={logoAsset}
                          alt="Falcon Preview"
                          style={{ height: `${customHeight}px`, width: 'auto' }}
                          className="max-w-[180px] object-contain select-none"
                        />
                      </div>
                      <div className="text-left min-w-0">
                        <h3 className="font-bold text-base sm:text-lg text-slate-100 leading-tight truncate">
                          {draftCompanyName || companyName}
                        </h3>
                        <p className="text-[11px] font-mono text-amber-400 truncate mt-0.5">
                          {draftCompanyTagline || companyTagline}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center">
                      <div
                        style={{
                          borderColor: logoFrame === 'badge' ? `${currentColor}80` : 'transparent',
                          boxShadow: logoFrame === 'badge' ? `0 10px 25px -5px ${currentColor}33` : 'none'
                        }}
                        className={`inline-flex items-center justify-center transition-all ${
                          logoFrame === 'badge' ? 'bg-white rounded-2xl border p-3' : 'bg-transparent p-0'
                        }`}
                      >
                        <img
                          src={logoAsset}
                          alt="Falcon Preview"
                          style={{ height: `${customHeight}px`, width: 'auto' }}
                          className="max-w-[220px] object-contain select-none"
                        />
                      </div>
                      <div style={{ height: `${Math.max(4, Math.min(14, customHeight * 0.12))}px` }} />
                      <h3 className="font-bold text-base sm:text-lg text-slate-100">
                        {draftCompanyName || companyName}
                      </h3>
                      <p className="text-[11px] font-mono text-amber-400 mt-0.5">
                        {draftCompanyTagline || companyTagline}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Placement Options */}
              <div className="space-y-3">
                <label className="text-xs font-semibold text-[var(--text)] block">Logo Placement</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    id="settings-btn-pos-inline"
                    onClick={() =>
                      updateLogoSettings({
                        lockLogoPosition: 'inline',
                        lockLogoHeight: customHeight > 48 ? 30 : customHeight
                      })
                    }
                    className={`p-3.5 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                      logoPosition === 'inline'
                        ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 text-[var(--text)] font-bold'
                        : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-1">
                      <span className="flex items-center gap-1.5 text-xs font-bold">
                        <MoveHorizontal size={14} className="text-[var(--yellow)]" />
                        Inline Before App Name
                      </span>
                      {logoPosition === 'inline' && <Check size={14} className="text-[var(--yellow)]" />}
                    </div>
                    <p className="text-[11px] font-normal text-[var(--text-dim)]">
                      Places the compact logo horizontally beside your workshop name.
                    </p>
                  </button>

                  <button
                    type="button"
                    id="settings-btn-pos-stacked"
                    onClick={() =>
                      updateLogoSettings({
                        lockLogoPosition: 'stacked',
                        lockLogoHeight: customHeight < 40 ? 76 : customHeight
                      })
                    }
                    className={`p-3.5 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                      logoPosition === 'stacked'
                        ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 text-[var(--text)] font-bold'
                        : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-1">
                      <span className="flex items-center gap-1.5 text-xs font-bold">
                        <MoveVertical size={14} className="text-[var(--yellow)]" />
                        Stacked Above App Name
                      </span>
                      {logoPosition === 'stacked' && <Check size={14} className="text-[var(--yellow)]" />}
                    </div>
                    <p className="text-[11px] font-normal text-[var(--text-dim)]">
                      Centers a larger emblem above the company header.
                    </p>
                  </button>
                </div>

                {logoPosition === 'inline' && (
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs">
                    <span className="text-[var(--text-dim)]">Inline Row Alignment</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateLogoSettings({ lockLogoAlignment: 'center' })}
                        className={`px-3 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer ${
                          logoAlignment === 'center'
                            ? 'bg-[var(--yellow)] text-black font-bold'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        <AlignCenter size={12} />
                        <span>Centered</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateLogoSettings({ lockLogoAlignment: 'left' })}
                        className={`px-3 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer ${
                          logoAlignment === 'left'
                            ? 'bg-[var(--yellow)] text-black font-bold'
                            : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        <AlignLeft size={12} />
                        <span>Left</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Size Calibration */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[var(--text)]">Logo Height (18px – 130px)</label>
                  <div className="inline-flex items-center bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg p-0.5 font-mono tabular-nums">
                    <button
                      type="button"
                      onClick={() => handleStepResize(-4)}
                      disabled={customHeight <= 18}
                      className="p-1 px-1.5 hover:text-[var(--yellow)] text-[var(--text-dim)] disabled:opacity-30 cursor-pointer"
                    >
                      <Minus size={11} />
                    </button>
                    <span className="px-2 font-bold text-[var(--yellow)] text-xs">{customHeight}px</span>
                    <button
                      type="button"
                      onClick={() => handleStepResize(4)}
                      disabled={customHeight >= 130}
                      className="p-1 px-1.5 hover:text-[var(--yellow)] text-[var(--text-dim)] disabled:opacity-30 cursor-pointer"
                    >
                      <Plus size={11} />
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  min={18}
                  max={130}
                  step={2}
                  value={customHeight}
                  onChange={e => updateLogoSettings({ lockLogoHeight: parseInt(e.target.value, 10) })}
                  className="w-full accent-amber-400 cursor-pointer h-2 bg-[var(--panel-raised)] rounded-lg"
                />

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {[
                    { h: 20, label: '20px', desc: 'Micro' },
                    { h: 28, label: '28px', desc: 'Compact' },
                    { h: 38, label: '38px', desc: 'Inline' },
                    { h: 56, label: '56px', desc: 'Medium' },
                    { h: 80, label: '80px', desc: 'Standard' },
                    { h: 105, label: '105px', desc: 'Hero' }
                  ].map(preset => (
                    <button
                      key={preset.h}
                      type="button"
                      onClick={() => updateLogoSettings({ lockLogoHeight: preset.h })}
                      className={`p-2 rounded-xl border text-center font-mono tabular-nums transition cursor-pointer ${
                        customHeight === preset.h
                          ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 text-[var(--yellow)] font-bold'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <div className="text-xs font-bold">{preset.label}</div>
                      <div className="text-[10px] opacity-75">{preset.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Frame & Variant */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[var(--text)] block">Frame Style</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => updateLogoSettings({ lockLogoFrame: 'badge' })}
                      className={`p-2.5 rounded-xl border text-left text-xs transition flex items-center justify-between cursor-pointer ${
                        logoFrame === 'badge'
                          ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 text-[var(--text)] font-bold'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)]'
                      }`}
                    >
                      <span>Framed Badge</span>
                      {logoFrame === 'badge' && <Check size={13} className="text-[var(--yellow)]" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateLogoSettings({ lockLogoFrame: 'frameless' })}
                      className={`p-2.5 rounded-xl border text-left text-xs transition flex items-center justify-between cursor-pointer ${
                        logoFrame === 'frameless'
                          ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 text-[var(--text)] font-bold'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)]'
                      }`}
                    >
                      <span>Frameless</span>
                      {logoFrame === 'frameless' && <Check size={13} className="text-[var(--yellow)]" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[var(--text)] block">Graphics Variant</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => updateLogoSettings({ lockLogoVariant: 'image' })}
                      className={`p-2.5 rounded-xl border text-left text-xs transition flex items-center justify-between cursor-pointer ${
                        logoVariant === 'image'
                          ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 text-[var(--text)] font-bold'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)]'
                      }`}
                    >
                      <span>Downrod Photo</span>
                      {logoVariant === 'image' && <Check size={13} className="text-[var(--yellow)]" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateLogoSettings({ lockLogoVariant: 'vector' })}
                      className={`p-2.5 rounded-xl border text-left text-xs transition flex items-center justify-between cursor-pointer ${
                        logoVariant === 'vector'
                          ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 text-[var(--text)] font-bold'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)]'
                      }`}
                    >
                      <span>CAD Vector</span>
                      {logoVariant === 'vector' && <Check size={13} className="text-[var(--yellow)]" />}
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: HARDWARE THERMAL & NETWORK PRINTER                               */}
          {/* ========================================================================= */}
          {shouldRenderSection('printer') && (
            <section id="section-printer" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-blue-400/10 border border-blue-400/30 text-blue-400">
                    <Printer size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Hardware Thermal & Network Printer
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Bluetooth ESC/POS discovery, LAN IP socket, USB spooler & thermal roll setup.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRunTestPrint}
                  className="px-4 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs flex items-center gap-1.5 hover:opacity-90 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer size={14} />
                  <span>{testPrintSuccess ? 'Printed!' : 'Test Print Ticket'}</span>
                </button>
              </div>

              {/* Connection Mode Grid */}
              <div className="space-y-3">
                <label className="text-xs font-semibold text-[var(--text)] block">
                  1. Connection Interface
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => handleUpdatePrinter({ connectionType: 'bluetooth' })}
                    className={`p-4 rounded-xl border text-left flex flex-col justify-between gap-2.5 transition cursor-pointer ${
                      printerConf.connectionType === 'bluetooth'
                        ? 'bg-sky-500/15 border-sky-400 ring-1 ring-sky-400/40'
                        : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Bluetooth size={18} className="text-sky-400" />
                      {printerConf.connectionType === 'bluetooth' && <Check size={14} className="text-sky-400" />}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-[var(--text)]">Bluetooth Wireless</h3>
                      <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
                        Portable mobile belt printers (PT-210, MPT-II, POS-58).
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleUpdatePrinter({ connectionType: 'wifi' })}
                    className={`p-4 rounded-xl border text-left flex flex-col justify-between gap-2.5 transition cursor-pointer ${
                      printerConf.connectionType === 'wifi'
                        ? 'bg-amber-400/15 border-amber-400 ring-1 ring-amber-400/40'
                        : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Wifi size={18} className="text-amber-400" />
                      {printerConf.connectionType === 'wifi' && <Check size={14} className="text-amber-400" />}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-[var(--text)]">Wi-Fi / LAN Network</h3>
                      <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
                        Direct socket IP printing over port 9100 on shop router.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleUpdatePrinter({ connectionType: 'wired' })}
                    className={`p-4 rounded-xl border text-left flex flex-col justify-between gap-2.5 transition cursor-pointer ${
                      printerConf.connectionType === 'wired'
                        ? 'bg-emerald-500/15 border-emerald-400 ring-1 ring-emerald-400/40'
                        : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Usb size={18} className="text-emerald-400" />
                      {printerConf.connectionType === 'wired' && <Check size={14} className="text-emerald-400" />}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-[var(--text)]">Wired USB / Spooler</h3>
                      <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
                        Direct USB cable, OTG adapter, or desktop driver queue.
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Connection Specific Inputs */}
              {printerConf.connectionType === 'bluetooth' && (
                <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-sky-500/35 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <Bluetooth size={15} className="text-sky-400" />
                      <span className="font-bold text-[var(--text)]">Bluetooth Device Pairing</span>
                      <span className="text-[11px] font-mono text-sky-400">
                        · {hasActiveBluetoothGattSession() ? 'BLE GATT Connected' : 'OS Spooler Ready'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isScanningBt}
                      onClick={handleScanBluetooth}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400 text-sky-300 hover:bg-sky-500 hover:text-black font-semibold text-xs transition cursor-pointer disabled:opacity-50"
                    >
                      {isScanningBt ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                      <span>{isScanningBt ? 'Scanning...' : 'Scan & Pair Bluetooth'}</span>
                    </button>
                  </div>

                  {btScanMsg && (
                    <div
                      className={`p-2.5 rounded-lg text-xs border ${
                        btScanMsg.type === 'success'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                      }`}
                    >
                      {btScanMsg.text}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-[var(--text-dim)] block mb-1">Device Name</label>
                      <input
                        type="text"
                        value={printerConf.bluetoothDeviceName || ''}
                        onChange={e => handleUpdatePrinter({ bluetoothDeviceName: e.target.value })}
                        placeholder="e.g. PT-210 Mobile Printer"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-[var(--text-dim)] block mb-1">Identifier / MAC</label>
                      <input
                        type="text"
                        value={printerConf.bluetoothDeviceId || ''}
                        onChange={e => handleUpdatePrinter({ bluetoothDeviceId: e.target.value })}
                        placeholder="e.g. BT-THERMAL-5801"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs font-mono text-[var(--text)] focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {printerConf.connectionType === 'wifi' && (() => {
                const wifiCheck = validateWifiPrinterEndpoint(
                  printerConf.wifiIpAddress || '',
                  printerConf.wifiPort || 9100
                );
                return (
                  <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-amber-500/35 space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                      <span className="font-bold text-[var(--text)] flex items-center gap-1.5">
                        <Wifi size={15} className="text-amber-400" />
                        Wi-Fi TCP/IP Endpoint
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          wifiCheck.valid ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {wifiCheck.valid
                          ? `Ready (${printerConf.wifiIpAddress}:${printerConf.wifiPort || 9100})`
                          : 'Invalid Host / Port'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] text-[var(--text-dim)] block mb-1">Printer IP Address</label>
                        <input
                          type="text"
                          value={printerConf.wifiIpAddress || ''}
                          onChange={e => handleUpdatePrinter({ wifiIpAddress: e.target.value })}
                          placeholder="192.168.1.100"
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[var(--text-dim)] block mb-1">Socket Port (Default 9100)</label>
                        <input
                          type="number"
                          value={printerConf.wifiPort || 9100}
                          onChange={e =>
                            handleUpdatePrinter({ wifiPort: parseInt(e.target.value, 10) || 9100 })
                          }
                          className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                        />
                      </div>
                    </div>
                    {!wifiCheck.valid && (
                      <p className="text-xs text-rose-400">{wifiCheck.reason}</p>
                    )}
                  </div>
                );
              })()}

              {printerConf.connectionType === 'wired' && (
                <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-emerald-500/35 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--text)]">
                    <Usb size={15} className="text-emerald-400" />
                    <span>Wired USB & Driver Queue</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-[var(--text-dim)] block mb-1">Port / Spooler</label>
                      <select
                        value={printerConf.wiredPortName || 'USB001 / Direct ESC/POS Driver'}
                        onChange={e => handleUpdatePrinter({ wiredPortName: e.target.value })}
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:border-emerald-400 focus:outline-none"
                      >
                        <option value="USB001 / Direct ESC/POS Driver">USB001 / Direct ESC/POS Driver</option>
                        <option value="USB002 / Secondary Thermal Port">USB002 / Secondary Thermal Port</option>
                        <option value="COM1 / Serial POS">COM1 / Serial POS</option>
                        <option value="COM2 / Serial POS">COM2 / Serial POS</option>
                        <option value="System Default Print Spooler">System Default Print Spooler</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] text-[var(--text-dim)] block mb-1">Hardware Model</label>
                      <input
                        type="text"
                        value={printerConf.printerName || ''}
                        onChange={e => handleUpdatePrinter({ printerName: e.target.value })}
                        placeholder="e.g. Xprinter 80mm / Epson TM-T20"
                        className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:border-emerald-400 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Paper Size & Page Geometry */}
              <div className="space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="text-xs font-semibold text-[var(--text)]">
                    2. Paper Size, Orientation & Scale
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAdvancedPageSetupOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)] text-[var(--yellow)] text-xs font-semibold hover:bg-[var(--yellow)] hover:text-black transition cursor-pointer"
                  >
                    <Sliders size={13} />
                    <span>Open Visual Page Setup</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {Object.values(PAPER_SIZE_SPECS).map(paper => {
                    const isSelected = printerConf.paperSize === paper.id;
                    return (
                      <button
                        key={paper.id}
                        type="button"
                        onClick={() => handleUpdatePrinter({ paperSize: paper.id })}
                        className={`p-3 rounded-xl border text-left flex flex-col justify-between gap-1 transition cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--yellow)]/15 border-[var(--yellow)]'
                            : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono uppercase">
                          <span className={isSelected ? 'text-[var(--yellow)] font-bold' : 'text-[var(--text-dim)]'}>
                            {paper.category}
                          </span>
                          {isSelected && <Check size={13} className="text-[var(--yellow)]" />}
                        </div>
                        <div className="font-bold text-xs text-[var(--text)]">{paper.name}</div>
                        <div className="text-[11px] font-mono tabular-nums text-[var(--text-dim)]">{paper.dimensions}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                    <span className="text-xs font-semibold text-[var(--text)] block">Orientation</span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['portrait', 'landscape'] as const).map(orient => (
                        <button
                          key={orient}
                          type="button"
                          onClick={() => handleUpdatePrinter({ orientation: orient })}
                          className={`p-2 rounded-lg border text-xs font-semibold capitalize transition cursor-pointer ${
                            (printerConf.orientation || 'portrait') === orient
                              ? 'bg-[var(--yellow)]/20 border-[var(--yellow)] text-[var(--text)]'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                          }`}
                        >
                          {orient}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                    <span className="text-xs font-semibold text-[var(--text)] block">Margins</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {(['none', 'compact', 'normal', 'wide'] as const).map(marginKey => (
                        <button
                          key={marginKey}
                          type="button"
                          onClick={() => handleUpdatePrinter({ margins: marginKey })}
                          className={`p-2 rounded-lg border text-center transition cursor-pointer ${
                            (printerConf.margins || 'normal') === marginKey
                              ? 'bg-[var(--yellow)]/20 border-[var(--yellow)] text-[var(--text)] font-bold'
                              : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                          }`}
                        >
                          <div className="text-[11px] capitalize">{marginKey}</div>
                          <div className="text-[9px] font-mono opacity-75">{MARGIN_SPECS[marginKey].css}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[var(--text)]">Scale & Page Fit</span>
                      <span className="text-[var(--yellow)] font-mono tabular-nums font-bold">
                        {printerConf.scale || 100}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={70}
                      max={130}
                      step={5}
                      value={printerConf.scale || 100}
                      onChange={e => handleUpdatePrinter({ scale: parseInt(e.target.value, 10) })}
                      className="w-full accent-amber-400 h-1.5 bg-[var(--panel)] rounded-lg cursor-pointer"
                    />
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2">
                    <span className="text-xs font-semibold text-[var(--text)] block">Print Color Mode</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleUpdatePrinter({ colorMode: 'color' })}
                        className={`p-2 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                          (printerConf.colorMode || 'color') !== 'monochrome'
                            ? 'bg-[var(--yellow)]/20 border-[var(--yellow)] text-[var(--text)]'
                            : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        Full Color
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdatePrinter({ colorMode: 'monochrome' })}
                        className={`p-2 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                          printerConf.colorMode === 'monochrome'
                            ? 'bg-[var(--yellow)]/20 border-[var(--yellow)] text-[var(--text)]'
                            : 'bg-[var(--panel)] border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        Monochrome
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Receipt Content Toggles */}
              <div className="space-y-3 pt-2 border-t border-[var(--steel-line)]">
                <label className="text-xs font-semibold text-[var(--text)] block">
                  3. Receipt Content & Copies
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer text-xs text-[var(--text)]">
                    <span>Print Falcon Logo on Ticket Header</span>
                    <input
                      type="checkbox"
                      checked={printerConf.includeLogo ?? true}
                      onChange={e => handleUpdatePrinter({ includeLogo: e.target.checked })}
                      className="w-4 h-4 accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer text-xs text-[var(--text)]">
                    <span>Include Urdu Amount Words (روپے)</span>
                    <input
                      type="checkbox"
                      checked={printerConf.includeUrduAmount ?? true}
                      onChange={e => handleUpdatePrinter({ includeUrduAmount: e.target.checked })}
                      className="w-4 h-4 accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer text-xs text-[var(--text)]">
                    <span className="truncate">Auto-Print Receipt on Confirmed Sale</span>
                    <input
                      type="checkbox"
                      checked={printerConf.autoPrintOnSale ?? false}
                      onChange={e => handleUpdatePrinter({ autoPrintOnSale: e.target.checked })}
                      className="w-4 h-4 accent-amber-400 shrink-0"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer text-xs text-[var(--text)]">
                    <span className="truncate">Print Order QR Code (ID &amp; Link)</span>
                    <input
                      type="checkbox"
                      checked={printerConf.includeQrCode ?? true}
                      onChange={e => handleUpdatePrinter({ includeQrCode: e.target.checked })}
                      className="w-4 h-4 accent-amber-400 shrink-0"
                    />
                  </label>
                  <div className="sm:col-span-2 flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs text-[var(--text)]">
                    <span>Default Copies</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {[1, 2, 3].map(n => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => handleUpdatePrinter({ printCopies: n })}
                          className={`w-7 h-7 rounded-lg font-mono font-bold transition cursor-pointer tabular-nums ${
                            (printerConf.printCopies || 1) === n
                              ? 'bg-[var(--yellow)] text-black'
                              : 'bg-[var(--panel)] text-[var(--text-dim)]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-[var(--text-dim)] block mb-1">
                    Receipt Footer Note
                  </label>
                  <input
                    type="text"
                    value={printerConf.footerNote || ''}
                    onChange={e => handleUpdatePrinter({ footerNote: e.target.value })}
                    placeholder="Shukriya! Falcon Rod Maker · Gujrat Industrial Zone"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                  />
                </div>
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: DOCUMENT EXPORT STUDIO (PDF & JPG)                               */}
          {/* ========================================================================= */}
          {shouldRenderSection('export_studio') && (
            <section id="section-export_studio" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-400/10 border border-amber-400/30 text-amber-400">
                    <FileDown size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Document Export Studio (PDF & JPG)
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Default color presets, page geometry, typography & signature lines for exported documents.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLaunchExportStudioPreview}
                  className="px-4 py-2 rounded-xl bg-[var(--yellow)] hover:opacity-90 text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileDown size={14} />
                  <span>Launch Live Preview</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text)] mb-2">
                  Default Document Theme Preset
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {EXPORT_THEME_PRESETS.map(preset => {
                    const isSelected = exportConf.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          handleUpdateExportConfig({
                            presetId: preset.id,
                            headerBgColor: preset.headerBgColor,
                            headerTextColor: preset.headerTextColor,
                            headerSubtitleColor: preset.headerSubtitleColor,
                            tableHeaderBgColor: preset.tableHeaderBgColor,
                            tableHeaderTextColor: preset.tableHeaderTextColor,
                            accentColor: preset.accentColor
                          })
                        }
                        className={`p-3 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                          isSelected
                            ? 'border-[var(--yellow)] bg-[var(--yellow)]/10 ring-1 ring-[var(--yellow)]/40'
                            : 'border-[var(--steel-line)] bg-[var(--panel-raised)]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-semibold text-xs text-[var(--text)] truncate">
                            {preset.name}
                          </span>
                          {isSelected && <Check size={12} className="text-[var(--yellow)] shrink-0" />}
                        </div>
                        <div className="flex h-3 w-full rounded overflow-hidden border border-black/20">
                          <div className="w-1/3" style={{ backgroundColor: preset.headerBgColor }} />
                          <div className="w-1/3" style={{ backgroundColor: preset.headerTextColor }} />
                          <div className="w-1/3" style={{ backgroundColor: preset.tableHeaderBgColor }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3">
                  <span className="text-xs font-semibold text-[var(--text)] block">
                    Page Geometry & Orientation
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['portrait', 'landscape'] as const).map(orient => (
                      <button
                        key={orient}
                        type="button"
                        onClick={() => handleUpdateExportConfig({ orientation: orient })}
                        className={`p-2 rounded-lg border text-xs font-semibold capitalize transition cursor-pointer ${
                          exportConf.orientation === orient
                            ? 'border-[var(--yellow)] bg-[var(--yellow)]/15 text-[var(--text)]'
                            : 'border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        {orient}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'a4', name: 'A4' },
                        { id: 'letter', name: 'Letter' },
                        { id: 'legal', name: 'Legal' },
                        { id: 'a5', name: 'A5' },
                        { id: 'b5', name: 'B5' },
                        { id: '80mm', name: '80mm Roll' },
                        { id: '58mm', name: '58mm Slip' }
                      ] as const
                    ).map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleUpdateExportConfig({ paperSize: p.id })}
                        className={`py-1.5 px-2 rounded-lg text-xs font-mono text-center border transition cursor-pointer ${
                          exportConf.paperSize === p.id
                            ? 'border-[var(--yellow)] bg-[var(--yellow)]/20 text-[var(--text)] font-bold'
                            : 'border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3">
                  <span className="text-xs font-semibold text-[var(--text)] block">
                    Typography & Export Elements
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'helvetica', title: 'Modern Sans' },
                        { id: 'times', title: 'Classic Serif' },
                        { id: 'courier', title: 'Technical Mono' }
                      ] as const
                    ).map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => handleUpdateExportConfig({ fontFamily: f.id })}
                        className={`p-2 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                          exportConf.fontFamily === f.id
                            ? 'border-[var(--yellow)] bg-[var(--yellow)]/15 text-[var(--text)]'
                            : 'border-[var(--steel-line)] text-[var(--text-dim)]'
                        }`}
                      >
                        {f.title}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={exportConf.showLogo}
                        onChange={e => handleUpdateExportConfig({ showLogo: e.target.checked })}
                        className="accent-amber-400"
                      />
                      <span>Include Logo</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={exportConf.showStripedRows}
                        onChange={e => handleUpdateExportConfig({ showStripedRows: e.target.checked })}
                        className="accent-amber-400"
                      />
                      <span>Zebra Rows</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={exportConf.showSignatureLine}
                        onChange={e => handleUpdateExportConfig({ showSignatureLine: e.target.checked })}
                        className="accent-amber-400"
                      />
                      <span>Signature Line</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={exportConf.showAccentBar}
                        onChange={e => handleUpdateExportConfig({ showAccentBar: e.target.checked })}
                        className="accent-amber-400"
                      />
                      <span>Accent Header Bar</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={exportConf.showQrCode !== false}
                        onChange={e => handleUpdateExportConfig({ showQrCode: e.target.checked })}
                        className="accent-amber-400"
                      />
                      <span>QR Verification Code</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={exportConf.showOfficialSignature !== false}
                        onChange={e => handleUpdateExportConfig({ showOfficialSignature: e.target.checked })}
                        className="accent-amber-400"
                      />
                      <span>Official Signature Overlay</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={exportConf.showOfficialStamp !== false}
                        onChange={e => handleUpdateExportConfig({ showOfficialStamp: e.target.checked })}
                        className="accent-amber-400"
                      />
                      <span>Official Stamp Seal</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Draw, Design or Upload Official Signature & Company Stamp */}
              <div className="space-y-2.5 pt-2 border-t border-[var(--steel-line)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-[var(--text)] block">
                      Authorized Signature &amp; Company Rubber Stamp
                    </span>
                    <span className="text-[11px] text-[var(--text-dim)]">
                      Draw freehand, generate a custom company seal, or upload transparent PNG/JPG images.
                    </span>
                  </div>
                </div>
                <OfficialCertificationStudio
                  signatureUrl={sigAssets.signatureUrl}
                  stampUrl={sigAssets.stampUrl}
                  companyName={draftCompanyName || companyName || 'Falcon Rod Maker'}
                  companyTagline={draftCompanyTagline || companyTagline}
                  onSaveAssets={handleSaveCertificationAssets}
                />
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: COMPANY STAMP & OFFICIAL SIGNATURE STUDIO                        */}
          {/* ========================================================================= */}
          {shouldRenderSection('certification') && (
            <section id="section-certification" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-400/10 border border-emerald-400/30 text-emerald-400">
                    <Stamp size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Company Stamp &amp; Official Signature Studio
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Draw or upload your official signature and rubber stamp to certify PDFs inside Export Studio.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLaunchExportStudioPreview}
                  className="px-4 py-2 rounded-xl bg-[var(--yellow)] hover:opacity-90 text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileDown size={14} />
                  <span>Preview PDF Overlay</span>
                </button>
              </div>

              <OfficialCertificationStudio
                signatureUrl={sigAssets.signatureUrl}
                stampUrl={sigAssets.stampUrl}
                companyName={draftCompanyName || companyName || 'Falcon Rod Maker'}
                companyTagline={draftCompanyTagline || companyTagline}
                onSaveAssets={handleSaveCertificationAssets}
              />
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: SECURITY, TERMINAL PIN & BIOMETRICS                              */}
          {/* ========================================================================= */}
          {shouldRenderSection('security') && (
            <section id="section-security" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-400/10 border border-emerald-400/30 text-emerald-400">
                    <ShieldCheck size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Terminal Security, PIN & Biometrics
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Lock screen passcode, auto-lock timeout, fingerprint WebAuthn, and Google recovery account.
                    </p>
                  </div>
                </div>
                {isSecurityDirty && (
                  <span className="text-xs font-semibold text-amber-400">Unsaved draft</span>
                )}
              </div>

              <form onSubmit={handleSaveSecurity} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                      Terminal Security PIN (3–6 digits)
                    </label>
                    <div className="relative">
                      <input
                        type={showPinMask ? 'text' : 'password'}
                        maxLength={6}
                        value={newPinVal}
                        onChange={e => {
                          setPinErrorMsg(null);
                          setNewPinVal(e.target.value.replace(/\D/g, ''));
                        }}
                        className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-3.5 py-2.5 text-sm font-mono tabular-nums tracking-widest text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPinMask(prev => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                      >
                        {showPinMask ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    {pinErrorMsg ? (
                      <span className="text-[11px] text-rose-400 mt-1 block">{pinErrorMsg}</span>
                    ) : (
                      <span className="text-[11px] text-[var(--text-dim)] mt-1 block">
                        Factory default fallback: 321
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                      Recovery Answer (First business partner name?)
                    </label>
                    <input
                      type="text"
                      value={newRecoveryVal}
                      onChange={e => setNewRecoveryVal(e.target.value)}
                      placeholder="e.g. Umar"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--text)] focus:outline-none focus:border-[var(--yellow)] transition-colors"
                    />
                    <span className="text-[11px] text-[var(--text-dim)] mt-1 block">
                      Used to unlock if terminal PIN is forgotten.
                    </span>
                  </div>
                </div>

                {/* Auto-Lock Timer */}
                <div className="pt-3 border-t border-[var(--steel-line)] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block text-xs font-semibold text-[var(--text)]">
                        Inactive Auto-Lock Timeout
                      </span>
                      <span className="text-[11px] text-[var(--text-dim)]">
                        Automatically locks POS terminal when idle
                      </span>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-bold text-[var(--yellow)]">
                      {selectedAutolockSec === 0
                        ? 'Disabled'
                        : selectedAutolockSec === 30
                        ? '30 sec'
                        : selectedAutolockSec === 60
                        ? '1 min'
                        : '5 min'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { sec: 30, label: '30 Seconds', sub: 'High Security' },
                      { sec: 60, label: '1 Minute', sub: 'Standard' },
                      { sec: 300, label: '5 Minutes', sub: 'Busy Counter' },
                      { sec: 0, label: 'Never', sub: 'Always Awake' }
                    ].map(opt => (
                      <button
                        key={opt.sec}
                        type="button"
                        onClick={() => setSelectedAutolockSec(opt.sec)}
                        className={`px-3 py-2 rounded-xl text-left border transition cursor-pointer ${
                          selectedAutolockSec === opt.sec
                            ? 'bg-[var(--yellow)]/15 border-[var(--yellow)] text-[var(--text)] font-bold'
                            : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        <div className="text-xs font-mono">{opt.label}</div>
                        <div className="text-[10px] opacity-75">{opt.sub}</div>
                      </button>
                    ))}
                  </div>

                  {/* Lock on Minimize */}
                  <div className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[var(--text)]">
                        Instant Lock on Minimize / Switch App
                      </div>
                      <div className="text-[11px] text-[var(--text-dim)]">
                        Locks screen whenever browser/app is minimized or backgrounded.
                      </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={lockOnMinimizeVal}
                        onChange={e => setLockOnMinimizeVal(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-zinc-700 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-400" />
                    </label>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[var(--yellow)] hover:opacity-90 text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Save size={14} />
                    <span>Save Security Settings</span>
                  </button>
                </div>
              </form>

              {/* Biometric Hardware */}
              <div className="pt-4 border-t border-[var(--steel-line)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs text-[var(--text)] flex items-center gap-2">
                    <Fingerprint size={16} className="text-[var(--yellow)]" />
                    Hardware Fingerprint / Biometric Login
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      biometricStatus?.hasPlatformSensor ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {biometricStatus?.hasPlatformSensor ? 'Sensor Ready' : 'Hardware Standby'}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-dim)]">
                  {biometricStatus?.reason || 'WebAuthn fingerprint authentication for instant unlock.'}
                </p>
                {bioMsg && (
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs">
                    {bioMsg}
                  </div>
                )}
                {bioError && (
                  <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                    {bioError}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleTestBiometric}
                    disabled={bioTesting}
                    className="px-3.5 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--yellow)]/50 hover:border-[var(--yellow)] text-[var(--yellow)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Fingerprint size={14} />
                    <span>{bioTesting ? 'Scanning...' : 'Test / Enroll Fingerprint'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearBiometrics}
                    className="px-3.5 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-rose-400 text-[var(--text-dim)] hover:text-rose-400 text-xs transition cursor-pointer"
                  >
                    Clear Enrollment
                  </button>
                </div>
              </div>

              {/* Connected Google Account */}
              <div className="pt-4 border-t border-[var(--steel-line)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-xs text-[var(--text)] flex items-center gap-2">
                    <Mail size={15} className="text-sky-400" />
                    Connected Google Account
                  </span>
                  <span className="text-xs font-mono text-[var(--text-dim)]">
                    {currentUser?.email || 'umarzaman7777777@gmail.com'}
                  </span>
                </div>
                {googleMsg && (
                  <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-400 text-xs">
                    {googleMsg}
                  </div>
                )}
                <div>
                  {currentUser ? (
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-emerald-400 flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 size={14} /> Signed In ({currentUser.email})
                      </span>
                      <button
                        type="button"
                        onClick={handleGoogleSignOut}
                        className="px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-rose-400 text-xs cursor-pointer"
                      >
                        Sign Out
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={googleLoading}
                      onClick={handleTestGoogle}
                      className="px-3.5 py-2 rounded-lg bg-white text-gray-800 hover:bg-gray-100 text-xs font-semibold flex items-center gap-2 shadow cursor-pointer disabled:opacity-50"
                    >
                      {googleLoading ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} className="text-sky-600" />}
                      <span>Sign In with Google</span>
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: MOBILE DEVICE PERMISSIONS                                        */}
          {/* ========================================================================= */}
          {shouldRenderSection('permissions') && (
            <section id="section-permissions" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6">
              <MobilePermissionsCard language={language} />
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: CLOUD SYNC, DIAGNOSTICS & BACKUP PORTAL                          */}
          {/* ========================================================================= */}
          {shouldRenderSection('sync') && (
            <section id="section-sync" className="rounded-2xl border border-[var(--steel-line)] bg-[var(--panel)] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--steel-line)] pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-sky-400/10 border border-sky-400/30 text-sky-400">
                    <Database size={20} />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text)]">
                      Cloud Sync, Diagnostics & Local Backup
                    </h2>
                    <p className="text-xs text-[var(--text-dim)]">
                      Check cloud latency, download local JSON/SQL snapshots, or open the Backup & Health Suite.
                    </p>
                  </div>
                </div>

                {onNavigateToBackup && (
                  <button
                    type="button"
                    onClick={() => onNavigateToBackup('cloud_status')}
                    className="px-4 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs hover:opacity-90 transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Server size={14} />
                    <span>Open Backup Tab</span>
                    <ArrowRight size={13} />
                  </button>
                )}
              </div>

              {settingsExportNotice && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-medium">
                  {settingsExportNotice}
                </div>
              )}

              {/* Live Telemetry Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <div className="text-[var(--text-dim)]">Total Tracked Records</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[var(--text)] mt-0.5">
                    {metrics?.totalRecords || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <div className="text-[var(--text-dim)]">Pending Sync Queue</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[var(--yellow)] mt-0.5">
                    {pendingQueueCount} pending
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                  <div className="text-[var(--text-dim)]">Cloud Latency Ping</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[var(--text)] mt-0.5">
                    {settingsPingLatency === null
                      ? 'Not tested'
                      : settingsPingLatency === -1
                      ? 'Unreachable'
                      : `${settingsPingLatency} ms`}
                  </div>
                </div>
              </div>

              {/* Direct Quick Tools */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePingFirebase}
                  disabled={isSettingsPinging}
                  className="px-3.5 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-sky-400 text-xs font-semibold text-[var(--text)] flex items-center gap-1.5 cursor-pointer"
                >
                  {isSettingsPinging ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} className="text-sky-400" />}
                  <span>Ping Cloud Database</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJSON}
                  className="px-3.5 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] flex items-center gap-1.5 cursor-pointer"
                >
                  <HardDrive size={13} className="text-[var(--yellow)]" />
                  <span>Export JSON Snapshot</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportSQL}
                  className="px-3.5 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] flex items-center gap-1.5 cursor-pointer"
                >
                  <FileDown size={13} className="text-[var(--yellow)]" />
                  <span>Export ANSI SQL</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopySyncReport}
                  className="px-3.5 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-emerald-400 text-xs font-semibold text-[var(--text)] flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy size={13} className="text-emerald-400" />
                  <span>{copiedSettingsReport ? 'Copied Diagnostics' : 'Copy Diagnostic Report'}</span>
                </button>
                {onOpenSyncInfo && (
                  <button
                    type="button"
                    onClick={onOpenSyncInfo}
                    className="px-3.5 py-2 rounded-xl bg-[var(--panel-raised)] border border-sky-500/40 hover:border-sky-400 text-xs font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Info size={13} />
                    <span>How Sync &amp; Conflicts Work</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSettingsRawReport(prev => !prev)}
                  className="px-3 py-2 rounded-xl text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                >
                  {showSettingsRawReport ? 'Hide Summary' : 'View Summary'}
                </button>
              </div>

              {showSettingsRawReport && appState && (
                <pre className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--steel-line)] text-[11px] font-mono text-[var(--text-dim)] overflow-x-auto max-h-48">
                  {generateSyncDiagnosticReport({
                    appState,
                    syncState: syncState || 'synced',
                    isOnline: isOnline !== false,
                    pingLatency: settingsPingLatency,
                    lastSyncTime,
                    terminalId: terminalId || 'terminal_01',
                    terminalName: terminalName || 'Counter Terminal',
                    pendingQueueCount: pendingQueueCount || 0,
                    syncErrorMsg,
                    userEmail: ownerAccount
                  })}
                </pre>
              )}

              {/* Quick BackupView Destination Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={() => onNavigateToBackup?.('cloud_status')}
                  className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-sky-400 text-left space-y-1 cursor-pointer group"
                >
                  <div className="text-xs font-bold text-[var(--text)] group-hover:text-sky-400 flex items-center justify-between">
                    <span className="flex items-center gap-1.5"><Activity size={14} className="text-sky-400" />Health & Status</span>
                    <ArrowRight size={12} />
                  </div>
                  <p className="text-[11px] text-[var(--text-dim)]">Checksums, anomaly scans & sync reports.</p>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateToBackup?.('google_drive')}
                  className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-sky-400 text-left space-y-1 cursor-pointer group"
                >
                  <div className="text-xs font-bold text-[var(--text)] group-hover:text-sky-400 flex items-center justify-between">
                    <span className="flex items-center gap-1.5"><Cloud size={14} className="text-sky-400" />Google Drive</span>
                    <ArrowRight size={12} />
                  </div>
                  <p className="text-[11px] text-[var(--text-dim)]">Automated schedules & batch cleanup.</p>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateToBackup?.('google_sheets')}
                  className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-emerald-400 text-left space-y-1 cursor-pointer group"
                >
                  <div className="text-xs font-bold text-[var(--text)] group-hover:text-emerald-400 flex items-center justify-between">
                    <span className="flex items-center gap-1.5"><FileSpreadsheet size={14} className="text-emerald-400" />Google Sheets</span>
                    <ArrowRight size={12} />
                  </div>
                  <p className="text-[11px] text-[var(--text-dim)]">Live spreadsheet sync for ledgers.</p>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateToBackup?.('signatures')}
                  className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-left space-y-1 cursor-pointer group"
                >
                  <div className="text-xs font-bold text-[var(--text)] group-hover:text-[var(--yellow)] flex items-center justify-between">
                    <span className="flex items-center gap-1.5"><HardDrive size={14} className="text-[var(--yellow)]" />Signatures & Stamp</span>
                    <ArrowRight size={12} />
                  </div>
                  <p className="text-[11px] text-[var(--text-dim)]">Authorized signature & workshop seal.</p>
                </button>
              </div>
            </section>
          )}

          {/* ========================================================================= */}
          {/* SECTION: OAUTH & SYSTEM DEBUG LOGS                                        */}
          {/* ========================================================================= */}
          {shouldRenderSection('debug_logs') && (
            <section id="section-debug_logs" className="rounded-2xl border border-purple-500/40 bg-[var(--panel)] p-5 sm:p-6">
              <OAuthDebugLogsSection language={language} onNavigateToBackup={onNavigateToBackup} />
            </section>
          )}
        </div>
      </div>

      {/* Conditional Unsaved Changes Sticky Bar (only appears when Branding or Security drafts differ) */}
      {isDirty && (
        <div className="sticky bottom-3 z-40 rounded-2xl p-3.5 bg-[var(--panel-raised)] border-2 border-[var(--yellow)] shadow-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle size={18} className="text-[var(--yellow)] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-[var(--text)] truncate">
                {dirtySections.length} Pending Section Update{dirtySections.length > 1 ? 's' : ''}
              </div>
              <div className="text-[11px] text-[var(--text-dim)] truncate">
                {dirtySections.map(s => s.name).join(' · ')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setDraftCompanyName(companyName);
                setDraftCompanyTagline(companyTagline);
                setNewPinVal(pin);
                setNewRecoveryVal(recoveryAnswer);
                setSelectedAutolockSec(resolvedInitialAutolock);
                setLockOnMinimizeVal(resolvedInitialLockMin);
                setPinErrorMsg(null);
              }}
              className="px-3 py-2 rounded-xl border border-[var(--steel-line)] bg-[var(--panel)] text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
            >
              Discard Edits
            </button>
            <button
              type="button"
              onClick={handleSaveAllSettings}
              className="px-4 py-2 rounded-xl bg-[var(--yellow)] hover:opacity-90 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Save size={14} />
              <span>Save Changes</span>
            </button>
          </div>
        </div>
      )}

      {/* Reset Defaults Confirmation Modal */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 max-w-md w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-amber-400">
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 shrink-0">
                <AlertTriangle size={22} />
              </div>
              <h3 className="text-base font-bold text-[var(--text)]">Reset Appearance & Branding Defaults?</h3>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-dim)] leading-relaxed">
              This restores workspace branding, theme colors, blueprint grid, density, and lock screen logo sizing back to factory defaults. Your Security PIN and sales ledger records remain untouched.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteResetDefaults}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--yellow)] text-black hover:opacity-90 flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Restore Defaults</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Advanced Visual Print Page Setup Modal */}
      <PrintPageSetupModal
        isOpen={isAdvancedPageSetupOpen}
        onClose={() => setIsAdvancedPageSetupOpen(false)}
        onSaved={saved => {
          handleUpdatePrinter({
            paperSize: saved.paperSize,
            orientation: saved.orientation,
            margins: saved.margins,
            scale: saved.scale,
            colorMode: saved.colorMode,
            includeLogo: saved.includeLogo,
            includeUrduAmount: saved.includeUrduAmount,
            includeSignatures: saved.includeSignatures,
            includeTimestamp: saved.includeTimestamp,
            includePageNumbers: saved.includePageNumbers,
            showWatermark: saved.showWatermark,
            customWidthMm: saved.customWidthMm,
            customHeightMm: saved.customHeightMm,
            printCopies: saved.printCopies,
            footerNote: saved.footerNote
          });
          showSavedBanner('Advanced print page setup applied.');
        }}
        language={language}
      />
    </div>
  );
};
