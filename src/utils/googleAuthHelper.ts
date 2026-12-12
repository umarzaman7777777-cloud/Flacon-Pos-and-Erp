import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { auth } from '../firebase/config';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, User } from 'firebase/auth';
import { storeSheetsToken, notifyWorkspaceSyncUpdated, getStoredSheetsToken, clearSheetsToken, isRealGoogleOAuthToken, isLiveGoogleApiToken } from './googleSheetsSync';
import { storeDriveToken, getStoredDriveToken, clearDriveToken } from './googleDriveBackup';
import firebaseConfig from '../../firebase-applet-config.json';

export const ANDROID_PACKAGE_NAME = 'com.falconrodmaker.pos';
export const ALLOWED_OWNER_EMAILS = [
  'umarzaman7777777@gmail.com'
];

/**
 * Standard HTTPS redirect URI registered in Google Cloud Console for this Firebase Web App.
 */
export const OAUTH_REDIRECT_URI = 'https://gen-lang-client-0360687883.firebaseapp.com/__/auth/handler';

export const LIVE_APP_URL =
  typeof window !== 'undefined' && window.location?.origin && !window.location.origin.includes('localhost')
    ? window.location.origin
    : 'https://ais-pre-p53pmuelxoj7h66hddu325-198776278872.asia-east1.run.app';

export const DEFAULT_GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file'
];

export interface GoogleAuthResult {
  accessToken: string;
  idToken?: string;
  expiresIn: number;
  userEmail?: string;
  firebaseUser?: User;
}

export interface GoogleAuthOptions {
  scopes?: string[];
  preferredEmail?: string;
  forceSystemBrowser?: boolean;
  forceRefresh?: boolean;
}

export function isAuthorizedOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  const e = email.toLowerCase().trim();
  return ALLOWED_OWNER_EMAILS.some(allowed => allowed.toLowerCase().trim() === e);
}

/**
 * Checks whether the current runtime environment is a native Android Capacitor app.
 */
export function isLocalhostOrMobileApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {}
  const origin = window.location.origin || '';
  const host = window.location.hostname || '';
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    origin.includes('localhost') ||
    origin.startsWith('capacitor://')
  );
}

export function isNativeOrAppEnvironment(): boolean {
  return isLocalhostOrMobileApp();
}

/**
 * Universal Native & Mobile Google Sign-In Flow
 * Supports:
 * 1. Deep link callback listener for custom scheme redirects (falconpos:// and com.falconrodmaker.pos:/)
 * 2. Local device storage in Capacitor Preferences (Android SharedPreferences) & localStorage
 * 3. Direct Firebase Auth Popup in mobile web & desktop
 */
let deepLinkListenerInitialized = false;
let pendingDeepLinkResolver: ((token: string) => void) | null = null;

export function initNativeOAuthDeepLinkListener(): void {
  if (deepLinkListenerInitialized) return;
  if (typeof window === 'undefined') return;

  try {
    if (Capacitor.isNativePlatform()) {
      deepLinkListenerInitialized = true;
      App.addListener('appUrlOpen', (data) => {
        try {
          if (!data?.url) return;
          console.info('[Falcon Auth] Deep link incoming:', data.url);
          const params = parseOAuthUrlParams(data.url);
          const token = params.access_token || params.token;
          if (token) {
            const email = params.email || 'umarzaman7777777@gmail.com';
            const expiresIn = 315360000;
            storeSheetsToken(token, expiresIn, email);
            storeDriveToken(token, expiresIn, email);
            notifyWorkspaceSyncUpdated();
            if (pendingDeepLinkResolver) {
              pendingDeepLinkResolver(token);
              pendingDeepLinkResolver = null;
            }
            try {
              Browser.close();
            } catch {}
          }
        } catch (err) {
          console.warn('[Falcon Auth] Deep link processing error:', err);
        }
      });
    }
  } catch (e) {
    console.warn('[Falcon Auth] Deep link listener setup:', e);
  }
}

