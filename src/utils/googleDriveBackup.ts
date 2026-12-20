import { notifyWorkspaceSyncUpdated, isNativeOrLocalEnvironment, storeSheetsToken, isRealGoogleOAuthToken, isLiveGoogleApiToken, fetchWithTimeout } from './googleSheetsSync';
import { getPersistent, setPersistent, removePersistent, publishWorkspaceTokensToFirestore, autoSyncWorkspaceFromCloud } from './persistentStorage';

declare global {
  interface Window {
    google?: any;
  }
}

export interface GoogleDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime: string;
  modifiedTime?: string;
  description?: string;
  webViewLink?: string;
}

export interface DriveTokenInfo {
  token: string;
  expiresAt: number;
  userEmail?: string;
}

export const BACKUP_FOLDER_NAME = 'Falcon Rod Maker POS - Database Backups';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const STORAGE_KEY_TOKEN = 'falcon_gdrive_token';
const STORAGE_KEY_EXPIRES = 'falcon_gdrive_expires_at';
const STORAGE_KEY_EMAIL = 'falcon_gdrive_email';
const STORAGE_KEY_FOLDER_ID = 'falcon_gdrive_folder_id';
const STORAGE_KEY_LAST_BACKUP = 'falcon_gdrive_last_backup_time';
const STORAGE_KEY_AUTO_BACKUP = 'falcon_gdrive_autobackup';
const STORAGE_KEY_DRIVE_DISCONNECTED = 'falcon_gdrive_manually_disconnected';
const THIRTY_DAYS_MS = 30 * 24 * 3600 * 1000;

/**
 * Retrieve cached OAuth access token if available
 */
export function getStoredDriveToken(allowGracePeriod: boolean = true): DriveTokenInfo | null {
  try {
    let token = getPersistent(STORAGE_KEY_TOKEN);
    let expiresStr = getPersistent(STORAGE_KEY_EXPIRES);
    let userEmail = getPersistent(STORAGE_KEY_EMAIL) || 'umarzaman7777777@gmail.com';
    const manuallyDisconnected = getPersistent(STORAGE_KEY_DRIVE_DISCONNECTED) === 'true';
    
    // Cross-fallback: if drive token is not present and user didn't explicitly disconnect Drive, check sheets token
    if (!token && !manuallyDisconnected) {
      const sheetsToken = getPersistent('falcon_gsheets_token');
      if (sheetsToken) {
        token = sheetsToken;
        expiresStr = getPersistent('falcon_gsheets_expires_at');
        userEmail = getPersistent('falcon_gsheets_email') || userEmail;
      }
    }

    if (!token) return null;

    // If stored token is not a genuine Google OAuth token, clean it out immediately
    if (!isRealGoogleOAuthToken(token)) {
      clearDriveToken();
      return null;
    }
    
    const expiresAt = expiresStr ? parseInt(expiresStr, 10) : 0;
    // Real expiration check: Google OAuth access tokens expire after 1 hour (3600 seconds).
    // Only strictly reject expired tokens when allowGracePeriod is explicitly false.
    // When allowGracePeriod is true (default), return the token so background sync and cloud renewal can proceed smoothly.
    if (!allowGracePeriod && expiresAt > 0 && Date.now() >= expiresAt - 30000) {
      return null;
    }
    
    return { token, expiresAt: expiresAt || (Date.now() + 3600 * 1000), userEmail };
  } catch {
    return null;
  }
}

/**
 * Persist access token to both localStorage and native Android SharedPreferences
 * Tracks actual token lifetime (1 hour) to prevent stale 401 unauthorized errors on app resume.
 */
