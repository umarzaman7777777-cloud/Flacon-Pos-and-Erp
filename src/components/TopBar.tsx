import React, { useState, useEffect } from 'react';
import {
  Search,
  Moon,
  Sun,
  Bell,
  Mic,
  Lock,
  Menu,
  Wifi,
  Bluetooth,
  Usb,
  Cloud,
  CloudOff,
  RefreshCw,
  Database,
  Trash2,
  Grid,
  AlertTriangle,
  Printer,
  Settings
} from 'lucide-react';
import { AppLanguage, AppTheme, PrinterSettings } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { getPrinterSettings, subscribeToPrinterSettings } from '../utils/printerManager';
import { getStoredSheetsToken, WORKSPACE_SYNC_EVENT, isRealGoogleOAuthToken } from '../utils/googleSheetsSync';
import { getStoredDriveToken } from '../utils/googleDriveBackup';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  theme: AppTheme;
  language: AppLanguage;
  companyName?: string;
  companyTagline?: string;
  notificationCount: number;
  syncState: 'synced' | 'syncing' | 'offline' | 'error';
  pendingQueueCount?: number;
  workspaceStatus?: 'syncing' | 'synced' | 'ready' | 'warning' | 'disconnected';
  workspaceBadgeText?: string;
  workspaceTooltip?: string;
  sheetsConnected?: boolean;
  driveConnected?: boolean;
  isSyncingWorkspace?: boolean;
  isAutoAuthenticating?: boolean;
  onOpenWorkspaceModal?: () => void;
  onToggleTheme: () => void;
  onToggleLanguage?: (lang: AppLanguage) => void;
  onOpenSearch: () => void;
  onOpenVoice: () => void;
  onOpenNotifications: () => void;
  onRefreshOverview: () => void;
  onLock: () => void;
  onOpenSyncModal?: () => void;
  onToggleMenu?: () => void;
  onOpenPrinterConfig?: () => void;
  isPrinterConfigActive?: boolean;
  recycleBinCount?: number;
  onOpenRecycleBin?: () => void;
  onOpenGmailVault?: () => void;
  showBlueprintGrid?: boolean;
  onToggleBlueprintGrid?: () => void;
  onOpenSettings?: () => void;
  isSettingsActive?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  theme,
  language,
  companyName = 'Falcon Rod Maker',
  companyTagline = 'Precision Ceiling Fan Down Rod Specialist — Gujrat, Pakistan',
  notificationCount,
  syncState,
  pendingQueueCount = 0,
  workspaceStatus = 'disconnected',
  workspaceTooltip,
  sheetsConnected = false,
  driveConnected = false,
  isSyncingWorkspace = false,
  isAutoAuthenticating = false,
  onOpenWorkspaceModal,
  onToggleTheme,
  onOpenSearch,
  onOpenVoice,
  onOpenNotifications,
  onRefreshOverview,
  onLock,
  onOpenSyncModal,
  onToggleMenu,
  onOpenPrinterConfig,
  isPrinterConfigActive = false,
  recycleBinCount = 0,
  onOpenRecycleBin,
  showBlueprintGrid = false,
  onToggleBlueprintGrid,
  onOpenSettings,
  isSettingsActive = false
}) => {
  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  // Real-time Google Workspace Connectivity State
  const isTokenLive = (info: any) => {
    return Boolean(info && info.token && isRealGoogleOAuthToken(info.token));
  };

  const [localSheetsConnected, setLocalSheetsConnected] = useState(() => isTokenLive(getStoredSheetsToken()));
  const [localDriveConnected, setLocalDriveConnected] = useState(() => isTokenLive(getStoredDriveToken()));

  useEffect(() => {
    const checkTokens = () => {
      setLocalSheetsConnected(isTokenLive(getStoredSheetsToken()));
      setLocalDriveConnected(isTokenLive(getStoredDriveToken()));
    };
    checkTokens();
    window.addEventListener(WORKSPACE_SYNC_EVENT, checkTokens);
    window.addEventListener('storage', checkTokens);
    return () => {
      window.removeEventListener(WORKSPACE_SYNC_EVENT, checkTokens);
      window.removeEventListener('storage', checkTokens);
    };
  }, []);

  const hasSheets = sheetsConnected || localSheetsConnected;
  const hasDrive = driveConnected || localDriveConnected;
  const hasAnyGoogle = hasSheets || hasDrive;

  const isSyncing = isSyncingWorkspace || workspaceStatus === 'syncing' || isAutoAuthenticating;
  const hasAuthWarning = workspaceStatus === 'warning';

  const googleState: 'live' | 'syncing' | 'warning' | 'offline' = hasAuthWarning
    ? 'warning'
    : hasAnyGoogle
    ? 'live'
    : isSyncing
    ? 'syncing'
    : 'offline';

  // Printer settings
  const [printerSettings, setPrinterSettings] = useState<PrinterSettings>(() => getPrinterSettings());

  useEffect(() => {
    setPrinterSettings(getPrinterSettings());
    const unsub = subscribeToPrinterSettings(settings => {
      setPrinterSettings(settings);
    });
    return () => unsub();
  }, []);

  const isBluetooth = printerSettings.connectionType === 'bluetooth';
  const isWifi = printerSettings.connectionType === 'wifi';

  const isPrinterReady = isBluetooth
    ? Boolean(printerSettings.bluetoothPaired)
    : isWifi
    ? Boolean(printerSettings.wifiIpAddress)
    : Boolean(printerSettings.wiredPortName);

  const printerBadgeLabel = isBluetooth
    ? printerSettings.bluetoothDeviceName
      ? printerSettings.bluetoothDeviceName.replace(/mobile|printer|thermal/gi, '').trim().split(' ')[0] || 'PT-210'
      : 'PT-210'
    : isWifi
    ? 'Wi-Fi'
    : 'USB';

  const printerTooltip = isBluetooth
    ? `Thermal POS Printer (Bluetooth): ${printerSettings.bluetoothPaired ? 'Paired & Ready' : 'Standby / Unpaired'} • ${printerSettings.bluetoothDeviceName || 'PT-210'} (${printerSettings.paperSize.toUpperCase()})`
    : isWifi
    ? `Thermal POS Printer (Wi-Fi LAN): ${printerSettings.wifiIpAddress ? `Connected (${printerSettings.wifiIpAddress})` : 'IP Not Configured'}`
    : `Thermal POS Printer (USB): Ready`;

  return (
    <header className="bg-[var(--panel)] border-b border-[var(--steel-line)] relative select-none max-w-full overflow-x-hidden break-words font-mono">
      {/* Row 1: Brand Identity Header */}
      <div className="px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between border-b border-[var(--steel-line)]/50 bg-[var(--panel)]">
        <button
          type="button"
          onClick={onRefreshOverview}
          className="flex items-center gap-2 sm:gap-3 text-left group transition active:scale-[0.99] focus:outline-none min-w-0"
          title={t('update_overview')}
        >
          <div className="relative flex items-center justify-center shrink-0">
            <div className="absolute inset-0 rounded-full bg-amber-500/20 blur-md pointer-events-none group-hover:bg-amber-500/35 transition-all" />
            <img
              src="/falcon-theme-rod-logo.svg"
              alt="Falcon Rod Maker"
              className="relative z-10 h-7 sm:h-9 w-auto object-contain select-none animate-logo-glow transition-transform duration-200 group-hover:scale-105 drop-shadow-[0_2px_10px_rgba(245,183,0,0.35)]"
            />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-serif font-black text-sm sm:text-lg tracking-tight text-[var(--text)] group-hover:text-[var(--yellow)] transition-colors truncate">
              {companyName || 'Falcon Rod Maker'}
            </span>
            <span className="text-[9.5px] sm:text-[11px] font-mono tracking-wider text-[var(--yellow)] uppercase font-semibold leading-tight truncate">
              {companyTagline || 'Precision Ceiling Fan Down Rod Specialist — Gujrat, Pakistan'}
            </span>
          </div>
        </button>

        {/* Quick PWA Install Button on right of Row 1 */}
        <div className="hidden sm:block shrink-0">
          <PWAInstallButton variant="header" />
        </div>
      </div>

      {/* Row 2: Single-Line Quick Action Bar (Compact on mobile so it stays on 1 clean line) */}
      <div className="px-2 sm:px-6 py-1.5 flex flex-nowrap items-center justify-between gap-1 sm:gap-2 bg-[var(--panel-raised)]/35 overflow-x-auto no-scrollbar">
        {/* Left Side: Navigation & Core Operations */}
        <div className="flex flex-nowrap items-center gap-[3px] sm:gap-1.5 shrink-0">
          {/* Menu button */}
          {onToggleMenu && (
            <button
              type="button"
              id="btn-toggle-main-menu"
              onClick={onToggleMenu}
              title="Toggle Menu"
              aria-label="Toggle Menu"
              className="flex items-center justify-center gap-1 w-[26px] sm:w-auto h-7 sm:h-8 px-0 sm:px-2.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text)] hover:border-amber-400 transition active:scale-95 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Menu size={13} />
              <span className="hidden sm:inline">Menu</span>
            </button>
          )}

          {/* Lock Screen */}
          <button
            type="button"
            id="btn-header-lock-screen"
            onClick={onLock}
            title="Lock Terminal"
            aria-label="Lock Terminal"
            className="flex items-center justify-center gap-1 w-[26px] sm:w-auto h-7 sm:h-8 px-0 sm:px-2.5 rounded-lg border border-red-500/40 bg-red-500/15 hover:bg-red-500/25 text-red-600 dark:text-red-400 font-bold text-xs transition active:scale-95 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
          >
            <Lock size={12} className="shrink-0" />
            <span className="hidden sm:inline uppercase tracking-wider">Lock</span>
          </button>

          {/* Voice Assistant Mic */}
          <button
            type="button"
            onClick={onOpenVoice}
            title="Voice Assistant (Urdu & English)"
            aria-label="Voice Assistant"
            className="w-[26px] h-7 sm:w-8 sm:h-8 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-400 flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer"
          >
            <Mic size={13} />
          </button>

          {/* Global Search */}
          <button
            type="button"
            onClick={onOpenSearch}
            title={t('search_everything')}
            aria-label="Global Search"
            className="w-[26px] h-7 sm:w-8 sm:h-8 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer"
          >
            <Search size={12.5} />
          </button>

          {/* Theme Switcher */}
          <button
            type="button"
            onClick={onToggleTheme}
            title="Switch theme"
            aria-label="Switch theme"
            className="w-[26px] h-7 sm:w-8 sm:h-8 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? <Moon size={12.5} /> : <Sun size={12.5} className="text-amber-600" />}
          </button>

          {/* Blueprint Grid ON / OFF */}
          {onToggleBlueprintGrid && (
            <button
              type="button"
              id="topbar-grid-toggle-btn"
              onClick={onToggleBlueprintGrid}
              title={showBlueprintGrid ? 'Grid: ON' : 'Grid: OFF'}
              aria-label="Toggle Blueprint Grid"
              className={`w-[26px] h-7 sm:w-8 sm:h-8 rounded-lg border flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer ${
                showBlueprintGrid
                  ? 'border-sky-500/60 bg-sky-500/15 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 shadow-xs'
                  : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <Grid size={12.5} />
            </button>
          )}
        </div>

        {/* Right Side: Status Badges, Notifications & Hardware Printer */}
        <div className="flex flex-nowrap items-center gap-[3px] sm:gap-1.5 ml-auto justify-end shrink-0">
          {/* Notifications Button */}
          <button
            type="button"
            onClick={onOpenNotifications}
            title={t('nav_notifications')}
            aria-label={t('nav_notifications')}
            className="relative w-[26px] h-7 sm:w-8 sm:h-8 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-[var(--yellow)] text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer"
          >
            <Bell size={12.5} />
            {notificationCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 sm:min-w-4 sm:h-4 px-1 rounded-full bg-red-600 text-white font-mono text-[8.5px] sm:text-[9px] font-bold flex items-center justify-center tabular-nums">
                {notificationCount > 99 ? '99+' : notificationCount}
              </span>
            )}
          </button>

          {/* Recycle Bin Button */}
          <button
            type="button"
            onClick={onOpenRecycleBin}
            title="Recycle Bin (Recovery)"
            aria-label="Recycle Bin"
            className="relative w-[26px] h-7 sm:w-8 sm:h-8 rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-rose-400 text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer"
          >
            <Trash2 size={12.5} className={recycleBinCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--text-dim)]'} />
            {recycleBinCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 sm:min-w-4 sm:h-4 px-1 rounded-full bg-rose-600 text-white font-mono text-[8.5px] sm:text-[9px] font-bold flex items-center justify-center shadow-xs tabular-nums">
                {recycleBinCount}
              </span>
            )}
          </button>

          {/* Terminal DB Status Capsule */}
          <button
            type="button"
            id="topbar-cloud-sync-btn"
            onClick={onOpenSyncModal}
            title={pendingQueueCount > 0 ? `Terminal DB (${pendingQueueCount} queued)` : 'Terminal DB: Multi-device sync'}
            className={`relative flex items-center gap-1 sm:gap-1.5 h-7 sm:h-8 px-1.5 sm:px-2.5 rounded-lg border text-[9.5px] sm:text-[10px] font-bold uppercase transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0 tabular-nums ${
              syncState === 'synced'
                ? 'border-indigo-500/45 bg-indigo-500/12 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:border-indigo-400'
                : syncState === 'syncing'
                ? 'border-amber-500/45 bg-amber-500/12 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                : 'border-rose-500/45 bg-rose-500/10 text-rose-700 dark:text-rose-300'
            }`}
          >
            <Database size={10.5} className="shrink-0" />
            <span
              className={`hidden sm:inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                syncState === 'synced' ? 'bg-emerald-500' : syncState === 'syncing' ? 'bg-amber-500' : 'bg-rose-500'
              }`}
            />
            <span className="font-bold">DB</span>
            {pendingQueueCount > 0 && (
              <span className="px-1 rounded bg-amber-500 text-black text-[8.5px] font-black leading-tight">
                {pendingQueueCount}
              </span>
            )}
          </button>

          {/* Google Workspace Live Sync Capsule */}
          <button
            type="button"
            id="topbar-workspace-sync-btn"
            onClick={onOpenWorkspaceModal}
            title={workspaceTooltip || 'Google Workspace Sync (Drive & Sheets)'}
            className={`flex items-center gap-1 sm:gap-1.5 h-7 sm:h-8 px-1.5 sm:px-2.5 rounded-lg border text-[9.5px] sm:text-[10px] font-bold uppercase transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0 ${
              googleState === 'warning'
                ? 'border-rose-500/60 bg-rose-500/12 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                : googleState === 'live'
                ? 'border-emerald-500/50 bg-emerald-500/12 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:border-emerald-400'
                : 'border-amber-500/50 bg-amber-500/12 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
            }`}
          >
            {googleState === 'warning' ? (
              <AlertTriangle size={11} className="shrink-0" />
            ) : googleState === 'syncing' || isSyncing ? (
              <RefreshCw size={10.5} className="animate-spin shrink-0" />
            ) : googleState === 'live' ? (
              <Cloud size={10.5} className="shrink-0" />
            ) : (
              <CloudOff size={10.5} className="shrink-0" />
            )}

            <span
              className={`hidden sm:inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                googleState === 'live' ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />

            <span className="font-black text-[9px] sm:text-[9.5px]">
              {googleState === 'live' ? 'LIVE' : googleState === 'warning' ? 'RE-AUTH' : 'SYNC'}
            </span>

            {googleState === 'live' && (
              <span className="hidden md:inline-flex items-center gap-1 text-[8.5px] opacity-85 font-normal">
                {hasSheets && <span>Sheets</span>}
                {hasDrive && <span>· Drive</span>}
              </span>
            )}
          </button>

          {/* Hardware Thermal Printer Capsule (Clean & Never Truncated) */}
          <button
            type="button"
            id="topbar-printer-status-btn"
            onClick={onOpenPrinterConfig}
            title={printerTooltip}
            className={`flex items-center gap-1 sm:gap-1.5 h-7 sm:h-8 px-1.5 sm:px-2.5 rounded-lg border text-[9.5px] sm:text-[10px] font-bold uppercase transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0 ${
              isPrinterConfigActive
                ? 'border-[var(--yellow)] bg-amber-500/15 text-amber-800 dark:text-amber-300'
                : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text)] hover:border-[var(--yellow)]'
            }`}
          >
            <span
              className={`hidden sm:inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                isPrinterReady ? 'bg-sky-500' : 'bg-amber-500'
              }`}
            />
            {isBluetooth ? (
              <Bluetooth size={10.5} className={isPrinterReady ? 'text-sky-600 dark:text-sky-400' : 'text-amber-600 dark:text-amber-400'} />
            ) : isWifi ? (
              <Wifi size={10.5} className={isPrinterReady ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'} />
            ) : (
              <Usb size={10.5} className="text-[var(--text-dim)]" />
            )}
            <span className="font-bold">
              {printerBadgeLabel}
            </span>
          </button>

          {/* Quick System Settings Button */}
          {onOpenSettings && (
            <button
              type="button"
              id="topbar-settings-btn"
              onClick={onOpenSettings}
              title={t('nav_settings') || 'System Settings'}
              aria-label={t('nav_settings') || 'System Settings'}
              className={`w-[26px] h-7 sm:w-8 sm:h-8 rounded-lg border flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer ${
                isSettingsActive
                  ? 'border-[var(--yellow)] bg-[var(--yellow)] text-black shadow-xs'
                  : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:border-[var(--yellow)] hover:text-[var(--yellow)]'
              }`}
            >
              <Settings size={13} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