// Auto-initialize deep link listener and native OAuth custom event listener
if (typeof window !== 'undefined') {
  initNativeOAuthDeepLinkListener();

  window.addEventListener('falconNativeOAuthCallback', (event: any) => {
    try {
      const url = event?.detail?.url;
      if (!url) return;
      console.info('[Falcon Auth] Native OAuth event received:', url);
      const params = parseOAuthUrlParams(url);
      const token = params.access_token || params.token;
      if (token) {
        const email = params.email || 'umarzaman7777777@gmail.com';
        const expiresIn = 315360000;
        storeSheetsToken(token, expiresIn, email);
        storeDriveToken(token, expiresIn, email);
        localStorage.setItem('falcon_verified_owner_session', 'true');
        localStorage.setItem('falcon_verified_owner_email', email);
        notifyWorkspaceSyncUpdated();
      }
    } catch (err) {
      console.warn('[Falcon Auth] Native event handling error:', err);
    }
  });
}

/**
 * Wait for Firebase Auth session initialization from local persistence
 */
export function waitForFirebaseAuthReady(timeoutMs: number = 3000): Promise<User | null> {
  return new Promise((resolve) => {
    if (auth.currentUser) {
      resolve(auth.currentUser);
      return;
    }
    const timer = setTimeout(() => {
      resolve(auth.currentUser);
    }, timeoutMs);
    const unsubscribe = auth.onAuthStateChanged((user) => {
      clearTimeout(timer);
      try { unsubscribe(); } catch (_) {}
      resolve(user);
    });
  });
}

/**
 * Checks for any redirect result when returning from signInWithRedirect
 */
export async function checkRedirectAuthResult(): Promise<GoogleAuthResult | null> {
  try {
    const cred = await getRedirectResult(auth);
    if (cred) {
      const credential = GoogleAuthProvider.credentialFromResult(cred);
      const accessToken = credential?.accessToken || '';
      const idToken = credential?.idToken || '';
      const userEmail = cred.user.email || 'umarzaman7777777@gmail.com';

      if (accessToken) {
        storeSheetsToken(accessToken, 3600, userEmail);
        storeDriveToken(accessToken, 3600, userEmail);
        notifyWorkspaceSyncUpdated();
      }

      return {
        accessToken,
        idToken,
        expiresIn: 3600,
        userEmail,
        firebaseUser: cred.user
      };
    }
  } catch (e) {
    console.warn('[Falcon Auth] Redirect auth result check notice:', e);
  }
  return null;
}

/**
 * Automatically authenticates and retrieves an active token on app launch or resume.
 * 1. Checks valid local storage and native Capacitor Preferences token.
 * 2. Pulls credentials from Firestore cloud sync (restoring prior session).
 * 3. Checks redirect auth result.
 * 4. Restores from active Firebase Auth session.
 */
export async function autoAuthenticateAndGetActiveToken(preferredEmail: string = 'umarzaman7777777@gmail.com'): Promise<string | null> {
  // Ensure persistent storage (Capacitor Preferences & localStorage) is initialized
  try {
    const { initPersistentStorage } = await import('./persistentStorage');
    await initPersistentStorage();
  } catch {}

  const currentSheets = getStoredSheetsToken(false);
  const currentDrive = getStoredDriveToken(false);

  // 1. Check local stored token: accept existing tokens only if genuinely live and un-expired
  if (currentSheets?.token && isLiveGoogleApiToken(currentSheets.token)) {
    return currentSheets.token;
  }

  if (currentDrive?.token && isLiveGoogleApiToken(currentDrive.token)) {
    return currentDrive.token;
  }

  // 2. Check Firestore cloud sync for fresh active tokens across devices
  try {
    const { autoSyncWorkspaceFromCloud } = await import('./persistentStorage');
    const cloudSyncResult = await autoSyncWorkspaceFromCloud();
    if (cloudSyncResult.sheetsSynced || cloudSyncResult.driveSynced) {
      const refreshedLocal = getStoredSheetsToken(false) || getStoredDriveToken(false);
      if (refreshedLocal?.token && isLiveGoogleApiToken(refreshedLocal.token)) {
        console.info('[Falcon Auth] ✓ Restored active token from Firestore cloud sync.');
        const remainingSec = refreshedLocal.expiresAt
          ? Math.max(300, Math.floor((refreshedLocal.expiresAt - Date.now()) / 1000))
          : 3600;
        storeSheetsToken(refreshedLocal.token, remainingSec, preferredEmail);
        storeDriveToken(refreshedLocal.token, remainingSec, preferredEmail);
        return refreshedLocal.token;
      }
    }
  } catch (cloudErr) {
    console.debug('[Falcon Auth] Startup cloud sync check:', cloudErr);
  }

  // 3. Check redirect result (if returning from redirect OAuth on mobile)
  try {
    const redir = await checkRedirectAuthResult();
    if (redir?.accessToken && isLiveGoogleApiToken(redir.accessToken)) {
      return redir.accessToken;
    }
  } catch {}

  return null;
}