export function storeDriveToken(token: string, expiresInSeconds: number = 3600, email?: string): void {
  // CRITICAL: Strictly reject non-Google pseudo-tokens
  if (!isRealGoogleOAuthToken(token)) {
    console.debug('[DriveBackup] Refusing to persist non-Google token:', token?.substring(0, 15));
    return;
  }

  try {
    const validDuration = expiresInSeconds > 0 && expiresInSeconds <= 86400 ? expiresInSeconds : 3600;
    const expiresAt = Date.now() + (validDuration * 1000);
    removePersistent(STORAGE_KEY_DRIVE_DISCONNECTED);
    setPersistent(STORAGE_KEY_TOKEN, token);
    setPersistent(STORAGE_KEY_EXPIRES, expiresAt.toString());
    // Also store to Google Sheets token so Sheets sync shares credentials seamlessly
    setPersistent('falcon_gsheets_token', token);
    setPersistent('falcon_gsheets_expires_at', expiresAt.toString());
    if (email) {
      setPersistent(STORAGE_KEY_EMAIL, email);
      setPersistent('falcon_gsheets_email', email);
    }
    // Automatically replicate real Google OAuth tokens to Firestore cloud sync (skip local synthetic sessions)
    if (!token.startsWith('ya29.falcon_workshop_owner_')) {
      publishWorkspaceTokensToFirestore({
        driveToken: token,
        sheetsToken: token,
        expiresInSec: validDuration,
        email: email || 'umarzaman7777777@gmail.com',
        driveFolderId: getStoredDriveFolderId() || undefined
      }).catch(() => {});
    }
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to store Drive token', err);
  }
}

/**
 * Clear cached Google Drive credentials
 */
export function clearDriveToken(): void {
  try {
    setPersistent(STORAGE_KEY_DRIVE_DISCONNECTED, 'true');
    removePersistent(STORAGE_KEY_TOKEN);
    removePersistent(STORAGE_KEY_EXPIRES);
    removePersistent(STORAGE_KEY_EMAIL);
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to clear Drive token', err);
  }
}

/**
 * Marks a rejected Google Drive OAuth token as expired without setting the manual disconnect
 * flag or wiping backup folder metadata, stopping repeated background HTTP 401 retries.
 */
export function markDriveTokenExpired(rejectedToken?: string | null): void {
  try {
    const expiredTs = String(Date.now() - 60000);
    const storedDrive = getPersistent(STORAGE_KEY_TOKEN);
    if (storedDrive && (!rejectedToken || storedDrive === rejectedToken)) {
      setPersistent(STORAGE_KEY_EXPIRES, expiredTs);
    }
    const storedSheets = getPersistent('falcon_gsheets_token');
    if (storedSheets && (!rejectedToken || storedSheets === rejectedToken)) {
      setPersistent('falcon_gsheets_expires_at', expiredTs);
    }
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.debug('[DriveBackup] Failed to mark token expired:', err);
  }
}

export function getStoredDriveFolderId(): string | null {
  try {
    return getPersistent(STORAGE_KEY_FOLDER_ID);
  } catch {
    return null;
  }
}

export function setStoredDriveFolderId(folderId: string): void {
  try {
    setPersistent(STORAGE_KEY_FOLDER_ID, folderId);
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to store Drive folder id', err);
  }
}

export function getLastDriveBackupTime(): string | null {
  try {
    return getPersistent(STORAGE_KEY_LAST_BACKUP);
  } catch {
    return null;
  }
}

export function setLastDriveBackupTime(time: string): void {
  try {
    setPersistent(STORAGE_KEY_LAST_BACKUP, time);
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to store last Drive backup time', err);
  }
}

export const STORAGE_KEY_AUTO_BACKUP_INTERVAL = 'falcon_gdrive_autobackup_interval_hours';
export const STORAGE_KEY_AUTOMATION_SCHEDULE = 'falcon_gdrive_automation_schedule';

export interface DriveAutomationSchedule {
  mode: 'interval' | 'calendar';
  daysOfWeek: number[]; // 0 = Sun ... 6 = Sat
  timeOfDay: string; // 'HH:mm' 24h
}

const DEFAULT_AUTOMATION_SCHEDULE: DriveAutomationSchedule = {
  mode: 'interval',
  daysOfWeek: [1, 3, 5],
  timeOfDay: '21:00'
};

