import { useState, useEffect, useCallback, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { AppState, Transaction } from '../types';
import {
  getStoredSheetsToken,
  getStoredSpreadsheetId,
  setStoredSpreadsheetId,
  getStoredSpreadsheetTitle,
  getStoredSpreadsheetUrl,
  getLastSheetsSyncTime,
  setLastSheetsSyncTime,
  getSheetsAutoSyncEnabled,
  setSheetsAutoSyncEnabled,
  clearSheetsToken,
  requestGoogleSheetsToken,
  populateAllSheets,
  createMasterFalconSpreadsheet,
  syncSingleTransactionWithSheet,
  WORKSPACE_SYNC_EVENT,
  notifyWorkspaceSyncUpdated,
  ALLOWED_SHEETS_OWNER_EMAIL,
  isRealGoogleOAuthToken,
  isLiveGoogleApiToken
} from '../utils/googleSheetsSync';
import {
  getStoredDriveToken,
  getStoredDriveFolderId,
  setStoredDriveFolderId,
  getOrCreateBackupFolder,
  getLastDriveBackupTime,
  setLastDriveBackupTime,
  getDriveAutoBackupEnabled,
  setDriveAutoBackupEnabled,
  getDriveAutoBackupIntervalHours,
  setDriveAutoBackupIntervalHours,
  getNextDriveBackupDate,
  formatBackupCountdown,
  clearDriveToken,
  requestGoogleDriveToken,
  uploadBackupToGoogleDrive,
  listGoogleDriveBackups,
  pruneGoogleDriveBackups,
  getDriveAutomationSchedule,
  DriveAutomationSchedule
} from '../utils/googleDriveBackup';
import { getDatabaseJSONString } from '../utils/syncReport';
import { generateFullDatabaseSQL } from '../utils/sqlExporter';
import { initPersistentStorage } from '../utils/persistentStorage';
import { autoAuthenticateAndGetActiveToken, refreshGoogleWorkspaceTokenSilently } from '../utils/googleAuthHelper';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from '../firebase/config';
import { openExternalUrl } from '../utils/openExternalUrl';
import { notifyBackupEvent } from '../utils/workshopNotifications';

export interface WorkspaceSyncState {
  // Google Sheets
  sheetsConnected: boolean;
  sheetsToken: string | null;
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  spreadsheetUrl: string | null;
  lastSheetsSync: string | null;
  sheetsAutoSync: boolean;
  isSyncingSheets: boolean;
  sheetsError: string | null;
  sheetsSuccessMsg: string | null;

  // Google Drive
  driveConnected: boolean;
  driveToken: string | null;
  driveFolderId: string | null;
  lastDriveBackup: string | null;
  driveAutoBackup: boolean;
  driveAutoBackupInterval: number;
  nextScheduledDriveBackup: string | null;
  driveBackupCountdown: string | null;
  isUploadingDrive: boolean;
  driveError: string | null;
  driveSuccessMsg: string | null;
  driveBackupsCount: number;

  // Auto-Authentication Engine state
  isAutoAuthenticating: boolean;

  // Combined Status for Header Indicator
  workspaceStatus: 'syncing' | 'synced' | 'ready' | 'warning' | 'disconnected';
  statusBadgeText: string;
  statusBadgeTooltip: string;

  // Actions
  autoSyncNow: (customState?: AppState) => Promise<boolean>;
  syncAllSheets: (customState?: AppState) => Promise<boolean>;
  syncTransactionToSheets: (transaction: Transaction) => Promise<boolean>;
  backupToDrive: (format?: 'json' | 'sql', customState?: AppState) => Promise<boolean>;
  backupAllFilesToDrive: (customState?: AppState) => Promise<boolean>;
  connectSheets: () => Promise<string | null>;
  connectDrive: () => Promise<string | null>;
  disconnectSheets: () => void;
  disconnectDrive: () => void;
  toggleSheetsAutoSync: (enabled?: boolean) => void;
  toggleDriveAutoBackup: (enabled?: boolean) => void;
  changeDriveAutoBackupInterval: (hours: number) => void;
  refreshWorkspaceState: () => void;
  openSheetsApp: () => Promise<void>;
  openDriveApp: () => Promise<void>;
}

export function useWorkspaceSync(appState: AppState, terminalId: string = 'default_terminal') {
  // Sheets state
  const [sheetsTokenInfo, setSheetsTokenInfo] = useState(() => getStoredSheetsToken());
  const [spreadsheetId, setSpreadsheetId] = useState<string | null>(() => getStoredSpreadsheetId());
  const [spreadsheetTitle, setSpreadsheetTitle] = useState<string | null>(() => getStoredSpreadsheetTitle());
  const [spreadsheetUrl, setSpreadsheetUrl] = useState<string | null>(() => getStoredSpreadsheetUrl());
  const [lastSheetsSync, setLastSheetsSync] = useState<string | null>(() => getLastSheetsSyncTime());
  const [sheetsAutoSync, setSheetsAutoSync] = useState<boolean>(() => getSheetsAutoSyncEnabled());
  const [isSyncingSheets, setIsSyncingSheets] = useState(false);
  const [sheetsError, setSheetsError] = useState<string | null>(null);
  const [sheetsSuccessMsg, setSheetsSuccessMsg] = useState<string | null>(null);

  // Drive state
  const [driveTokenInfo, setDriveTokenInfo] = useState(() => getStoredDriveToken());
  const [driveFolderId, setDriveFolderId] = useState<string | null>(() => getStoredDriveFolderId());
  const [lastDriveBackup, setLastDriveBackup] = useState<string | null>(() => getLastDriveBackupTime());
  const [driveAutoBackup, setDriveAutoBackup] = useState<boolean>(() => getDriveAutoBackupEnabled());
  const [driveAutoBackupInterval, setDriveAutoBackupInterval] = useState<number>(() => getDriveAutoBackupIntervalHours());
  const [driveAutomationSchedule, setDriveAutomationSchedule] = useState<DriveAutomationSchedule>(() => getDriveAutomationSchedule());
  const [nextScheduledDriveBackup, setNextScheduledDriveBackup] = useState<string | null>(null);
  const [driveBackupCountdown, setDriveBackupCountdown] = useState<string | null>(null);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveSuccessMsg, setDriveSuccessMsg] = useState<string | null>(null);
  const [driveBackupsCount, setDriveBackupsCount] = useState<number>(0);
  const [isAutoAuthenticating, setIsAutoAuthenticating] = useState(() => {
    const s = getStoredSheetsToken();
    const d = getStoredDriveToken();
    return !((s?.token && isRealGoogleOAuthToken(s.token)) || (d?.token && isRealGoogleOAuthToken(d.token)));
  });

  const initialBackupChecked = useRef(false);
  const isBackingUpRef = useRef(false);
  const isAutoSyncingRef = useRef(false);
  const lastResumeSyncTimeRef = useRef(0);
  const driveAuthFailureNotifiedRef = useRef(false);
  const lastFailedDriveTokenRef = useRef<string | null>(null);
  const currentUserEmail = auth.currentUser?.email || ALLOWED_SHEETS_OWNER_EMAIL;

  // Reset failure notification guard whenever a fresh Google Drive token arrives
  useEffect(() => {
    if (
      driveTokenInfo?.token &&
      isLiveGoogleApiToken(driveTokenInfo.token) &&
      driveTokenInfo.token !== lastFailedDriveTokenRef.current
    ) {
      driveAuthFailureNotifiedRef.current = false;
    }
  }, [driveTokenInfo?.token]);

  // Refresh local state from storage
  const refreshWorkspaceState = useCallback(() => {
    const sToken = getStoredSheetsToken();
    setSheetsTokenInfo(sToken);
    setSpreadsheetId(getStoredSpreadsheetId());
    setSpreadsheetTitle(getStoredSpreadsheetTitle());
    setSpreadsheetUrl(getStoredSpreadsheetUrl());
    setLastSheetsSync(getLastSheetsSyncTime());
    setSheetsAutoSync(getSheetsAutoSyncEnabled());

    const dToken = getStoredDriveToken();
    setDriveTokenInfo(dToken);
    setDriveFolderId(getStoredDriveFolderId());
    setLastDriveBackup(getLastDriveBackupTime());
    setDriveAutoBackup(getDriveAutoBackupEnabled());
    setDriveAutoBackupInterval(getDriveAutoBackupIntervalHours());
    setDriveAutomationSchedule(getDriveAutomationSchedule());
  }, []);

  // Listen to custom workspace sync events and storage changes
  useEffect(() => {
    const handleUpdate = () => refreshWorkspaceState();
    window.addEventListener(WORKSPACE_SYNC_EVENT, handleUpdate);
    window.addEventListener('storage', handleUpdate);
    window.addEventListener('focus', handleUpdate);

    return () => {
      window.removeEventListener(WORKSPACE_SYNC_EVENT, handleUpdate);
      window.removeEventListener('storage', handleUpdate);
      window.removeEventListener('focus', handleUpdate);
    };
  }, [refreshWorkspaceState]);

  // Update schedule time & countdown timer
  useEffect(() => {
    if (!driveAutoBackup || !driveTokenInfo?.token) {
      setNextScheduledDriveBackup(null);
      setDriveBackupCountdown(null);
      return;
    }

    const updateTimer = () => {
      const nextDate = getNextDriveBackupDate(lastDriveBackup, driveAutoBackupInterval, driveAutomationSchedule);
      const isToday = nextDate.toDateString() === new Date().toDateString();
      const timeStr = nextDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const dateStr = nextDate.toLocaleDateString([], { day: 'numeric', month: 'short' });
      setNextScheduledDriveBackup(isToday ? `Today at ${timeStr}` : `${dateStr} at ${timeStr}`);
      setDriveBackupCountdown(formatBackupCountdown(nextDate));
    };

    updateTimer();
    const interval = setInterval(updateTimer, 10000);
    return () => clearInterval(interval);
  }, [driveAutoBackup, driveTokenInfo?.token, lastDriveBackup, driveAutoBackupInterval, driveAutomationSchedule]);

  // Recurring Auto-Backup Engine (Single Clean Snapshot at Chosen Time Interval or Day/Time Schedule)
  useEffect(() => {
    if (!driveAutoBackup || !driveTokenInfo?.token || !isLiveGoogleApiToken(driveTokenInfo.token)) return;

    const checkAndTriggerBackup = async () => {
      if (isBackingUpRef.current) return;
      if (
        driveAuthFailureNotifiedRef.current &&
        lastFailedDriveTokenRef.current === driveTokenInfo.token
      ) {
        return;
      }

      const nextDate = getNextDriveBackupDate(lastDriveBackup, driveAutoBackupInterval, driveAutomationSchedule);
      if (Date.now() >= nextDate.getTime()) {
        console.info('[Workspace Sync] Scheduled Auto-Backup Due: Backing up database to Google Drive...');
        isBackingUpRef.current = true;
        try {
          let activeToken = driveTokenInfo.token;
          if (driveTokenInfo.expiresAt && Date.now() >= driveTokenInfo.expiresAt - 60000) {
            const refreshed = await refreshGoogleWorkspaceTokenSilently(currentUserEmail, activeToken);
            if (refreshed && isLiveGoogleApiToken(refreshed) && refreshed !== activeToken) {
              activeToken = refreshed;
            } else {
              throw new Error('Google Drive session expired (HTTP 401). Please tap Reconnect to refresh credentials.');
            }
          }

          const { jsonString, filename } = getDatabaseJSONString(appState, currentUserEmail, terminalId, true);
          const uploaded = await uploadBackupToGoogleDrive(activeToken, {
            fileName: filename,
            fileContent: jsonString,
            mimeType: 'application/json',
            description: `Falcon Rod Maker POS - Scheduled Auto-Backup (${appState.transactions?.length || 0} txns, ${appState.products?.length || 0} products)`
          });
          const nowIso = new Date().toISOString();
          driveAuthFailureNotifiedRef.current = false;
          lastFailedDriveTokenRef.current = null;
          setDriveError(null);
          setLastDriveBackup(nowIso);
          setLastDriveBackupTime(nowIso);
          setDriveBackupsCount(prev => prev + 1);
          setDriveSuccessMsg(`✓ Automated scheduled backup saved to Google Drive: ${uploaded.name}`);
          setTimeout(() => setDriveSuccessMsg(null), 5000);
          notifyWorkspaceSyncUpdated();
          notifyBackupEvent({
            status: 'success',
            title: '☁️ Drive Auto-Backup Saved',
            body: `Scheduled snapshot "${uploaded.name}" uploaded (${appState.transactions?.length || 0} orders).`
          }).catch(() => {});

          // Auto-prune older backups to retain latest 6 snapshots
          pruneGoogleDriveBackups(activeToken, 6).catch(() => {});
        } catch (e: any) {
          const msg = String(e?.message || '');
          const isAuthIssue =
            msg.includes('401') ||
            msg.toLowerCase().includes('expired') ||
            msg.toLowerCase().includes('invalid credentials') ||
            msg.toLowerCase().includes('unauthenticated');
          console.warn('[Workspace Sync] Scheduled auto-backup failed:', e);
          if (isAuthIssue) {
            lastFailedDriveTokenRef.current = driveTokenInfo.token;
            setDriveError('Google Drive session expired (HTTP 401). Tap Reconnect to resume scheduled backups.');
            if (!driveAuthFailureNotifiedRef.current) {
              driveAuthFailureNotifiedRef.current = true;
              notifyBackupEvent({
                status: 'error',
                title: '⚠️ Scheduled Backup Failed',
                body: 'Google Drive session expired (HTTP 401). Tap Reconnect to refresh Drive access — Firebase & Local backups remain active.',
                tag: 'falcon-backup-drive-auth'
              }).catch(() => {});
            }
          } else {
            notifyBackupEvent({
              status: 'error',
              title: '⚠️ Scheduled Backup Failed',
              body: msg || 'Could not upload scheduled Drive backup. Tap to check Backup & Sync.'
            }).catch(() => {});
          }
        } finally {
          isBackingUpRef.current = false;
        }
      }
    };

    const checker = setInterval(checkAndTriggerBackup, 30000); // Check every 30s
    return () => clearInterval(checker);
  }, [driveAutoBackup, driveTokenInfo?.token, driveTokenInfo?.expiresAt, lastDriveBackup, driveAutoBackupInterval, driveAutomationSchedule, appState, currentUserEmail, terminalId]);

  // Check Drive backups count if token exists and is genuinely live
  useEffect(() => {
    if (
      driveTokenInfo?.token &&
      isLiveGoogleApiToken(driveTokenInfo.token) &&
      (!driveTokenInfo.expiresAt || driveTokenInfo.expiresAt > Date.now() + 30000)
    ) {
      listGoogleDriveBackups(driveTokenInfo.token)
        .then(res => {
          setDriveBackupsCount(res.files.length);
          if (res.folderId) setDriveFolderId(res.folderId);
        })
        .catch(err => {
          console.warn('Silent drive list check:', err);
        });
    }
  }, [driveTokenInfo?.token, driveTokenInfo?.expiresAt]);

  // Automated Workspace Sync on App Launch and On-Demand
  const autoSyncNow = useCallback(async (customState?: AppState): Promise<boolean> => {
    if (isAutoSyncingRef.current) {
      console.debug('[Workspace Sync] Auto-sync already running, skipping overlapping invocation.');
      return false;
    }
    isAutoSyncingRef.current = true;

    const stateToSync = customState || appState;
    const existingToken = getStoredSheetsToken(false) || getStoredDriveToken(false);
    const hasValidLocalToken = Boolean(existingToken?.token && isLiveGoogleApiToken(existingToken.token));
    
    // Only flag as auto-authenticating if we do not already have a valid local token
    if (!hasValidLocalToken) {
      setIsAutoAuthenticating(true);
    }
    setSheetsError(null);
    setDriveError(null);

    try {
      // 1. Initialize persistent storage and fetch active token via silent auto-auth
      await initPersistentStorage();
      const activeToken = await autoAuthenticateAndGetActiveToken(currentUserEmail);

      if (!activeToken || !isLiveGoogleApiToken(activeToken)) {
        setIsAutoAuthenticating(false);
        refreshWorkspaceState();
        return false;
      }

      setIsAutoAuthenticating(false);
      refreshWorkspaceState();

      // 2 & 3. Locate or create spreadsheet and backup folder
      let curSheetId = getStoredSpreadsheetId();
      if (!curSheetId) {
        try {
          console.info('[Workspace Sync] Setting up Master Falcon Spreadsheet automatically...');
          const info = await createMasterFalconSpreadsheet(activeToken, stateToSync);
          curSheetId = info.spreadsheetId;
          setStoredSpreadsheetId(curSheetId);
          setSpreadsheetId(curSheetId);
        } catch (e: any) {
          console.warn('[Workspace Sync] Auto-create spreadsheet notice:', e);
        }
      }

      let curFolderId = getStoredDriveFolderId();
      if (!curFolderId) {
        try {
          const folder = await getOrCreateBackupFolder(activeToken);
          setStoredDriveFolderId(folder.id);
          setDriveFolderId(folder.id);
        } catch (e: any) {
          console.warn('[Workspace Sync] Auto-create backup folder notice:', e);
        }
      }

      let sheetsSuccess = false;
      let driveSuccess = false;

      // 4 & 5. SYNCHRONIZE BOTH SHEETS AND DRIVE SIMULTANEOUSLY (PARALLEL EXECUTION)
      // Running both concurrently ensures unified timing and eliminates staggered delay
      const sheetsTask = (async () => {
        if (!curSheetId) return;
        setIsSyncingSheets(true);
        try {
          await populateAllSheets(activeToken, curSheetId, stateToSync);
          const nowTime = new Date().toLocaleString('en-GB');
          setLastSheetsSync(nowTime);
          setLastSheetsSyncTime(nowTime);
          sheetsSuccess = true;
          console.info('[Workspace Sync] ✓ Google Sheets automatically synchronized on app launch!');
        } catch (sErr: any) {
          console.warn('[Workspace Sync] Startup Sheets sync notice:', sErr);
          const msg = String(sErr?.message || sErr || '');
          const lower = msg.toLowerCase();
          const isNetworkBlip = lower.includes('timeout') || lower.includes('abort') || lower.includes('network') || lower.includes('failed to fetch');
          if (!isNetworkBlip && (msg.includes('401') || lower.includes('invalid_token') || lower.includes('invalid credentials') || lower.includes('unauthenticated'))) {
            // Do NOT delete tokens from persistent storage! Preserving them allows smooth background recovery & 1-tap re-auth
            refreshGoogleWorkspaceTokenSilently().catch(() => {});
            setSheetsError('Google Workspace session expired (HTTP 401). Tap Reconnect to refresh.');
            notifyWorkspaceSyncUpdated();
            notifyBackupEvent({
              status: 'warning',
              title: '🔐 Google Sync Needs Reconnect',
              body: 'Workspace session expired. Tap to refresh Sheets & Drive backup access.',
              tag: 'falcon-backup-auth-warning'
            }).catch(() => {});
          }
        } finally {
          setIsSyncingSheets(false);
        }
      })();

      const driveTask = (async () => {
        // Only run drive auto-backup if auto-backup is enabled
        const autoBackupEnabled = getDriveAutoBackupEnabled();
        if (!autoBackupEnabled) {
          return;
        }

        // Strictly check if scheduled time has actually arrived!
        // DO NOT upload on routine startup/focus/resume unless elapsed time >= user-selected interval
        const lastBackup = getLastDriveBackupTime();
        const intervalHours = getDriveAutoBackupIntervalHours();
        const nextDate = getNextDriveBackupDate(lastBackup, intervalHours);
        const now = Date.now();

        if (lastBackup && now < nextDate.getTime()) {
          console.debug('[Workspace Sync] Scheduled Drive backup not due yet. Next backup:', nextDate.toISOString());
          return;
        }

        setIsUploadingDrive(true);
        try {
          const { jsonString, filename } = getDatabaseJSONString(stateToSync, currentUserEmail, terminalId, true);
          const uploaded = await uploadBackupToGoogleDrive(activeToken, {
            fileName: filename,
            fileContent: jsonString,
            mimeType: 'application/json',
            description: `Falcon Rod Maker POS - Automated Scheduled Backup (${stateToSync.transactions?.length || 0} txns, ${stateToSync.products?.length || 0} products)`
          });
          const nowIso = new Date().toISOString();
          setLastDriveBackup(nowIso);
          setLastDriveBackupTime(nowIso);
          setDriveBackupsCount(prev => prev + 1);
          driveSuccess = true;
          console.info('[Workspace Sync] ✓ Google Drive scheduled backup uploaded:', uploaded.name);
          notifyBackupEvent({
            status: 'success',
            title: '☁️ Drive Auto-Backup Complete',
            body: `Uploaded ${uploaded.name} (${stateToSync.transactions?.length || 0} orders secured).`
          }).catch(() => {});

          // Auto-prune older backups to keep Google Drive clean and respect retention limit
          pruneGoogleDriveBackups(activeToken, 6).catch(() => {});
        } catch (dErr: any) {
          console.warn('[Workspace Sync] Startup Drive backup notice:', dErr);
          const msg = String(dErr?.message || dErr || '');
          const lower = msg.toLowerCase();
          const isNetworkBlip = lower.includes('timeout') || lower.includes('abort') || lower.includes('network') || lower.includes('failed to fetch');
          if (!isNetworkBlip && (msg.includes('401') || lower.includes('invalid_token') || lower.includes('invalid credentials') || lower.includes('unauthenticated'))) {
            // Do NOT delete tokens from persistent storage!
            refreshGoogleWorkspaceTokenSilently().catch(() => {});
            setDriveError('Google Workspace session expired (HTTP 401). Tap Reconnect to refresh.');
            notifyWorkspaceSyncUpdated();
            notifyBackupEvent({
              status: 'error',
              title: '⚠️ Drive Backup Session Expired',
              body: 'Reconnect Google Drive to resume automatic lockscreen backups.',
              tag: 'falcon-backup-drive-auth'
            }).catch(() => {});
          }
        } finally {
          setIsUploadingDrive(false);
        }
      })();

      // Hard race timeout (12s) prevents background sync from hanging or freezing app resume
      const syncTimeoutPromise = new Promise(resolve => setTimeout(resolve, 12000));
      await Promise.race([Promise.allSettled([sheetsTask, driveTask]), syncTimeoutPromise]);

      if (sheetsSuccess || driveSuccess) {
        setSheetsSuccessMsg('✓ Google Workspace auto-authenticated & synced on app open!');
        setTimeout(() => setSheetsSuccessMsg(null), 5000);
        notifyWorkspaceSyncUpdated();
        return true;
      }
      return false;
    } catch (err: any) {
      console.warn('[Workspace Sync] Startup autoSyncNow notice:', err);
      return false;
    } finally {
      isAutoSyncingRef.current = false;
      setIsAutoAuthenticating(false);
      refreshWorkspaceState();
    }
  }, [appState, currentUserEmail, terminalId, refreshWorkspaceState]);

  // Trigger Automatic Authentication & Sync immediately upon application mount
  useEffect(() => {
    if (initialBackupChecked.current) return;
    initialBackupChecked.current = true;

    console.info('[Workspace Sync] App opened: starting automatic authentication & sync...');
    autoSyncNow();
  }, [autoSyncNow]);

  // Auto-sync whenever Firebase Auth user signs in or restores session
  useEffect(() => {
    const unsub = auth.onAuthStateChanged((user) => {
      if (user) {
        console.info('[Workspace Sync] Active Firebase user detected:', user.email);
        autoSyncNow();
      }
    });
    return () => unsub();
  }, [autoSyncNow]);

  // Auto-sync whenever workspace sync event is dispatched (tokens refreshed, cloud synced, or deep link received)
  useEffect(() => {
    const handleWorkspaceSyncEvent = () => {
      const sToken = getStoredSheetsToken();
      const dToken = getStoredDriveToken();
      if (sToken?.token || dToken?.token) {
        autoSyncNow();
      }
    };
    window.addEventListener(WORKSPACE_SYNC_EVENT, handleWorkspaceSyncEvent);
    return () => window.removeEventListener(WORKSPACE_SYNC_EVENT, handleWorkspaceSyncEvent);
  }, [autoSyncNow]);

  // Auto-sync whenever user returns to or resumes the app (e.g. returning from Google Sign-In or switching apps)
  useEffect(() => {
    const handleAppResume = () => {
      const now = Date.now();
      // Enforce 10-second cooldown to avoid duplicate triggers between focus & visibilitychange
      if (now - lastResumeSyncTimeRef.current < 10000) {
        return;
      }
      lastResumeSyncTimeRef.current = now;
      console.info('[Workspace Sync] Window focused / resumed: running smooth background sync...');
      autoSyncNow();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleAppResume();
      }
    };

    window.addEventListener('focus', handleAppResume);
    window.addEventListener('pageshow', handleAppResume);
    document.addEventListener('visibilitychange', handleVisibility);

    let capacitorAppListener: (() => void) | null = null;
    try {
      if (Capacitor.isNativePlatform()) {
        App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            handleAppResume();
          }
        }).then(h => {
          capacitorAppListener = () => h.remove();
        }).catch(() => {});
      }
    } catch (_) {}

    return () => {
      window.removeEventListener('focus', handleAppResume);
      window.removeEventListener('pageshow', handleAppResume);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (capacitorAppListener) capacitorAppListener();
    };
  }, [autoSyncNow]);

  // Debounced auto-sync engine with concurrency locking, maxWait, and cooldown buffer
  const lastSyncedHashRef = useRef<string>('');
  const debounceTimerRef = useRef<any>(null);
  const maxWaitTimerRef = useRef<any>(null);
  const firstChangeTimestampRef = useRef<number>(0);
  const isSyncExecutingRef = useRef<boolean>(false);
  const pendingSyncStateRef = useRef<AppState | null>(null);
  const lastSyncCompletedTimeRef = useRef<number>(0);

  const calculateFingerprint = useCallback((state: AppState): string => {
    const txLen = state.transactions?.length || 0;
    const firstTx = state.transactions?.[0];
    const txSig = firstTx ? `${firstTx.id}_${firstTx.date}_${firstTx.time}_${firstTx.total}` : 'empty';
    const payLen = state.customerPayments?.length || 0;
    const prodLen = state.products?.length || 0;
    const rawLen = state.rawStock?.length || 0;
    const expLen = state.expenses?.length || 0;
    const custLen = state.customerLedgers?.length || 0;
    return `${txLen}:${txSig}:${payLen}:${prodLen}:${rawLen}:${expLen}:${custLen}`;
  }, []);

  // Sync All 7 Google Sheets
  const syncAllSheets = useCallback(
    async (customState?: AppState): Promise<boolean> => {
      const token = sheetsTokenInfo?.token || getStoredSheetsToken()?.token;
      const targetId = spreadsheetId || getStoredSpreadsheetId();

      if (!token) {
        setSheetsError('Please connect your Google Account first to authorize Sheets.');
        return false;
      }
      if (!targetId) {
        setSheetsError('Please link or create a Google Spreadsheet first in the Sheets panel.');
        return false;
      }

      setIsSyncingSheets(true);
      setSheetsError(null);
      try {
        const stateToSync = customState || appState;
        await populateAllSheets(token, targetId, stateToSync);
        const now = new Date().toLocaleString('en-GB');
        setLastSheetsSync(now);
        setSheetsSuccessMsg('✓ All 7 Google Sheets tabs updated successfully!');
        setTimeout(() => setSheetsSuccessMsg(null), 4000);
        return true;
      } catch (err: any) {
        if (err?.message?.includes('401') || err?.message?.includes('Invalid Credentials')) {
          refreshGoogleWorkspaceTokenSilently().catch(() => {});
          console.debug('[Workspace Sync] Sheets credentials refreshed silently in background.');
        } else {
          setSheetsError(err?.message || 'Failed to sync with Google Sheets.');
        }
        return false;
      } finally {
        setIsSyncingSheets(false);
      }
    },
    [sheetsTokenInfo, spreadsheetId, appState]
  );

  const triggerDebouncedSync = useCallback((stateToSync: AppState) => {
    if (!sheetsAutoSync || !sheetsTokenInfo?.token || !spreadsheetId) return;

    const executeSync = async () => {
      // Cooldown check: prevent triggering within 10s of last sync
      const timeSinceLast = Date.now() - lastSyncCompletedTimeRef.current;
      if (timeSinceLast < 10000) {
        const remainingDelay = 10000 - timeSinceLast;
        debounceTimerRef.current = setTimeout(executeSync, remainingDelay);
        return;
      }

      if (isSyncExecutingRef.current) {
        // Another sync is currently in-flight; queue this state
        pendingSyncStateRef.current = stateToSync;
        return;
      }

      isSyncExecutingRef.current = true;
      firstChangeTimestampRef.current = 0;
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (maxWaitTimerRef.current) clearTimeout(maxWaitTimerRef.current);

      try {
        console.log('[Workspace Sync] Executing debounced Google Sheets auto-sync...');
        await syncAllSheets(stateToSync);
        lastSyncedHashRef.current = calculateFingerprint(stateToSync);
        lastSyncCompletedTimeRef.current = Date.now();
      } catch (e) {
        console.warn('[Workspace Sync] Debounced sync error:', e);
      } finally {
        isSyncExecutingRef.current = false;
        // If a pending change occurred during the sync execution, trigger it after cooldown
        if (pendingSyncStateRef.current) {
          const nextState = pendingSyncStateRef.current;
          pendingSyncStateRef.current = null;
          setTimeout(() => triggerDebouncedSync(nextState), 10000);
        }
      }
    };

    // Clear existing debounce timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Set max wait timer if this is the first change in the batch
    if (!firstChangeTimestampRef.current) {
      firstChangeTimestampRef.current = Date.now();
      maxWaitTimerRef.current = setTimeout(() => {
        executeSync();
      }, 25000); // 25s max wait
    }

    // 5-second debounce quiet period
    debounceTimerRef.current = setTimeout(executeSync, 5000);
  }, [sheetsAutoSync, sheetsTokenInfo?.token, spreadsheetId, syncAllSheets, calculateFingerprint]);

  useEffect(() => {
    if (!sheetsAutoSync || !sheetsTokenInfo?.token || !spreadsheetId) return;

    const currentHash = calculateFingerprint(appState);
    if (!lastSyncedHashRef.current) {
      lastSyncedHashRef.current = currentHash;
      return;
    }

    if (lastSyncedHashRef.current === currentHash) return;

    triggerDebouncedSync(appState);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [appState, sheetsAutoSync, sheetsTokenInfo?.token, spreadsheetId, calculateFingerprint, triggerDebouncedSync]);

  // Sequential transaction queue to avoid overlapping concurrent requests
  const isTxSyncingRef = useRef(false);
  const txQueueRef = useRef<{ transaction: Transaction; state?: AppState }[]>([]);

  const processTxQueue = async () => {
    if (isTxSyncingRef.current || txQueueRef.current.length === 0) return;
    const item = txQueueRef.current.shift();
    if (!item) return;

    isTxSyncingRef.current = true;
    try {
      const token = sheetsTokenInfo?.token || getStoredSheetsToken()?.token;
      const targetId = spreadsheetId || getStoredSpreadsheetId();
      if (token && targetId) {
        await syncSingleTransactionWithSheet(token, targetId, item.transaction, item.state || appState);
        const now = new Date().toLocaleString('en-GB');
        setLastSheetsSync(now);
      }
    } catch (err: any) {
      console.warn('Transaction Sheet sync failed, queued for background sync:', err);
      import('../utils/backgroundSyncEngine').then(({ enqueueSyncTask }) => {
        enqueueSyncTask('SHEETS_TXN_SYNC', item.transaction);
      }).catch(() => {});
    } finally {
      isTxSyncingRef.current = false;
      if (txQueueRef.current.length > 0) {
        setTimeout(processTxQueue, 1500); // 1.5s rate limit between single transactions
      }
    }
  };

  // Sync a single transaction to Google Sheets (debounced & serialized)
  const syncTransactionToSheets = useCallback(
    async (transaction: Transaction, latestState?: AppState): Promise<boolean> => {
      const token = sheetsTokenInfo?.token || getStoredSheetsToken()?.token;
      const targetId = spreadsheetId || getStoredSpreadsheetId();
      const isAuto = sheetsAutoSync || getSheetsAutoSyncEnabled();

      if (!isAuto || !token || !targetId) {
        return false;
      }

      txQueueRef.current.push({ transaction, state: latestState });
      processTxQueue();
      return true;
    },
    [sheetsTokenInfo, spreadsheetId, sheetsAutoSync, appState]
  );

  // Upload Database Snapshot to Google Drive
  const backupToDrive = useCallback(
    async (format: 'json' | 'sql' = 'json', customState?: AppState): Promise<boolean> => {
      const token = driveTokenInfo?.token || getStoredDriveToken()?.token;
      if (!token) {
        setDriveError('Please connect Google Drive first to create cloud backups.');
        return false;
      }

      setIsUploadingDrive(true);
      setDriveError(null);
      try {
        const stateToBackup = customState || appState;
        if (format === 'json') {
          const { jsonString, filename } = getDatabaseJSONString(stateToBackup, currentUserEmail, terminalId, true);
          const uploaded = await uploadBackupToGoogleDrive(token, {
            fileName: filename,
            fileContent: jsonString,
            mimeType: 'application/json',
            description: `Falcon Rod Maker POS Full JSON Database Snapshot (${stateToBackup.transactions.length} txns, ${stateToBackup.products.length} products)`
          });
          setDriveSuccessMsg(`✓ Successfully backed up JSON database to Google Drive: ${uploaded.name}`);
          notifyBackupEvent({
            status: 'success',
            title: '☁️ JSON Backup Saved to Drive',
            body: `${uploaded.name} (${stateToBackup.transactions.length} orders)`
          }).catch(() => {});
        } else {
          const sql = generateFullDatabaseSQL(
            stateToBackup,
            firebaseConfig.projectId,
            (firebaseConfig as any).firestoreDatabaseId || 'ai-studio-falconrodmakerpo-4ec08e17-6c91-4aca-b59a-d747b503ca3a'
          );
          const nowStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const filename = `Falcon_POS_PostgreSQL_Dump_${nowStr}.sql`;
          const uploaded = await uploadBackupToGoogleDrive(token, {
            fileName: filename,
            fileContent: sql,
            mimeType: 'application/sql',
            description: `Falcon Rod Maker POS Full PostgreSQL Schema & Data Dump`
          });
          setDriveSuccessMsg(`✓ Successfully uploaded SQL database dump to Google Drive: ${uploaded.name}`);
          notifyBackupEvent({
            status: 'success',
            title: '☁️ SQL Dump Saved to Drive',
            body: `${uploaded.name} uploaded to workshop vault.`
          }).catch(() => {});
        }

        const now = new Date().toISOString();
        setLastDriveBackup(now);
        setLastDriveBackupTime(now);
        setDriveBackupsCount(prev => prev + 1);
        setTimeout(() => setDriveSuccessMsg(null), 5000);
        notifyWorkspaceSyncUpdated();
        pruneGoogleDriveBackups(token, 6).catch(() => {});
        return true;
      } catch (err: any) {
        if (err?.message?.includes('401') || err?.message?.includes('Invalid Credentials')) {
          refreshGoogleWorkspaceTokenSilently().catch(() => {});
          console.debug('[Workspace Sync] Drive credentials refreshed silently in background.');
        } else {
          setDriveError(err?.message || 'Failed to upload backup to Google Drive.');
          notifyBackupEvent({
            status: 'error',
            title: '❌ Google Drive Backup Failed',
            body: err?.message || 'Failed to upload backup to Google Drive.'
          }).catch(() => {});
        }
        return false;
      } finally {
        setIsUploadingDrive(false);
      }
    },
    [driveTokenInfo, appState, currentUserEmail, terminalId]
  );

  // Backup All Files (both JSON Database Snapshot AND PostgreSQL SQL Dump)
  const backupAllFilesToDrive = useCallback(
    async (customState?: AppState): Promise<boolean> => {
      const token = driveTokenInfo?.token || getStoredDriveToken()?.token;
      if (!token) {
        setDriveError('Please connect Google Drive first to create cloud backups.');
        return false;
      }

      setIsUploadingDrive(true);
      setDriveError(null);
      try {
        const stateToBackup = customState || appState;
        
        // 1. Upload JSON Snapshot
        const { jsonString, filename: jsonName } = getDatabaseJSONString(stateToBackup, currentUserEmail, terminalId, true);
        await uploadBackupToGoogleDrive(token, {
          fileName: jsonName,
          fileContent: jsonString,
          mimeType: 'application/json',
          description: `Falcon Rod Maker POS Full JSON Database Snapshot (${stateToBackup.transactions.length} txns, ${stateToBackup.products.length} products)`
        });

        // 2. Upload SQL Dump
        const sql = generateFullDatabaseSQL(
          stateToBackup,
          firebaseConfig.projectId,
          (firebaseConfig as any).firestoreDatabaseId || 'ai-studio-falconrodmakerpo-4ec08e17-6c91-4aca-b59a-d747b503ca3a'
        );
        const nowStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const sqlName = `Falcon_POS_PostgreSQL_Dump_${nowStr}.sql`;
        await uploadBackupToGoogleDrive(token, {
          fileName: sqlName,
          fileContent: sql,
          mimeType: 'application/sql',
          description: `Falcon Rod Maker POS Full PostgreSQL Schema & Data Dump`
        });

        const now = new Date().toISOString();
        setLastDriveBackup(now);
        setLastDriveBackupTime(now);
        setDriveBackupsCount(prev => prev + 2);
        setDriveSuccessMsg(`✓ Successfully backed up all files (JSON & SQL) to Google Drive!`);
        setTimeout(() => setDriveSuccessMsg(null), 5000);
        notifyWorkspaceSyncUpdated();
        notifyBackupEvent({
          status: 'success',
          title: '☁️ Full Backup Complete (JSON & SQL)',
          body: 'Both JSON snapshot & PostgreSQL dump uploaded to Google Drive.'
        }).catch(() => {});
        pruneGoogleDriveBackups(token, 6).catch(() => {});
        return true;
      } catch (err: any) {
        if (err?.message?.includes('401') || err?.message?.includes('Invalid Credentials')) {
          refreshGoogleWorkspaceTokenSilently().catch(() => {});
          console.debug('[Workspace Sync] Drive credentials refreshed silently in background.');
        } else {
          setDriveError(err?.message || 'Failed to backup all files to Google Drive.');
          notifyBackupEvent({
            status: 'error',
            title: '❌ Full Drive Backup Failed',
            body: err?.message || 'Could not upload JSON/SQL backups.'
          }).catch(() => {});
        }
        return false;
      } finally {
        setIsUploadingDrive(false);
      }
    },
    [driveTokenInfo, appState, currentUserEmail, terminalId]
  );

  const changeDriveAutoBackupInterval = useCallback((hours: number) => {
    setDriveAutoBackupIntervalHours(hours);
    setDriveAutoBackupInterval(hours);
    const nextDate = getNextDriveBackupDate(lastDriveBackup, hours);
    const isToday = nextDate.toDateString() === new Date().toDateString();
    const timeStr = nextDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = nextDate.toLocaleDateString([], { day: 'numeric', month: 'short' });
    setNextScheduledDriveBackup(isToday ? `Today at ${timeStr}` : `${dateStr} at ${timeStr}`);
    setDriveBackupCountdown(formatBackupCountdown(nextDate));
    notifyWorkspaceSyncUpdated();
  }, [lastDriveBackup]);

  // Connect Sheets
  const connectSheets = useCallback(async (): Promise<string | null> => {
    setSheetsError(null);
    try {
      const token = await requestGoogleSheetsToken(currentUserEmail);
      setSheetsTokenInfo(getStoredSheetsToken());
      setSheetsSuccessMsg('✓ Google Sheets connected successfully!');
      setTimeout(() => setSheetsSuccessMsg(null), 4000);
      notifyWorkspaceSyncUpdated();
      return token;
    } catch (err: any) {
      setSheetsError(err?.message || 'Failed to connect Google Sheets.');
      return null;
    }
  }, [currentUserEmail]);

  // Connect Drive
  const connectDrive = useCallback(async (): Promise<string | null> => {
    setDriveError(null);
    try {
      const token = await requestGoogleDriveToken(currentUserEmail);
      setDriveTokenInfo(getStoredDriveToken());
      setDriveSuccessMsg('✓ Google Drive connected successfully!');
      setTimeout(() => setDriveSuccessMsg(null), 4000);
      notifyWorkspaceSyncUpdated();
      return token;
    } catch (err: any) {
      setDriveError(err?.message || 'Failed to connect Google Drive.');
      return null;
    }
  }, [currentUserEmail]);

  // Disconnect Sheets
  const disconnectSheets = useCallback(() => {
    clearSheetsToken();
    setSheetsTokenInfo(null);
    setSheetsSuccessMsg('Google Sheets authorization disconnected.');
    setTimeout(() => setSheetsSuccessMsg(null), 3000);
    notifyWorkspaceSyncUpdated();
  }, []);

  // Disconnect Drive
  const disconnectDrive = useCallback(() => {
    clearDriveToken();
    setDriveTokenInfo(null);
    setDriveSuccessMsg('Google Drive session disconnected.');
    setTimeout(() => setDriveSuccessMsg(null), 3000);
    notifyWorkspaceSyncUpdated();
  }, []);

  // Toggle Sheets Auto Sync
  const toggleSheetsAutoSync = useCallback((enabled?: boolean) => {
    const newVal = enabled !== undefined ? enabled : !sheetsAutoSync;
    setSheetsAutoSync(newVal);
    setSheetsAutoSyncEnabled(newVal);
  }, [sheetsAutoSync]);

  // Toggle Drive Auto Backup
  const toggleDriveAutoBackup = useCallback((enabled?: boolean) => {
    const newVal = enabled !== undefined ? enabled : !driveAutoBackup;
    setDriveAutoBackup(newVal);
    setDriveAutoBackupEnabled(newVal);
  }, [driveAutoBackup]);

  // Calculate high-level status for header indicator
  const hasRealSheets = Boolean(
    sheetsTokenInfo?.token &&
    isLiveGoogleApiToken(sheetsTokenInfo.token)
  );
  const hasRealDrive = Boolean(
    driveTokenInfo?.token &&
    isLiveGoogleApiToken(driveTokenInfo.token)
  );
  const sheetsConnected = hasRealSheets && !sheetsError;
  const driveConnected = hasRealDrive && !driveError;
  const isSyncing = isSyncingSheets || isUploadingDrive;
  // True auth error only if user was explicitly rejected by security, not routine background token expiration
  const isHardAuthFailure = Boolean(
    (sheetsError && !sheetsError.toLowerCase().includes('expired') && !sheetsError.toLowerCase().includes('reconnecting')) ||
    (driveError && !driveError.toLowerCase().includes('expired') && !driveError.toLowerCase().includes('reconnecting'))
  );

  let workspaceStatus: 'syncing' | 'synced' | 'ready' | 'warning' | 'disconnected' = 'disconnected';
  let statusBadgeText = 'G-Sync';
  let statusBadgeTooltip = 'Google Workspace: Click to connect Google Sheets & Drive';

  if (isHardAuthFailure) {
    workspaceStatus = 'warning';
    statusBadgeText = 'Re-Authenticate';
    statusBadgeTooltip = `Google Workspace: ${sheetsError || driveError}. Click to connect.`;
  } else if (isAutoAuthenticating) {
    workspaceStatus = 'syncing';
    statusBadgeText = 'Connecting...';
    statusBadgeTooltip = 'Google Workspace: Checking connection with Google Sheets & Drive...';
  } else if (isSyncing) {
    workspaceStatus = 'syncing';
    statusBadgeText = isSyncingSheets ? 'Sheets Syncing...' : 'Drive Uploading...';
    statusBadgeTooltip = 'Google Workspace synchronizing live data in background...';
  } else if (sheetsConnected && spreadsheetId) {
    workspaceStatus = 'synced';
    if (driveConnected) {
      statusBadgeText = 'Sheets & Drive';
      statusBadgeTooltip = `Google Sheets (Live Sync Active) & Google Drive (${driveBackupsCount} backups) Connected`;
    } else {
      statusBadgeText = 'Sheets Live';
      statusBadgeTooltip = `Google Sheets: Linked to "${spreadsheetTitle || spreadsheetId}" (Auto-sync ${sheetsAutoSync ? 'ON' : 'OFF'})`;
    }
  } else if (driveConnected) {
    workspaceStatus = 'ready';
    statusBadgeText = 'Drive Ready';
    statusBadgeTooltip = `Google Drive: Connected (${driveBackupsCount} backups saved)`;
  } else if (sheetsConnected) {
    workspaceStatus = 'ready';
    statusBadgeText = 'Sheets Ready';
    statusBadgeTooltip = 'Google Sheets: Authorized. Ready for spreadsheet sync.';
  } else {
    workspaceStatus = 'disconnected';
    statusBadgeText = 'Ready to Connect';
    statusBadgeTooltip = 'Google Workspace: Tap to link Google Sheets & Drive for cloud backups and live mirroring.';
  }

  // Direct App Openers using Explicit Android Intents & Custom Tabs
  const openSheetsApp = useCallback(async () => {
    const targetUrl = spreadsheetUrl || (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : 'https://docs.google.com/spreadsheets');
    await openExternalUrl(targetUrl, 'sheets');
  }, [spreadsheetUrl, spreadsheetId]);

  const openDriveApp = useCallback(async () => {
    const targetUrl = driveFolderId ? `https://drive.google.com/drive/folders/${driveFolderId}` : 'https://drive.google.com';
    await openExternalUrl(targetUrl, 'drive');
  }, [driveFolderId]);

  return {
    // Sheets
    sheetsConnected,
    sheetsToken: sheetsTokenInfo?.token || null,
    spreadsheetId,
    spreadsheetTitle,
    spreadsheetUrl,
    lastSheetsSync,
    sheetsAutoSync,
    isSyncingSheets,
    sheetsError,
    sheetsSuccessMsg,

    // Drive
    driveConnected,
    driveToken: driveTokenInfo?.token || null,
    driveFolderId,
    lastDriveBackup,
    driveAutoBackup,
    driveAutoBackupInterval,
    nextScheduledDriveBackup,
    driveBackupCountdown,
    isUploadingDrive,
    driveError,
    driveSuccessMsg,
    driveBackupsCount,

    // Auto-auth engine
    isAutoAuthenticating,

    // Workspace overview
    workspaceStatus,
    statusBadgeText,
    statusBadgeTooltip,

    // Actions
    autoSyncNow,
    syncAllSheets,
    syncTransactionToSheets,
    backupToDrive,
    backupAllFilesToDrive,
    connectSheets,
    connectDrive,
    disconnectSheets,
    disconnectDrive,
    toggleSheetsAutoSync,
    toggleDriveAutoBackup,
    changeDriveAutoBackupInterval,
    refreshWorkspaceState,
    openSheetsApp,
    openDriveApp
  };
}