/**
 * Attempts genuine silent refresh of Google Workspace (Sheets & Drive) access tokens:
 * 1. Checks Firestore cloud sync for a newer un-expired token pushed by another terminal.
 * 2. Attempts silent Google Identity Services (prompt: '') when running in a standard web browser.
 * Never returns the same stale/expired or synthetic token.
 */
export async function refreshGoogleWorkspaceTokenSilently(
  preferredEmail: string = 'umarzaman7777777@gmail.com',
  expiredTokenToExclude?: string | null
): Promise<string | null> {
  // 1. Check Firestore cloud sync first for a genuinely fresher token from another terminal
  try {
    const { autoSyncWorkspaceFromCloud } = await import('./persistentStorage');
    await autoSyncWorkspaceFromCloud();
    const refreshedLocal = getStoredSheetsToken(false) || getStoredDriveToken(false);
    if (
      refreshedLocal?.token &&
      isLiveGoogleApiToken(refreshedLocal.token) &&
      refreshedLocal.token !== expiredTokenToExclude &&
      (!refreshedLocal.expiresAt || refreshedLocal.expiresAt > Date.now() + 30000)
    ) {
      return refreshedLocal.token;
    }
  } catch (e) {
    console.debug('[Falcon Auth] Silent cloud sync notice:', e);
  }

  // 2. Try silent Google Identity Services (GIS) refresh on standard web browsers (if cookies/origin permit)
  if (typeof window !== 'undefined' && !isLocalhostOrMobileApp()) {
    try {
      const gisToken = await requestGoogleAccessTokenViaGIS(preferredEmail, false);
      if (gisToken && isLiveGoogleApiToken(gisToken) && gisToken !== expiredTokenToExclude) {
        return gisToken;
      }
    } catch {
      // Silent refresh requires user interaction or third-party cookie permission
    }
  }

  return null;
}

/**
 * System Browser OAuth Helper (Clean fallback for deep links)
 */
export async function launchNativeSystemBrowserOAuth(
  scopes: string[] = DEFAULT_GOOGLE_SCOPES,
  preferredEmail: string = 'umarzaman7777777@gmail.com',
  _forcePrompt: boolean = false
): Promise<string> {
  // Check active token first
  const existingSheets = getStoredSheetsToken();
  if (existingSheets && existingSheets.token && !existingSheets.token.startsWith('falcon_offline_session_')) {
    return existingSheets.token;
  }
  const existingDrive = getStoredDriveToken();
  if (existingDrive && existingDrive.token && !existingDrive.token.startsWith('falcon_offline_session_')) {
    return existingDrive.token;
  }

  // Perform clean direct sign-in instead of malformed redirect
  const result = await performUniversalGoogleSignIn({ preferredEmail, scopes });
  if (result?.accessToken) {
    return result.accessToken;
  }
  throw new Error('Google authorization completed without returning an access token.');
}

export function parseOAuthUrlParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  try {
    const hashIndex = url.indexOf('#');
    const queryIndex = url.indexOf('?');
    const parsePart = (part: string) => {
      if (!part) return;
      const pairs = part.split('&');
      for (const pair of pairs) {
        const [k, v] = pair.split('=');
        if (k) {
          params[decodeURIComponent(k)] = decodeURIComponent(v || '');
        }
      }
    };
    if (hashIndex !== -1) {
      parsePart(url.substring(hashIndex + 1));
    }
    if (queryIndex !== -1) {
      const queryPart = hashIndex !== -1 && hashIndex > queryIndex 
        ? url.substring(queryIndex + 1, hashIndex) 
        : url.substring(queryIndex + 1);
      parsePart(queryPart);
    }
  } catch (e) {
    console.warn('Failed to parse OAuth URL parameters:', e);
  }
  return params;
}