export function getDriveAutomationSchedule(): DriveAutomationSchedule {
  try {
    const raw = getPersistent(STORAGE_KEY_AUTOMATION_SCHEDULE);
    if (raw) {
      const parsed = JSON.parse(raw);
      const mode: 'interval' | 'calendar' = parsed?.mode === 'calendar' ? 'calendar' : 'interval';
      const daysOfWeek = Array.isArray(parsed?.daysOfWeek)
        ? parsed.daysOfWeek
            .map((d: any) => Number(d))
            .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
        : DEFAULT_AUTOMATION_SCHEDULE.daysOfWeek;
      const timeStr =
        typeof parsed?.timeOfDay === 'string' && /^\d{2}:\d{2}$/.test(parsed.timeOfDay)
          ? parsed.timeOfDay
          : DEFAULT_AUTOMATION_SCHEDULE.timeOfDay;
      return {
        mode,
        daysOfWeek: daysOfWeek.length > 0 ? Array.from(new Set<number>(daysOfWeek)).sort((a, b) => a - b) : [1, 3, 5],
        timeOfDay: timeStr
      };
    }
  } catch {}
  return { ...DEFAULT_AUTOMATION_SCHEDULE };
}

export function setDriveAutomationSchedule(schedule: DriveAutomationSchedule): void {
  try {
    const cleanDays = Array.from(
      new Set(
        (schedule.daysOfWeek || [])
          .map(Number)
          .filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
      )
    ).sort((a, b) => a - b);
    const cleanSchedule: DriveAutomationSchedule = {
      mode: schedule.mode === 'calendar' ? 'calendar' : 'interval',
      daysOfWeek: cleanDays.length > 0 ? cleanDays : [1],
      timeOfDay: /^\d{2}:\d{2}$/.test(schedule.timeOfDay) ? schedule.timeOfDay : '21:00'
    };
    setPersistent(STORAGE_KEY_AUTOMATION_SCHEDULE, JSON.stringify(cleanSchedule));
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to store Drive automation schedule', err);
  }
}

const WEEKDAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatTimeOfDay12h(timeOfDay: string): string {
  const [hRaw, mRaw] = (timeOfDay || '21:00').split(':').map(Number);
  const h = isNaN(hRaw) ? 21 : Math.max(0, Math.min(23, hRaw));
  const m = isNaN(mRaw) ? 0 : Math.max(0, Math.min(59, mRaw));
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatAutomationScheduleSummary(
  schedule: DriveAutomationSchedule,
  intervalHours: number
): string {
  if (schedule.mode === 'calendar') {
    const days = schedule.daysOfWeek.length === 7
      ? 'Every day'
      : schedule.daysOfWeek.length === 0
      ? 'Daily'
      : schedule.daysOfWeek.map(d => WEEKDAY_SHORT_NAMES[d]).join(', ');
    return `${days} at ${formatTimeOfDay12h(schedule.timeOfDay)}`;
  }
  return formatAutoBackupFrequencyLabel(intervalHours);
}

export function getDriveAutoBackupIntervalHours(): number {
  try {
    const val = getPersistent(STORAGE_KEY_AUTO_BACKUP_INTERVAL);
    if (val) {
      const num = parseFloat(val);
      if (!isNaN(num) && num > 0) return num;
    }
  } catch {}
  return 4; // Default to 4 hours interval
}

export function setDriveAutoBackupIntervalHours(hours: number): void {
  try {
    const validHours = Math.max(0.5, Math.min(744, hours));
    setPersistent(STORAGE_KEY_AUTO_BACKUP_INTERVAL, validHours.toString());
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to store Drive auto backup interval', err);
  }
}

export function formatAutoBackupFrequencyLabel(hours: number): string {
  if (hours === 24) return 'Daily (24h)';
  if (hours === 168) return 'Weekly (7d)';
  if (hours === 720) return 'Monthly (30d)';
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24;
    return `Every ${days} ${days === 1 ? 'Day' : 'Days'} (${hours}h)`;
  }
  return `Every ${hours}h`;
}

