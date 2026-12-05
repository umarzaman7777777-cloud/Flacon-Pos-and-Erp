import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { AppState, Transaction } from '../types';
import { getPersistent, setPersistent } from './persistentStorage';
import {
  getStoredSheetsToken,
  getStoredSpreadsheetId,
  populateAllSheets,
  syncSingleTransactionWithSheet,
  notifyWorkspaceSyncUpdated
} from './googleSheetsSync';
import {
  getStoredDriveToken,
  uploadBackupToGoogleDrive,
  setLastDriveBackupTime
} from './googleDriveBackup';
import { getDatabaseJSONString } from './syncReport';
import { refreshGoogleWorkspaceTokenSilently } from './googleAuthHelper';

const QUEUE_STORAGE_KEY = 'falcon_pending_sync_queue';

export const SYNC_ENGINE_EVENT = 'falcon-bg-sync-updated';

export type SyncTaskType = 'SHEETS_FULL_SYNC' | 'SHEETS_TXN_SYNC' | 'DRIVE_BACKUP';

export interface SyncTask {
  id: string;
  type: SyncTaskType;
  payload?: any;
  createdAt: string;
  retries: number;
  status: 'pending' | 'syncing' | 'failed';
  lastError?: string;
  nextRetryAt?: number;
}

export interface BackgroundSyncSummary {
  total: number;
  pending: number;
  failed: number;
  syncing: number;
  isFlushing: boolean;
  isOnline: boolean;
}

let isFlushing = false;
let stateGetter: (() => AppState) | null = null;
let engineInitialized = false;

function notifyBgSyncUpdated(queue?: SyncTask[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(SYNC_ENGINE_EVENT, {
        detail: queue ?? getPendingSyncQueue()
      })
    );
  } catch {}
}

/**
 * Retrieve the persistent pending sync queue
 */