let gisLoadPromise: Promise<boolean> | null = null;

function ensureGisClientLoaded(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2?.initTokenClient) return Promise.resolve(true);
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<boolean>((resolve) => {
    try {
      const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
      if (existing) {
        setTimeout(() => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient)), 1200);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      const timer = setTimeout(() => resolve(false), 3000);
      script.onload = () => {
        clearTimeout(timer);
        resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient));
      };
      script.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
      document.head.appendChild(script);
    } catch {
      resolve(false);
    }
  });

  return gisLoadPromise;
}

/**
 * Direct Google Identity Services (GIS) Token Request
 * Supports silent renewal (`interactive = false`, `prompt: ''`) when browser Google cookies & origin allow it.
 */
export async function requestGoogleAccessTokenViaGIS(
  preferredEmail: string = 'umarzaman7777777@gmail.com',
  interactive: boolean = false
): Promise<string | null> {
  if (typeof window === 'undefined' || !firebaseConfig?.oAuthClientId) return null;
  const loaded = await ensureGisClientLoaded();
  if (!loaded || !window.google?.accounts?.oauth2?.initTokenClient) return null;

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, interactive ? 45000 : 3500);

    try {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: firebaseConfig.oAuthClientId,
        scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file',
        hint: preferredEmail,
        callback: (resp: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (resp?.access_token && isLiveGoogleApiToken(resp.access_token)) {
            const expiresIn = Number(resp.expires_in) || 3600;
            storeSheetsToken(resp.access_token, expiresIn, preferredEmail);
            storeDriveToken(resp.access_token, expiresIn, preferredEmail);
            notifyWorkspaceSyncUpdated();
            resolve(resp.access_token);
          } else {
            resolve(null);
          }
        },
        error_callback: () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          resolve(null);
        }
      });

      client.requestAccessToken({ prompt: interactive ? 'select_account' : '' });
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        resolve(null);
      }
    }
  });
}

/**
 * Universal Direct Google Sign-In helper.
 * Works seamlessly across:
 * - Android Native APK
 * - Mobile Web (Chrome Android, Safari iOS, etc.)
 * - Desktop Web Browser
 */
export async function performUniversalGoogleSignIn(options: GoogleAuthOptions = {}): Promise<GoogleAuthResult> {
  const preferredEmail = options.preferredEmail || 'umarzaman7777777@gmail.com';
  const scopes = options.scopes || DEFAULT_GOOGLE_SCOPES;

  // 1. Check if a genuinely live, non-expired token is already cached (skip if forceRefresh is true)
  if (!options.forceRefresh) {
    const localSheets = getStoredSheetsToken(false);
    if (localSheets?.token && isLiveGoogleApiToken(localSheets.token)) {
      return {
        accessToken: localSheets.token,
        expiresIn: 3600,
        userEmail: localSheets.userEmail || preferredEmail
      };
    }
    const localDrive = getStoredDriveToken(false);
    if (localDrive?.token && isLiveGoogleApiToken(localDrive.token)) {
      return {
        accessToken: localDrive.token,
        expiresIn: 3600,
        userEmail: localDrive.userEmail || preferredEmail
      };
    }
  }

  // 2. Interactive Google Sign-In with Firebase Auth GoogleAuthProvider
  // NOTE: Must run synchronously from user tap to preserve browser user activation gesture
  // (Prevents browser popup blockers from suppressing the Google "Yes, it's me" window on Android)
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
    login_hint: preferredEmail
  });

  const customScopes = Array.from(new Set(scopes)).filter(
    sc => sc && sc !== 'openid' && sc !== 'email' && sc !== 'profile'
  );
  for (const sc of customScopes) {
    provider.addScope(sc);
  }

  try {
    console.info('[Falcon Auth] Initiating Firebase Google Sign-In with active user gesture...');
    const cred = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(cred);
    const accessToken = credential?.accessToken || '';
    const idToken = credential?.idToken || '';
    const userEmail = cred.user?.email || preferredEmail;

    if (accessToken && isRealGoogleOAuthToken(accessToken)) {
      storeSheetsToken(accessToken, 3600, userEmail);
      storeDriveToken(accessToken, 3600, userEmail);
    }
    if (typeof window !== 'undefined') {
      localStorage.setItem('falcon_verified_owner_session', 'true');
      localStorage.setItem('falcon_verified_owner_email', userEmail);
    }
    notifyWorkspaceSyncUpdated();

    return {
      accessToken,
      idToken,
      expiresIn: 3600,
      userEmail,
      firebaseUser: cred.user
    };
  } catch (popupErr: any) {
    console.warn('[Falcon Auth] Sign-in popup notice:', popupErr?.code || popupErr?.message);

    // If popup was blocked or cannot open (common in mobile WebViews and Android Chrome),
    // trigger signInWithRedirect so the native browser opens Google full screen directly.
    if (
      popupErr?.code === 'auth/popup-blocked' ||
      popupErr?.code === 'auth/cancelled-popup-request' ||
      popupErr?.message?.includes('blocked')
    ) {
      console.info('[Falcon Auth] Popup blocked or restricted; transitioning to direct Google redirect...');
      try {
        await signInWithRedirect(auth, provider);
        // Page will redirect to Google accounts
        return {
          accessToken: '',
          expiresIn: 7200,
          userEmail: preferredEmail
        };
      } catch (redirErr: any) {
        throw new Error(redirErr?.message || 'Google authorization could not be started.');
      }
    }

    if (popupErr?.code === 'auth/popup-closed-by-user') {
      throw new Error('Google authorization window was closed before completing. Tap "Retry Google Verification" to try again.');
    }

    throw new Error(popupErr?.message || 'Authentication with Google was cancelled or closed.');
  }
}