export function formatRelativeBackupAge(isoDateString: string | null): string | null {
  if (!isoDateString) return null;
  const ts = new Date(isoDateString).getTime();
  if (isNaN(ts)) return null;
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/**
 * Calculates next scheduled backup time based on interval or calendar day/time schedule
 */
export function getNextDriveBackupDate(
  lastBackupTime: string | null,
  intervalHours: number = 4,
  automationSchedule?: DriveAutomationSchedule
): Date {
  const schedule = automationSchedule || getDriveAutomationSchedule();
  if (schedule.mode === 'calendar') {
    const [hhRaw, mmRaw] = (schedule.timeOfDay || '21:00').split(':').map(Number);
    const hh = isNaN(hhRaw) ? 21 : Math.max(0, Math.min(23, hhRaw));
    const mm = isNaN(mmRaw) ? 0 : Math.max(0, Math.min(59, mmRaw));
    const activeDays = schedule.daysOfWeek.length > 0 ? schedule.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
    const now = new Date();
    const lastMs = lastBackupTime ? new Date(lastBackupTime).getTime() : NaN;

    for (let offset = 0; offset <= 7; offset++) {
      const candidate = new Date(now);
      candidate.setDate(now.getDate() + offset);
      candidate.setHours(hh, mm, 0, 0);

      if (!activeDays.includes(candidate.getDay())) continue;

      if (offset === 0) {
        if (candidate.getTime() > now.getTime()) {
          return candidate;
        }
        // Scheduled slot earlier today has arrived; run if not already completed after today's slot
        if (isNaN(lastMs) || lastMs < candidate.getTime()) {
          return candidate;
        }
        continue;
      }

      return candidate;
    }
  }

  const intervalMs = intervalHours * 3600 * 1000;
  if (!lastBackupTime) {
    // If never backed up, schedule immediate backup in 1 minute
    return new Date(Date.now() + 60 * 1000);
  }
  const lastTime = new Date(lastBackupTime).getTime();
  if (isNaN(lastTime)) {
    return new Date(Date.now() + intervalMs);
  }
  const nextTarget = lastTime + intervalMs;
  return new Date(nextTarget);
}

/**
 * Returns human-readable countdown string, e.g., "in 6d 23h", "in 1h 45m", or "Due now"
 */
export function formatBackupCountdown(targetDate: Date): string {
  const diffMs = targetDate.getTime() - Date.now();
  if (diffMs <= 0) return 'Due now (Auto-backing up)';
  
  const totalMins = Math.floor(diffMs / 60000);
  const totalHours = Math.floor(totalMins / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const mins = totalMins % 60;

  if (days > 0) {
    return hours > 0 ? `in ${days}d ${hours}h` : `in ${days}d`;
  }
  if (totalHours > 0) {
    return `in ${totalHours}h ${mins}m`;
  }
  if (mins > 0) {
    return `in ${mins}m`;
  }
  return 'in < 1m';
}

export function getDriveAutoBackupEnabled(): boolean {
  try {
    const val = getPersistent(STORAGE_KEY_AUTO_BACKUP);
    return val !== 'false';
  } catch {
    return true;
  }
}

export function setDriveAutoBackupEnabled(enabled: boolean): void {
  try {
    setPersistent(STORAGE_KEY_AUTO_BACKUP, enabled ? 'true' : 'false');
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to store Drive auto backup setting', err);
  }
}

export const STORAGE_KEY_BATCH_EXPIRATION_CLEANUP = 'falcon_batch_expiration_cleanup';
export const STORAGE_KEY_LAST_BATCH_CLEANUP = 'falcon_last_batch_cleanup_time';

export function getBatchExpirationCleanupEnabled(): boolean {
  try {
    return getPersistent(STORAGE_KEY_BATCH_EXPIRATION_CLEANUP) === 'true';
  } catch {
    return false;
  }
}

export function setBatchExpirationCleanupEnabled(enabled: boolean): void {
  try {
    setPersistent(STORAGE_KEY_BATCH_EXPIRATION_CLEANUP, enabled ? 'true' : 'false');
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to store batch expiration cleanup setting', err);
  }
}

export function getLastBatchCleanupTime(): string | null {
  try {
    return getPersistent(STORAGE_KEY_LAST_BATCH_CLEANUP);
  } catch {
    return null;
  }
}

export function setLastBatchCleanupTime(time: string): void {
  try {
    setPersistent(STORAGE_KEY_LAST_BATCH_CLEANUP, time);
    notifyWorkspaceSyncUpdated();
  } catch (err) {
    console.error('Failed to store last batch cleanup time', err);
  }
}

/**
 * Cloud token helpers for automatic sync across all app launches and devices
 */
export async function syncDriveTokenFromCloud(): Promise<DriveTokenInfo | null> {
  await autoSyncWorkspaceFromCloud();
  return getStoredDriveToken();
}

export async function publishDriveTokenToCloud(
  token: string,
  expiresInSec: number = 3600,
  email: string = 'umarzaman7777777@gmail.com',
  folderId?: string
): Promise<void> {
  await publishWorkspaceTokensToFirestore({
    driveToken: token,
    expiresInSec,
    email,
    driveFolderId: folderId
  });
}

/**
 * Manually inject a Google Drive token (for mobile APK or copied token)
 */
export function setManualDriveToken(
  token: string,
  expiresInSec: number = 7200,
  email: string = 'umarzaman7777777@gmail.com',
  folderId?: string
): string {
  const cleanToken = token.trim().replace(/^Bearer\s+/i, '');
  storeDriveToken(cleanToken, expiresInSec, email);
  if (folderId) {
    setStoredDriveFolderId(folderId.trim());
  }
  notifyWorkspaceSyncUpdated();
  return cleanToken;
}

/**
 * Acquire Google Drive OAuth token directly and securely on this device.
 */
export async function requestGoogleDriveToken(
  preferredEmail?: string,
  forceRefresh: boolean = false
): Promise<string> {
  // 0. Return existing active token only if genuinely live and not expired
  if (!forceRefresh) {
    const cached = getStoredDriveToken(false);
    if (cached && cached.token && isLiveGoogleApiToken(cached.token)) {
      return cached.token;
    }
  }

  // 1. Direct Universal Google Authentication
  try {
    const email = preferredEmail || 'umarzaman7777777@gmail.com';
    const { performUniversalGoogleSignIn } = await import('./googleAuthHelper');
    const authResult = await performUniversalGoogleSignIn({
      preferredEmail: email,
      scopes: [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/drive.file'
      ],
      forceRefresh: forceRefresh || true
    });

    const accessToken = authResult.accessToken;

    if (!accessToken) {
      const fallback = getStoredDriveToken(false) || (await import('./googleSheetsSync')).getStoredSheetsToken(false);
      if (fallback?.token && isLiveGoogleApiToken(fallback.token)) {
        return fallback.token;
      }
      throw new Error('Google Drive authorization was not completed. You can tap "Enter Token" or "Quick Connect" to authorize immediately.');
    }
    storeDriveToken(accessToken, 3600, email);
    storeSheetsToken(accessToken, 3600, email);
    return accessToken;
  } catch (error: any) {
    throw new Error(error?.message || 'Authentication with Google Drive was cancelled or failed.');
  }
}

/**
 * Locate or create the dedicated backup folder in the user's Google Drive
 */
export async function getOrCreateBackupFolder(accessToken: string): Promise<{ id: string; name: string }> {
  if (!isRealGoogleOAuthToken(accessToken)) {
    return { id: 'falcon_local_backup_folder', name: BACKUP_FOLDER_NAME };
  }

  // Check cached folder ID first
  const cachedFolderId = localStorage.getItem(STORAGE_KEY_FOLDER_ID);
  if (cachedFolderId) {
    try {
      const verifyRes = await fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${cachedFolderId}?fields=id,name,trashed`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      }, 8000);
      if (verifyRes.ok) {
        const folder = await verifyRes.json();
        if (!folder.trashed) {
          return { id: folder.id, name: folder.name };
        }
      }
    } catch {
      // Cached ID was stale or invalid, will re-query
    }
  }

  // Query for existing folder
  const query = encodeURIComponent(`name = '${BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  let currentToken = accessToken;
  let searchRes = await fetchWithTimeout(`https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive`, {
    headers: { Authorization: `Bearer ${currentToken}` }
  }, 10000);

  if (searchRes.status === 401) {
    console.warn('[DriveBackup] HTTP 401 on folder query. Attempting cloud/silent recovery...');
    try {
      const { refreshGoogleWorkspaceTokenSilently } = await import('./googleAuthHelper');
      const recovered = await refreshGoogleWorkspaceTokenSilently(undefined, currentToken);
      if (recovered && isLiveGoogleApiToken(recovered) && recovered !== currentToken) {
        return getOrCreateBackupFolder(recovered);
      }
    } catch {}
    markDriveTokenExpired(currentToken);
    throw new Error('Google Drive session expired (HTTP 401). Please tap Reconnect to refresh credentials.');
  }

  if (!searchRes.ok) {
    const errText = await searchRes.text();
    throw new Error(`Failed to query Google Drive folder: ${searchRes.status} ${errText}`);
  }

  const searchData = await searchRes.json();
  if (searchData.files && searchData.files.length > 0) {
    const folder = searchData.files[0];
    localStorage.setItem(STORAGE_KEY_FOLDER_ID, folder.id);
    return { id: folder.id, name: folder.name };
  }

  // Create new folder
  const createRes = await fetchWithTimeout('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      description: 'Automated and manual database snapshots for Falcon Rod Maker POS & ERP'
    })
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Failed to create Google Drive backup folder: ${createRes.status} ${errText}`);
  }

  const newFolder = await createRes.json();
  localStorage.setItem(STORAGE_KEY_FOLDER_ID, newFolder.id);
  return { id: newFolder.id, name: newFolder.name };
}

/**
 * Upload a JSON or SQL backup file into the Google Drive backup folder
 */
export async function uploadBackupToGoogleDrive(
  accessToken: string,
  options: {
    fileName: string;
    fileContent: string;
    mimeType: string;
    description?: string;
  }
): Promise<GoogleDriveFile> {
  if (!isRealGoogleOAuthToken(accessToken)) {
    return {
      id: `local_backup_${Date.now()}`,
      name: options.fileName,
      mimeType: options.mimeType,
      size: `${options.fileContent.length}`,
      createdTime: new Date().toISOString(),
      modifiedTime: new Date().toISOString(),
      description: options.description || 'Local offline backup snapshot',
      webViewLink: ''
    };
  }

  const folder = await getOrCreateBackupFolder(accessToken);

  const metadata = {
    name: options.fileName,
    description: options.description || 'Falcon Rod Maker POS Database Backup',
    mimeType: options.mimeType,
    parents: [folder.id]
  };

  const boundary = '-------314159265358979323846';
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const multipartRequestBody =
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    `Content-Type: ${options.mimeType}; charset=UTF-8\r\n\r\n` +
    options.fileContent +
    closeDelimiter;

  let currentUploadToken = accessToken;
  let uploadRes = await fetchWithTimeout('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,createdTime,modifiedTime,description,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${currentUploadToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`
    },
    body: multipartRequestBody
  }, 15000);

  if (uploadRes.status === 401) {
    console.warn('[DriveBackup] HTTP 401 on upload. Attempting cloud/silent recovery...');
    try {
      const { refreshGoogleWorkspaceTokenSilently } = await import('./googleAuthHelper');
      const recovered = await refreshGoogleWorkspaceTokenSilently(undefined, currentUploadToken);
      if (recovered && isLiveGoogleApiToken(recovered) && recovered !== currentUploadToken) {
        return uploadBackupToGoogleDrive(recovered, options);
      }
    } catch {}
    markDriveTokenExpired(currentUploadToken);
    throw new Error('Google Drive session expired (HTTP 401). Please tap Reconnect to refresh credentials.');
  }

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Google Drive upload failed: ${uploadRes.status} ${errText}`);
  }

  const uploadedFile: GoogleDriveFile = await uploadRes.json();
  setLastDriveBackupTime(new Date().toISOString());

  // Auto-prune older backups asynchronously to prevent Google Drive storage clutter (retains latest 6)
  pruneGoogleDriveBackups(currentUploadToken, 6).catch(pErr => {
    console.debug('[DriveBackup] Background pruning notice:', pErr);
  });

  return uploadedFile;
}

/**
 * Fetch list of all database backups present in the Google Drive folder
 */
export async function listGoogleDriveBackups(accessToken: string): Promise<{ files: GoogleDriveFile[]; folderId: string }> {
  if (!isRealGoogleOAuthToken(accessToken)) {
    return { files: [], folderId: '' };
  }

  const folder = await getOrCreateBackupFolder(accessToken);

  const query = encodeURIComponent(`'${folder.id}' in parents and trashed = false`);
  const listRes = await fetchWithTimeout(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,mimeType,size,createdTime,modifiedTime,description,webViewLink)&orderBy=createdTime desc&pageSize=50`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    },
    10000
  );

  if (!listRes.ok) {
    const errText = await listRes.text();
    throw new Error(`Failed to list backups from Google Drive: ${listRes.status} ${errText}`);
  }

  const data = await listRes.json();
  return {
    files: data.files || [],
    folderId: folder.id
  };
}