export function getPendingSyncQueue(): SyncTask[] {
  try {
    const raw = getPersistent(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getBackgroundSyncSummary(): BackgroundSyncSummary {
  const queue = getPendingSyncQueue();
  return {
    total: queue.length,
    pending: queue.filter(t => t.status === 'pending').length,
    failed: queue.filter(t => t.status === 'failed').length,
    syncing: queue.filter(t => t.status === 'syncing').length,
    isFlushing,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true
  };
}

/**
 * Save the pending sync queue to persistent storage
 */
export async function savePendingSyncQueue(queue: SyncTask[]): Promise<void> {
  try {
    const trimmed = queue.slice(0, 50);
    await setPersistent(QUEUE_STORAGE_KEY, JSON.stringify(trimmed));
    notifyBgSyncUpdated(trimmed);
  } catch (err) {
    console.warn('[SyncEngine] Failed to save queue:', err);
  }
}

/**
 * Add a new sync task to the persistent queue
 */
export async function enqueueSyncTask(type: SyncTaskType, payload?: any): Promise<void> {
  const queue = getPendingSyncQueue();

  // Deduplicate full sync or drive backup tasks if already queued/waiting retry
  if (type === 'SHEETS_FULL_SYNC' || type === 'DRIVE_BACKUP') {
    const existing = queue.find(t => t.type === type && (t.status === 'pending' || t.status === 'failed'));
    if (existing) {
      existing.createdAt = new Date().toISOString();
      existing.status = 'pending';
      existing.nextRetryAt = 0;
      await savePendingSyncQueue(queue);
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        flushSyncQueue().catch(() => {});
      }
      return;
    }
  }

  const newTask: SyncTask = {
    id: `sync_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    type,
    payload,
    createdAt: new Date().toISOString(),
    retries: 0,
    status: 'pending',
    nextRetryAt: 0
  };

  queue.push(newTask);
  await savePendingSyncQueue(queue);

  // Trigger background sync worker registration if supported
  tryRegisterServiceWorkerSync();

  // Try to flush immediately if online
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    flushSyncQueue().catch(() => {});
  }
}

/**
 * Process pending sync tasks with exponential retry backoff (never silently drops failed tasks)
 */
export async function flushSyncQueue(
  customState?: AppState,
  options?: { ignoreBackoff?: boolean }
): Promise<number> {
  if (isFlushing) return 0;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;

  const queue = getPendingSyncQueue();
  if (queue.length === 0) return 0;

  isFlushing = true;
  notifyBgSyncUpdated(queue);
  let processedCount = 0;
  const remainingQueue: SyncTask[] = [];
  const now = Date.now();

  const appState = customState || (stateGetter ? stateGetter() : null);

  for (const task of queue) {
    // Respect exponential backoff cooldown unless explicitly retried
    if (!options?.ignoreBackoff && task.nextRetryAt && task.nextRetryAt > now) {
      remainingQueue.push(task);
      continue;
    }

    try {
      if (task.type === 'SHEETS_FULL_SYNC') {
        const token = getStoredSheetsToken();
        const spreadsheetId = getStoredSpreadsheetId();
        if (token?.token && spreadsheetId && appState) {
          await populateAllSheets(token.token, spreadsheetId, appState);
          processedCount++;
          continue;
        }
        task.lastError = !token?.token
          ? 'Google Sheets sign-in paused'
          : !spreadsheetId
          ? 'No spreadsheet linked yet'
          : 'Workspace state loading';
      } else if (task.type === 'SHEETS_TXN_SYNC') {
        const token = getStoredSheetsToken();
        const spreadsheetId = getStoredSpreadsheetId();
        const txn: Transaction = task.payload;
        if (token?.token && spreadsheetId && txn && appState) {
          await syncSingleTransactionWithSheet(token.token, spreadsheetId, txn, appState);
          processedCount++;
          continue;
        }
        task.lastError = !token?.token ? 'Google Sheets sign-in paused' : 'Pending workspace link';
      } else if (task.type === 'DRIVE_BACKUP') {
        const driveToken = getStoredDriveToken();
        if (driveToken?.token && appState) {
          const { jsonString, filename } = getDatabaseJSONString(
            appState,
            driveToken.userEmail || 'umarzaman7777777@gmail.com',
            'mobile_terminal',
            true
          );
          await uploadBackupToGoogleDrive(driveToken.token, {
            fileName: filename,
            fileContent: jsonString,
            mimeType: 'application/json',
            description: `Automated Background Backup (${appState.transactions?.length || 0} invoices)`
          });
          setLastDriveBackupTime(new Date().toISOString());
          processedCount++;
          continue;
        }
        task.lastError = 'Google Drive sign-in paused';
      }

      // Requirements not yet ready (e.g. token renewing): apply gentle backoff and retain task
      task.retries += 1;
      const delayMs = Math.min(10 * 60 * 1000, 15000 * Math.pow(2, Math.min(task.retries, 5)));
      task.nextRetryAt = Date.now() + delayMs;
      task.status = task.retries >= 5 ? 'failed' : 'pending';
      remainingQueue.push(task);
    } catch (err: any) {
      console.warn(`[SyncEngine] Error executing task ${task.id}:`, err?.message || err);
      const errMsg = String(err?.message || err || '');
      if (errMsg.includes('401') || errMsg.includes('token') || errMsg.includes('UNAUTHENTICATED')) {
        refreshGoogleWorkspaceTokenSilently().catch(() => {});
      }
      task.retries += 1;
      task.status = 'failed';
      task.lastError = errMsg || 'Network or API error';
      const delayMs = Math.min(10 * 60 * 1000, 20000 * Math.pow(2, Math.min(task.retries, 5)));
      task.nextRetryAt = Date.now() + delayMs;
      remainingQueue.push(task);
    }
  }

  isFlushing = false;
  await savePendingSyncQueue(remainingQueue);

  if (processedCount > 0) {
    notifyWorkspaceSyncUpdated();
  }

  return processedCount;
}

/**
 * Reset backoff cooldowns on all pending/failed tasks and immediately attempt sync
 */
export async function retryFailedSyncTasks(customState?: AppState): Promise<number> {
  const queue = getPendingSyncQueue().map(task => ({
    ...task,
    status: 'pending' as const,
    nextRetryAt: 0,
    retries: Math.min(task.retries, 2)
  }));
  await savePendingSyncQueue(queue);
  return await flushSyncQueue(customState, { ignoreBackoff: true });
}

/**
 * Clear all queued background sync tasks
 */
export async function clearAllSyncTasks(): Promise<void> {
  await savePendingSyncQueue([]);
}

/**
 * Register Service Worker Background Sync tag if supported
 */
function tryRegisterServiceWorkerSync() {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'SyncManager' in window) {
    try {
      navigator.serviceWorker.ready
        .then((reg: any) => {
          if (reg.sync?.register) {
            return reg.sync.register('falcon-sync-sheets');
          }
        })
        .catch(err => {
          console.debug('[SyncEngine] Background sync registration:', err);
        });
    } catch {}
  }
}

/**
 * Initialize the Continuous Background Sync Engine
 * Sets up hooks for:
 * 1. App backgrounding (@capacitor/app) -> flushes pending items before process sleep
 * 2. App resuming (@capacitor/app) -> flushes pending items upon return
 * 3. Page visibility change (document.visibilityState === 'hidden')
 * 4. Window focus, beforeunload & pagehide
 * 5. Window online event
 * 6. Periodic interval timer & proactive silent token renewal
 */
export function initBackgroundSyncEngine(getState: () => AppState): () => void {
  if (engineInitialized) {
    stateGetter = getState;
    return () => {};
  }
  engineInitialized = true;
  stateGetter = getState;

  console.info('[SyncEngine] Initializing Continuous Background Sync Engine...');

  let appStateListenerRemove: (() => void) | null = null;

  const handleForegroundResume = async () => {
    try {
      const { autoSyncWorkspaceFromCloud } = await import('./persistentStorage');
      await autoSyncWorkspaceFromCloud();
    } catch {}

    const curState = getState();
    flushSyncQueue(curState).catch(e => console.debug('[SyncEngine] Resume flush notice:', e));
  };

  try {
    if (Capacitor.isNativePlatform()) {
      App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) {
          flushSyncQueue(getState()).catch(e => console.warn('[SyncEngine] Background flush error:', e));
        } else {
          handleForegroundResume();
        }
      }).then(handle => {
        appStateListenerRemove = () => handle.remove();
      });
    }
  } catch (err) {
    console.warn('[SyncEngine] App listener error:', err);
  }

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      flushSyncQueue(getState()).catch(() => {});
    } else if (document.visibilityState === 'visible') {
      handleForegroundResume();
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  const handleWindowFocus = () => {
    handleForegroundResume();
  };
  window.addEventListener('focus', handleWindowFocus);

  const handleOnline = () => {
    console.info('[SyncEngine] Network connection restored: flushing sync queue...');
    flushSyncQueue(getState(), { ignoreBackoff: true }).catch(() => {});
  };
  window.addEventListener('online', handleOnline);

  const handlePageHide = () => {
    flushSyncQueue(getState()).catch(() => {});
  };
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('beforeunload', handlePageHide);

  const intervalId = setInterval(() => {
    const queue = getPendingSyncQueue();
    if (queue.length > 0 && typeof navigator !== 'undefined' && navigator.onLine) {
      flushSyncQueue(getState()).catch(() => {});
    }
  }, 25000);

  const tokenRefreshIntervalId = setInterval(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      refreshGoogleWorkspaceTokenSilently().catch(() => {});
    }
  }, 35 * 60 * 1000);

  const bootTimer = setTimeout(() => {
    flushSyncQueue(getState()).catch(() => {});
  }, 2000);

  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('focus', handleWindowFocus);
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('beforeunload', handlePageHide);
    clearInterval(intervalId);
    clearInterval(tokenRefreshIntervalId);
    clearTimeout(bootTimer);
    if (appStateListenerRemove) appStateListenerRemove();
    engineInitialized = false;
  };
}