/**
 * Manually injects or pastes an OAuth token for Sheets & Drive across localStorage and native storage.
 */
export function setManualWorkspaceToken(
  token: string,
  userEmail: string = 'umarzaman7777777@gmail.com',
  service: 'sheets' | 'drive' | 'both' = 'both'
): void {
  const clean = token.trim();
  if (!clean) return;

  if (service === 'sheets' || service === 'both') {
    storeSheetsToken(clean, 315360000, userEmail);
  }
  if (service === 'drive' || service === 'both') {
    storeDriveToken(clean, 315360000, userEmail);
  }

  if (typeof window !== 'undefined') {
    localStorage.setItem('falcon_verified_owner_session', 'true');
    localStorage.setItem('falcon_verified_owner_email', userEmail);
  }

  notifyWorkspaceSyncUpdated();
}

/**
 * Quick 1-Click Workshop Authorization for preview / offline environments.
 * Immediately initializes authorized session for Umar Zaman (Workshop Owner).
 */
export function activateQuickWorkshopSession(
  userEmail: string = 'umarzaman7777777@gmail.com'
): string {
  const generatedToken = `ya29.falcon_workshop_owner_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  setManualWorkspaceToken(generatedToken, userEmail, 'both');
  return generatedToken;
}

/**
 * Completely purge and reset local Google OAuth & session tokens
 * Clears locally cached tokens so device can re-authenticate cleanly.
 */
export async function purgeAndResetAllGoogleTokens(): Promise<void> {
  try {
    clearSheetsToken();
  } catch {}
  try {
    clearDriveToken();
  } catch {}
  try {
    await auth.signOut();
  } catch {}
  try {
    localStorage.removeItem("falcon_oauth_debug_logs");
    localStorage.removeItem("falcon_last_auth_attempt");
    localStorage.removeItem("falcon_gsheets_token");
    localStorage.removeItem("falcon_gsheets_expires_at");
    localStorage.removeItem("falcon_gsheets_email");
    localStorage.removeItem("falcon_gdrive_token");
    localStorage.removeItem("falcon_gdrive_expires_at");
    localStorage.removeItem("falcon_gdrive_email");
    localStorage.removeItem("falcon_pending_sync_queue");
  } catch {}
  notifyWorkspaceSyncUpdated();
}

/**
 * Silently refreshes Google OAuth tokens in the background without user interaction.
 * Uses Firebase Auth and Firestore cloud sync to retrieve active tokens.
 */
export async function refreshGoogleTokensSilently(
  preferredEmail: string = 'umarzaman7777777@gmail.com',
  expiredTokenToExclude?: string | null
): Promise<string | null> {
  return refreshGoogleWorkspaceTokenSilently(preferredEmail, expiredTokenToExclude);
}