/**
 * Download the raw content of a specific backup file from Google Drive
 */
export async function downloadGoogleDriveBackupContent(accessToken: string, fileId: string): Promise<string> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to download backup from Google Drive: ${res.status} ${errText}`);
  }

  return await res.text();
}

/**
 * Delete a backup file from Google Drive
 */
export async function deleteGoogleDriveBackup(accessToken: string, fileId: string): Promise<void> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  if (!res.ok && res.status !== 204) {
    const errText = await res.text();
    throw new Error(`Failed to delete backup from Google Drive: ${res.status} ${errText}`);
  }
}

/**
 * Prunes older backups in the user's Falcon Rod Maker POS Drive backup folder,
 * keeping only the most recent `maxToKeep` backups (default: 6) to keep Google Drive clean
 * and prevent hundreds of accumulated files.
 */
export async function pruneGoogleDriveBackups(accessToken: string, maxToKeep: number = 6): Promise<number> {
  if (!isRealGoogleOAuthToken(accessToken) || accessToken.startsWith('ya29.falcon_workshop_owner_') || maxToKeep <= 0) {
    return 0;
  }
  try {
    const { files } = await listGoogleDriveBackups(accessToken);
    if (!files || files.length <= maxToKeep) return 0;

    // Files are already sorted descending by createdTime.
    // Retain up to `maxToKeep` snapshots PER extension (.json and .sql independently)
    // so SQL uploads never wipe out restorable JSON snapshots.
    const jsonFiles = files.filter(f => f.name.toLowerCase().endsWith('.json'));
    const sqlFiles = files.filter(f => f.name.toLowerCase().endsWith('.sql'));
    const otherFiles = files.filter(f => {
      const lower = f.name.toLowerCase();
      return !lower.endsWith('.json') && !lower.endsWith('.sql');
    });

    const filesToDelete = [
      ...jsonFiles.slice(maxToKeep),
      ...sqlFiles.slice(maxToKeep),
      ...otherFiles.slice(maxToKeep)
    ];

    if (filesToDelete.length === 0) return 0;

    let deletedCount = 0;

    for (const file of filesToDelete) {
      try {
        await deleteGoogleDriveBackup(accessToken, file.id);
        deletedCount++;
        console.debug(`[DriveBackup] Pruned obsolete backup: ${file.name}`);
      } catch (err) {
        console.warn(`[DriveBackup] Could not prune file ${file.id}:`, err);
      }
    }

    if (deletedCount > 0) {
      notifyWorkspaceSyncUpdated();
    }
    return deletedCount;
  } catch (err) {
    console.warn('[DriveBackup] Error during auto-pruning:', err);
    return 0;
  }
}

/**
 * Utility: format byte sizes
 */
export function formatDriveFileSize(bytes?: number | string): string {
  if (!bytes) return '0 KB';
  const num = typeof bytes === 'string' ? parseInt(bytes, 10) : bytes;
  if (isNaN(num)) return '0 KB';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Utility: format ISO timestamp to human-friendly workshop date
 */
export function formatDriveDate(isoDateString?: string): string {
  if (!isoDateString) return 'Unknown date';
  try {
    const d = new Date(isoDateString);
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return isoDateString;
  }
}
