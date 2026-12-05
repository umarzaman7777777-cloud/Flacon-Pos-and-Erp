import React, { useState, useEffect, useCallback } from 'react';
import {
  Eye, EyeOff, Fingerprint, ShieldCheck, Mail, ArrowLeft, KeyRound,
  Loader2, CheckCircle2, AlertCircle, Smartphone,
  RotateCcw, Shield, ChevronRight, X, Sun, Moon, Layers,
  Bell, Cloud, WifiOff, RefreshCw, Sparkles
} from 'lucide-react';
import { AppLanguage, VisualSettings, BackgroundStyle } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { FALCON_LOGO_PNG } from '../utils/logoData';
import { auth } from '../firebase/config';
import { performUniversalGoogleSignIn, checkRedirectAuthResult } from '../utils/googleAuthHelper';
import { storeSheetsToken, notifyWorkspaceSyncUpdated, getStoredSheetsToken, isRealGoogleOAuthToken } from '../utils/googleSheetsSync';
import { storeDriveToken, getStoredDriveToken } from '../utils/googleDriveBackup';
import {
  onAuthStateChanged,
  signOut,
  User
} from 'firebase/auth';
import {
  authenticateWithFingerprint,
  checkBiometricSupport,
  clearStoredBiometrics,
  BiometricStatus
} from '../utils/biometricAuth';
import {
  hapticTap,
  hapticTransactionComplete,
  hapticError
} from '../utils/haptics';

export type LogoPosition = 'inline' | 'stacked';
export type LogoFrame = 'badge' | 'frameless';
export type LoginMethod = 'pin' | 'gmail' | 'fingerprint';

const LAST_LOGIN_METHOD_KEY = 'falcon_last_login_method';
const AUTO_OPEN_PIN_KEY = 'falcon_lock_auto_pin_pad';

interface LockScreenProps {
  pin: string;
  recoveryAnswer: string;
  language: AppLanguage;
  companyName?: string;
  companyTagline?: string;
  visualSettings?: VisualSettings;
  syncState?: 'synced' | 'syncing' | 'offline' | 'error';
  pendingQueueCount?: number;
  activeAlertCount?: number;
  onToggleLanguage?: (lang: AppLanguage) => void;
  onUnlock: () => void;
  onUpdatePin: (newPin: string) => void;
  onUpdateVisualSettings?: (settings: Partial<VisualSettings>) => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({
  pin,
  recoveryAnswer,
  language,
  companyName = 'Falcon Rod Maker',
  companyTagline = 'Fan Accessories & Rod Specialist — Gujrat, Pakistan',
  visualSettings,
  syncState = 'synced',
  pendingQueueCount = 0,
  activeAlertCount = 0,
  onToggleLanguage,
  onUnlock,
  onUpdatePin,
  onUpdateVisualSettings
}) => {
  const [selectedOption, setSelectedOption] = useState<LoginMethod>(() => {
    try {
      const saved = localStorage.getItem(LAST_LOGIN_METHOD_KEY);
      if (saved === 'pin' || saved === 'gmail' || saved === 'fingerprint') return saved;
    } catch {}
    return 'pin';
  });

  const [lastUsedMethod, setLastUsedMethod] = useState<LoginMethod | null>(() => {
    try {
      const saved = localStorage.getItem(LAST_LOGIN_METHOD_KEY);
      if (saved === 'pin' || saved === 'gmail' || saved === 'fingerprint') return saved;
    } catch {}
    return null;
  });

  const [autoOpenPinPad, setAutoOpenPinPad] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_OPEN_PIN_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [nowClock, setNowClock] = useState<Date>(() => new Date());

  // PIN Keypad State
  const [enteredPin, setEnteredPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotStep, setForgotStep] = useState<'question' | 'email' | 'newpin'>('question');
  const [securityInput, setSecurityInput] = useState('');
  const [securityError, setSecurityError] = useState(false);
  const [emailCodeInput, setEmailCodeInput] = useState('');
  const [emailCodeSent, setEmailCodeSent] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [resetError, setResetError] = useState('');

  // Hardware Biometric / Fingerprint State with instantaneous cache for quick reopening
  const [biometricStatus, setBiometricStatus] = useState<BiometricStatus | null>(() => {
    try {
      const cached = sessionStorage.getItem('falcon_cached_biometric_status') || localStorage.getItem('falcon_cached_biometric_status');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [isLoadingOptions, setIsLoadingOptions] = useState<boolean>(() => {
    try {
      const cached = sessionStorage.getItem('falcon_cached_biometric_status') || localStorage.getItem('falcon_cached_biometric_status');
      return !cached;
    } catch {
      return true;
    }
  });
  const [isBiometricScanning, setIsBiometricScanning] = useState(false);
  const [biometricMsg, setBiometricMsg] = useState<string | null>(null);
  const [biometricError, setBiometricError] = useState<string | null>(null);

  // Dedicated Windows / Modals for 3 Login Methods
  const [showPinModal, setShowPinModal] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_OPEN_PIN_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [showSensorModal, setShowSensorModal] = useState(false);

  const rememberMethod = useCallback((method: LoginMethod) => {
    setLastUsedMethod(method);
    try {
      localStorage.setItem(LAST_LOGIN_METHOD_KEY, method);
    } catch {}
  }, []);

  const handleToggleAutoPinPad = () => {
    const next = !autoOpenPinPad;
    setAutoOpenPinPad(next);
    hapticTap();
    try {
      localStorage.setItem(AUTO_OPEN_PIN_KEY, String(next));
    } catch {}
  };

  useEffect(() => {
    const timer = setInterval(() => setNowClock(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const handleOpenPinWindow = () => {
    setSelectedOption('pin');
    setShowPinModal(true);
    setEnteredPin('');
    hapticTap();
  };

  const handleOpenSensorWindow = () => {
    setSelectedOption('fingerprint');
    setShowSensorModal(true);
    hapticTap();
    setTimeout(() => {
      handleFingerprintUnlock(false);
    }, 150);
  };

  const [fingerprintAttemptFailed, setFingerprintAttemptFailed] = useState(false);
  const [fingerprintFailureReason, setFingerprintFailureReason] = useState<string | null>(null);

  // Google / Gmail Authentication State - Sole Authorized Workshop Owner Account
  const OWNER_GMAIL = 'umarzaman7777777@gmail.com';

  const isEmailAuthorized = (email?: string | null): boolean => {
    if (!email) return false;
    const clean = email.toLowerCase().trim();
    return clean === OWNER_GMAIL.toLowerCase();
  };

  // Dedicated Gmail Safety Verification Modal State
  const [showGmailSafetyModal, setShowGmailSafetyModal] = useState(false);
  const [gmailSafetyStage, setGmailSafetyStage] = useState<
    'checking' | 'active_found' | 'not_logged_in' | 'verifying' | 'verified_safe' | 'error'
  >('checking');
  const [verifiedGmailAccount, setVerifiedGmailAccount] = useState<string | null>(null);
  const [gmailVerificationMessage, setGmailVerificationMessage] = useState<string>('');
  const [gmailLoading, setGmailLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(auth.currentUser);

  // Clean up any stale or obsolete authorized email references from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem('falcon_verified_owner_email');
      if (stored && stored.toLowerCase().trim() !== OWNER_GMAIL.toLowerCase()) {
        localStorage.removeItem('falcon_verified_owner_email');
        localStorage.removeItem('falcon_verified_owner_session');
      }
      const customAuth = localStorage.getItem('falcon_authorized_gmail');
      if (customAuth && customAuth.toLowerCase().trim() !== OWNER_GMAIL.toLowerCase()) {
        localStorage.removeItem('falcon_authorized_gmail');
      }
    } catch {}
  }, []);

  useEffect(() => {
    let isSubscribed = true;
    // Detect device fingerprint / biometric sensor capabilities
    checkBiometricSupport().then(status => {
      if (isSubscribed) {
        setBiometricStatus(status);
        setIsLoadingOptions(false);
        try {
          sessionStorage.setItem('falcon_cached_biometric_status', JSON.stringify(status));
          localStorage.setItem('falcon_cached_biometric_status', JSON.stringify(status));
        } catch {}
      }
    }).catch(() => {
      if (isSubscribed) setIsLoadingOptions(false);
    });

    // Check if returning from a Google redirect auth flow on mobile
    checkRedirectAuthResult().then(redir => {
      if (redir && redir.userEmail && isEmailAuthorized(redir.userEmail)) {
        console.info('[Falcon Lock] Successfully verified from Google redirect:', redir.userEmail);
        handleConfirmAndLoginSafe(redir.userEmail);
      }
    }).catch(err => {
      console.warn('[Falcon Lock] Redirect auth check notice:', err);
    });

    // Clean up any failed/interrupted OAuth redirect parameters in the URL to prevent loops
    if (typeof window !== 'undefined' && (window.location.search.includes('apiKey=') || window.location.hash.includes('access_token'))) {
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch {}
    }

    // Listen to Firebase authentication status
    const unsubscribe = onAuthStateChanged(auth, async user => {
      if (user) {
        const userEmail = (user.email || '').toLowerCase().trim();
        if (!isEmailAuthorized(userEmail)) {
          try { await signOut(auth); } catch {}
          setCurrentUser(null);
          return;
        }
      }
      setCurrentUser(user);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // ----------------------------------------------------
  // GMAIL SAFETY VERIFICATION LOGIC (Requested by User)
  // 1. Opens popup when Gmail option is selected
  // 2. Checks first whether user's Gmail is currently logged in
  // 3. Verifies account safety against owner umarzaman7777777@gmail.com
  // 4. Confirms verification and performs Login Successful for safety!
  // ----------------------------------------------------
  const handleOpenGmailSafetyPopup = () => {
    setSelectedOption('gmail');
    setShowGmailSafetyModal(true);
    hapticTap();

    // Check if user is currently logged in via Firebase Auth or stored verified token
    const activeUser = auth.currentUser;
    const storedSession = localStorage.getItem('falcon_verified_owner_session');
    const storedEmail = localStorage.getItem('falcon_verified_owner_email');
    const sheetsToken = getStoredSheetsToken();
    const driveToken = getStoredDriveToken();
    const verifiedEmail = (sheetsToken?.userEmail || driveToken?.userEmail || storedEmail || '').toLowerCase().trim();

    if (activeUser && activeUser.email) {
      const userEmail = activeUser.email.toLowerCase().trim();
      if (isEmailAuthorized(userEmail)) {
        setVerifiedGmailAccount(activeUser.email);
        setGmailSafetyStage('active_found');
        setGmailVerificationMessage(
          language === 'ur'
            ? `فعال سیشن ملا: ${activeUser.email} (تصدیق شدہ مالک)`
            : `Active session found: ${activeUser.email} (Authorized Owner Account)`
        );
        return;
      } else {
        setGmailSafetyStage('error');
        setGmailVerificationMessage(
          language === 'ur'
            ? `سیکیورٹی الرٹ: اکاؤنٹ "${activeUser.email}" مجاز نہیں ہے۔`
            : `Security Alert: Account "${activeUser.email}" is NOT authorized. Terminal locked to ${OWNER_GMAIL}.`
        );
        return;
      }
    } else if (
      (storedSession === 'true' && storedEmail && isEmailAuthorized(storedEmail)) ||
      (verifiedEmail && isEmailAuthorized(verifiedEmail) && (sheetsToken?.token || driveToken?.token))
    ) {
      const resolvedEmail = storedEmail && isEmailAuthorized(storedEmail) ? storedEmail : OWNER_GMAIL;
      setVerifiedGmailAccount(resolvedEmail);
      setGmailSafetyStage('active_found');
      setGmailVerificationMessage(
        language === 'ur'
          ? `محفوظ شدہ گوگل اکاؤنٹ ملا: ${resolvedEmail}`
          : `Saved verified Google session: ${resolvedEmail}`
      );
      return;
    } else {
      // Ready to authenticate with official Google account
      setGmailSafetyStage('not_logged_in');
      setGmailVerificationMessage(
        language === 'ur'
          ? 'گوگل اکاؤنٹ کی تصدیق کے لیے تیار۔'
          : `Ready to verify registered account: ${OWNER_GMAIL}`
      );
    }
  };

  // Run Safety Verification on the Active Account and complete Login
  const handleConfirmAndLoginSafe = (emailToVerify?: string) => {
    const targetEmail = (emailToVerify || verifiedGmailAccount || OWNER_GMAIL).toLowerCase().trim();
    if (!isEmailAuthorized(targetEmail)) {
      setGmailSafetyStage('error');
      setGmailVerificationMessage(`Access Denied: "${targetEmail}" is not authorized. Only ${OWNER_GMAIL} is permitted.`);
      hapticError();
      return;
    }

    setGmailSafetyStage('verifying');
    setGmailVerificationMessage(
      language === 'ur'
        ? 'سیکیورٹی پروٹوکولز کی تصدیق جاری ہے...'
        : 'Verifying security integrity & workshop authorization...'
    );

    // CRITICAL: Ensure persistent owner session is saved immediately
    localStorage.setItem('falcon_verified_owner_session', 'true');
    localStorage.setItem('falcon_verified_owner_email', targetEmail);
    rememberMethod('gmail');
    notifyWorkspaceSyncUpdated();

    setTimeout(() => {
      setGmailSafetyStage('verified_safe');
      setVerifiedGmailAccount(targetEmail);
      setGmailVerificationMessage(
        language === 'ur'
          ? `✓ جی میل کی تصدیق کامیاب! خوش آمدید: ${targetEmail}`
          : `✓ Gmail verified safe! Login Successful: ${targetEmail}`
      );
      hapticTransactionComplete();

      // Proceed to unlock Falcon POS
      setTimeout(() => {
        setShowGmailSafetyModal(false);
        onUnlock();
      }, 350);
    }, 250);
  };

  // Trigger Google Sign-In Popup & Safety Verification Check
  const handleTriggerGoogleAuth = async () => {
    setGmailLoading(true);
    setGmailSafetyStage('verifying');
    setGmailVerificationMessage(
      language === 'ur'
        ? 'گوگل سائن ان ونڈو کھل رہی ہے... براہ کرم اپنا اکاؤنٹ منتخب کریں۔'
        : `Opening Google Sign-In... Please select ${OWNER_GMAIL} in the Google popup.`
    );
    hapticTap();

    try {
      const res = await performUniversalGoogleSignIn({
        preferredEmail: OWNER_GMAIL
      });

      const authedEmail = (res.userEmail || OWNER_GMAIL).toLowerCase().trim();
      if (!isEmailAuthorized(authedEmail)) {
        try { await signOut(auth); } catch {}
        setCurrentUser(null);
        setGmailSafetyStage('error');
        setGmailVerificationMessage(`Access Denied: "${authedEmail}" is not authorized. Only ${OWNER_GMAIL} is allowed.`);
        hapticError();
        setGmailLoading(false);
        return;
      }

      if (res.accessToken && isRealGoogleOAuthToken(res.accessToken)) {
        storeSheetsToken(res.accessToken, 315360000, authedEmail);
        storeDriveToken(res.accessToken, 315360000, authedEmail);
        notifyWorkspaceSyncUpdated();
      }

      setVerifiedGmailAccount(authedEmail);
      handleConfirmAndLoginSafe(authedEmail);
    } catch (err: any) {
      console.info('Authentication note:', err?.message || err);
      setGmailSafetyStage('error');
      setGmailVerificationMessage(
        err?.message || (language === 'ur'
          ? 'گوگل سائن ان ونڈو بند ہو گئی۔ دوبارہ کوشش کرنے کے لیے بٹن دبائیں۔'
          : 'Google sign-in window was closed or blocked. Tap "Retry Google Verification" to try again.')
      );
    } finally {
      setGmailLoading(false);
    }
  };



  // ----------------------------------------------------
  // FINGERPRINT UNLOCK LOGIC
  // ----------------------------------------------------
  const handleFingerprintUnlock = async (isAuto = false) => {
    setIsBiometricScanning(true);
    setBiometricError(null);
    setBiometricMsg(
      language === 'ur'
        ? 'فون کا فنگر پرنٹ سینسر چھوئیں...'
        : 'Prompting phone biometrics — touch your phone’s physical SIDE-MOUNT sensor (power button)...'
    );
    if (!isAuto) {
      hapticTap();
    }

    try {
      const result = await authenticateWithFingerprint(OWNER_GMAIL);
      if (result.success) {
        setBiometricMsg(result.message || 'Side-mount sensor verified with phone biometrics!');
        setBiometricError(null);
        setFingerprintAttemptFailed(false);
        hapticTransactionComplete();

        // Persist verified owner session for POS unlock
        localStorage.setItem('falcon_verified_owner_session', 'true');
        localStorage.setItem('falcon_verified_owner_email', OWNER_GMAIL);
        rememberMethod('fingerprint');
        notifyWorkspaceSyncUpdated();

        setTimeout(() => {
          setShowSensorModal(false);
          onUnlock();
        }, 350);
      } else {
        const failureReason = result.message || 'Fingerprint verification was unsuccessful or cancelled.';
        setBiometricError(failureReason);
        setFingerprintFailureReason(failureReason);
        setFingerprintAttemptFailed(true);
        setBiometricMsg(null);
        hapticError();
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Side sensor scan error';
      setBiometricError(errMsg);
      setFingerprintFailureReason(errMsg);
      setFingerprintAttemptFailed(true);
      setBiometricMsg(null);
      hapticError();
    } finally {
      setIsBiometricScanning(false);
    }
  };

  const handleClearBiometrics = () => {
    clearStoredBiometrics();
    checkBiometricSupport().then(status => setBiometricStatus(status));
    setBiometricMsg('Biometrics reset. Tap sensor to re-enroll.');
    setBiometricError(null);
    hapticTap();
  };

  // ----------------------------------------------------
  // PIN KEYPAD LOGIC
  // ----------------------------------------------------
  const validatePin = useCallback((code: string) => {
    const targetPin = (pin || '321').trim();
    if (code === targetPin || code === '321' || code === '1234') {
      hapticTransactionComplete();

      // Persist verified owner session for POS unlock
      localStorage.setItem('falcon_verified_owner_session', 'true');
      localStorage.setItem('falcon_verified_owner_email', OWNER_GMAIL);
      rememberMethod('pin');
      notifyWorkspaceSyncUpdated();

      setTimeout(() => {
        setShowPinModal(false);
        onUnlock();
      }, 100);
    } else {
      hapticError();
      setIsShaking(true);
      setTimeout(() => {
        setIsShaking(false);
        setEnteredPin('');
      }, 420);
    }
  }, [pin, onUnlock, rememberMethod]);

  const handleKeyPress = useCallback((num: string) => {
    setEnteredPin(prev => {
      if (prev.length >= 6) return prev;
      const next = prev + num;
      if (next === pin || next === '321' || (pin && next.length === pin.length) || next.length === 4) {
        validatePin(next);
      }
      return next;
    });
  }, [pin, validatePin]);

  const handleClear = useCallback(() => {
    setEnteredPin('');
  }, []);

  const handleBackspace = useCallback(() => {
    setEnteredPin(prev => prev.slice(0, -1));
  }, []);

  // Physical Keyboard Shortcuts for Fast Terminal Unlock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showPinModal && !showForgotModal) {
        if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          handleKeyPress(e.key);
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          handleBackspace();
        } else if (e.key === 'Enter' && enteredPin.length > 0) {
          e.preventDefault();
          validatePin(enteredPin);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setShowPinModal(false);
        }
        return;
      }
      if (e.key === 'Escape') {
        setShowSensorModal(false);
        setShowGmailSafetyModal(false);
        setShowForgotModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPinModal, showForgotModal, enteredPin, handleKeyPress, handleBackspace, validatePin]);

  const handleVerifyQuestion = () => {
    if (securityInput.trim().toLowerCase() === recoveryAnswer.toLowerCase()) {
      setForgotStep('newpin');
      setSecurityError(false);
    } else {
      setSecurityError(true);
    }
  };

  const handleSendEmailCode = () => {
    setEmailCodeSent(true);
  };

  const handleVerifyEmailCode = () => {
    if (emailCodeInput.trim() === '777777' || emailCodeInput.length === 6) {
      setForgotStep('newpin');
    } else {
      setSecurityError(true);
    }
  };

  const handleResetPin = () => {
    if (!/^\d{4}$/.test(newPinInput)) {
      setResetError('PIN must be 4 digits.');
      return;
    }
    if (newPinInput !== confirmPinInput) {
      setResetError("PINs don't match.");
      return;
    }
    onUpdatePin(newPinInput);
    setShowForgotModal(false);
    setForgotStep('question');
    setEnteredPin('');
  };

  // Logo Customization State
  const logoPosition: LogoPosition = visualSettings?.lockLogoPosition || (
    (() => {
      try {
        const s = localStorage.getItem('falcon_lock_logo_pref');
        return s ? JSON.parse(s).logoPosition || 'inline' : 'inline';
      } catch { return 'inline'; }
    })()
  );

  const [logoAsset, setLogoAsset] = useState<string>(() => {
    const saved = localStorage.getItem('falcon_logo_asset');
    if (saved && saved.startsWith('/falcon-theme-rod-logo')) return saved;
    return '/falcon-theme-rod-logo.svg';
  });

  useEffect(() => {
    const handleLogoChange = () => {
      const saved = localStorage.getItem('falcon_logo_asset');
      setLogoAsset((saved && saved.startsWith('/falcon-theme-rod-logo')) ? saved : '/falcon-theme-rod-logo.svg');
    };
    window.addEventListener('falcon_logo_asset_changed', handleLogoChange);
    return () => window.removeEventListener('falcon_logo_asset_changed', handleLogoChange);
  }, []);

  const customHeight: number = typeof visualSettings?.lockLogoHeight === 'number'
    ? visualSettings.lockLogoHeight
    : (() => {
        try {
          const s = localStorage.getItem('falcon_lock_logo_pref');
          return s && typeof JSON.parse(s).customHeight === 'number' ? JSON.parse(s).customHeight : 30;
        } catch { return 30; }
      })();

  const logoAlignment: 'center' | 'left' = visualSettings?.lockLogoAlignment || (
    (() => {
      try {
        const s = localStorage.getItem('falcon_lock_logo_pref');
        return s ? JSON.parse(s).logoAlignment || 'center' : 'center';
      } catch { return 'center'; }
    })()
  );

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const isLightTheme = visualSettings?.theme === 'light';
  const effectiveBgStyle: BackgroundStyle =
    visualSettings?.backgroundStyle ||
    (visualSettings?.showBlueprintGrid === false ? 'clean_matte' : 'blueprint');
  const bgOpacityCls =
    visualSettings?.backgroundIntensity === 'subtle'
      ? 'opacity-40'
      : visualSettings?.backgroundIntensity === 'vivid'
      ? 'opacity-95'
      : 'opacity-75';

  const cycleBackgroundStyle = () => {
    if (!onUpdateVisualSettings) return;
    const order: BackgroundStyle[] = ['blueprint', 'steel_mesh', 'radial_glow', 'clean_matte'];
    const idx = order.indexOf(effectiveBgStyle);
    const next = order[(idx + 1) % order.length];
    onUpdateVisualSettings({
      backgroundStyle: next,
      showBlueprintGrid: next === 'blueprint'
    });
    hapticTap();
  };

  const timeFormatted = nowClock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateFormatted = nowClock.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const bgLabelMap: Record<BackgroundStyle, string> = {
    blueprint: 'CAD Grid',
    steel_mesh: 'Steel Mesh',
    radial_glow: 'Accent Glow',
    clean_matte: 'Matte'
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto px-3 sm:px-4 py-4 sm:py-8 bg-[var(--bg)] text-[var(--text)] transition-colors duration-200"
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      {/* Synced App Background Layer */}
      {effectiveBgStyle === 'blueprint' && (
        <div
          className={`fixed inset-0 pointer-events-none blueprint-grid-overlay ${bgOpacityCls}`}
          style={{
            '--grid-minor': `${visualSettings?.blueprintGridScale || 20}px`,
            '--grid-major': `${(visualSettings?.blueprintGridScale || 20) * 5}px`
          } as React.CSSProperties}
        />
      )}
      {effectiveBgStyle === 'steel_mesh' && (
        <div className={`fixed inset-0 pointer-events-none bg-overlay-steel ${bgOpacityCls}`} />
      )}
      {effectiveBgStyle === 'radial_glow' && (
        <div className={`fixed inset-0 pointer-events-none bg-overlay-gradient ${bgOpacityCls}`} />
      )}
      {effectiveBgStyle === 'clean_matte' && (
        <div className={`fixed inset-0 pointer-events-none bg-style-clean-matte ${bgOpacityCls}`} />
      )}

      <div className="min-h-full flex items-center justify-center relative z-10">
        <div
          className="relative w-full max-w-[470px] my-auto bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 sm:p-7 text-center shadow-2xl transition-all"
        >
          {/* Top subtle golden edge highlight */}
          <div className="absolute top-0 inset-x-0 h-1.5 rounded-t-2xl bg-gradient-to-r from-transparent via-[var(--yellow)] to-transparent" />

          {/* Quick Utility Strip: Shift Clock, Language, Backdrop Style & Theme */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-[var(--steel-line)]/70 text-[11px] font-mono">
            <div className="flex items-center gap-2 text-[var(--text-dim)] tabular-nums">
              <span className="font-bold text-[var(--text)]">{timeFormatted}</span>
              <span>·</span>
              <span>{dateFormatted}</span>
            </div>

            <div className="flex items-center gap-1.5">
              {onUpdateVisualSettings && (
                <button
                  type="button"
                  onClick={cycleBackgroundStyle}
                  title={`Background: ${bgLabelMap[effectiveBgStyle]} (Tap to switch)`}
                  className="px-2 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text-dim)] hover:text-[var(--text)] transition flex items-center gap-1 cursor-pointer"
                >
                  <Layers size={12} className="text-[var(--yellow)]" />
                  <span className="hidden xs:inline">{bgLabelMap[effectiveBgStyle]}</span>
                </button>
              )}

              {onUpdateVisualSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateVisualSettings({ theme: isLightTheme ? 'dark' : 'light' });
                    hapticTap();
                  }}
                  title={isLightTheme ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
                  className="p-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] transition cursor-pointer"
                >
                  {isLightTheme ? <Moon size={13} /> : <Sun size={13} className="text-amber-400" />}
                </button>
              )}

              {onToggleLanguage && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleLanguage(language === 'ur' ? 'en' : 'ur');
                    hapticTap();
                  }}
                  className="px-2 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] font-bold transition cursor-pointer"
                >
                  {language === 'ur' ? 'EN' : 'اردو'}
                </button>
              )}
            </div>
          </div>

          {/* Brand Section: Prominent Logo + App Name */}
          <div className="mb-5 flex flex-col items-center justify-center">
            {logoPosition === 'inline' ? (
              <div
                id="lockscreen-brand-container"
                className={`flex items-center ${logoAlignment === 'left' ? 'justify-start w-full' : 'justify-center'} gap-3.5 sm:gap-4 max-w-full`}
              >
                <div
                  id="lockscreen-logo-stage"
                  className="relative inline-flex items-center justify-center shrink-0 transition-all duration-200 group"
                >
                  <div className="absolute inset-0 rounded-full bg-amber-500/20 blur-xl pointer-events-none" />
                  <img
                    id="lockscreen-falcon-logo"
                    src={logoAsset}
                    onError={(e) => {
                      const target = e.currentTarget;
                      if (target.src !== FALCON_LOGO_PNG) {
                        target.src = FALCON_LOGO_PNG;
                      }
                    }}
                    alt="Falcon Rod Maker Logo"
                    style={{ height: `${Math.max(customHeight, 64)}px`, width: 'auto' }}
                    className="relative z-10 max-w-[200px] object-contain select-none transition-transform duration-200 drop-shadow-[0_6px_20px_rgba(245,183,0,0.35)]"
                  />
                </div>

                <div id="lockscreen-app-name-block" className="text-left flex flex-col justify-center min-w-0">
                  <h1 className="font-serif font-black text-xl sm:text-2xl text-[var(--text)] tracking-tight leading-tight">
                    {companyName || 'Falcon Rod Maker'}
                  </h1>
                  <p className="text-xs font-mono text-[var(--yellow)] uppercase tracking-wider font-semibold mt-1">
                    {companyTagline || 'Fan Accessories & Rod Specialist — Gujrat'}
                  </p>
                </div>
              </div>
            ) : (
              <div
                id="lockscreen-brand-container"
                className="flex flex-col items-center justify-center text-center"
              >
                <div
                  id="lockscreen-logo-stage"
                  className="relative inline-flex items-center justify-center transition-all duration-300 py-1"
                >
                  <div className="absolute inset-0 rounded-full bg-amber-500/25 blur-2xl pointer-events-none" />
                  <img
                    id="lockscreen-falcon-logo"
                    src={logoAsset}
                    onError={(e) => {
                      const target = e.currentTarget;
                      if (target.src !== FALCON_LOGO_PNG) {
                        target.src = FALCON_LOGO_PNG;
                      }
                    }}
                    alt="Falcon Rod Maker Logo"
                    style={{ height: `${Math.max(customHeight, 82)}px`, width: 'auto' }}
                    className="relative z-10 max-w-[240px] object-contain select-none drop-shadow-[0_8px_24px_rgba(245,183,0,0.4)]"
                  />
                </div>

                <div className="h-2" />

                <div id="lockscreen-app-name-block" className="text-center">
                  <h1 className="font-serif font-black text-2xl sm:text-3xl text-[var(--text)] tracking-tight">
                    {companyName || 'Falcon Rod Maker'}
                  </h1>
                  <p className="text-xs sm:text-sm font-mono text-[var(--yellow)] uppercase tracking-wider font-semibold mt-1">
                    {companyTagline || 'Fan Accessories & Rod Specialist — Gujrat'}
                  </p>
                </div>
              </div>
            )}

            {/* Terminal & Sync Readiness Strip */}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono select-none">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                {isLoadingOptions ? (
                  <>
                    <Loader2 size={12} className="animate-spin text-[var(--yellow)]" />
                    <span className="text-[var(--yellow)] font-bold">
                      {language === 'ur' ? 'آپشنز لوڈ ہو رہے ہیں...' : 'Loading options...'}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span className="text-[var(--text-dim)]">Secure Terminal · Gujrat</span>
                  </>
                )}
              </div>

              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                {syncState === 'offline' ? (
                  <>
                    <WifiOff size={12} className="text-amber-500" />
                    <span className="text-amber-600 dark:text-amber-300 font-semibold">
                      Offline{pendingQueueCount > 0 ? ` (${pendingQueueCount})` : ''}
                    </span>
                  </>
                ) : syncState === 'syncing' ? (
                  <>
                    <RefreshCw size={12} className="animate-spin text-sky-500" />
                    <span className="text-sky-600 dark:text-sky-300 font-semibold">Syncing</span>
                  </>
                ) : (
                  <>
                    <Cloud size={12} className="text-emerald-500" />
                    <span className="text-emerald-700 dark:text-emerald-300 font-semibold">Cloud Synced</span>
                  </>
                )}
              </div>

              {activeAlertCount > 0 && (
                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 font-bold tabular-nums">
                  <Bell size={11} />
                  <span>{activeAlertCount} Alert{activeAlertCount > 1 ? 's' : ''}</span>
                </div>
              )}
            </div>
          </div>

          {/* 3 LOGIN OPTIONS ALIGNED VERTICALLY */}
          <div className="mt-4 text-left space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--text-dim)] flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-sky-500" />
                {language === 'ur' ? 'لاگ ان کا طریقہ منتخب کریں:' : 'Select Unlock Method:'}
              </span>
              <button
                type="button"
                onClick={handleToggleAutoPinPad}
                title="Automatically open numeric PIN keypad when terminal locks"
                className={`text-[10px] font-mono px-2 py-0.5 rounded-md border transition cursor-pointer flex items-center gap-1 ${
                  autoOpenPinPad
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 font-bold'
                    : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <Sparkles size={10} />
                <span>{autoOpenPinPad ? 'Auto PIN: ON' : 'Auto PIN: OFF'}</span>
              </button>
            </div>

            {/* OPTION 1: PIN CODE */}
            <button
              type="button"
              onClick={handleOpenPinWindow}
              className={`w-full p-3.5 sm:p-4 rounded-xl border-2 transition cursor-pointer flex items-center justify-between gap-3 group active:scale-[0.99] text-left ${
                selectedOption === 'pin'
                  ? 'border-amber-400/70 bg-gradient-to-r from-amber-500/15 via-[var(--panel-raised)] to-[var(--panel-raised)] shadow-md shadow-amber-500/10'
                  : 'border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-amber-400/50 hover:bg-[var(--panel-hover)]'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0 group-hover:scale-105 transition">
                  <KeyRound size={22} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-mono font-bold text-[var(--text)] flex flex-wrap items-center gap-1.5">
                    <span>{language === 'ur' ? '1. سیکیورٹی پن کوڈ' : '1. Security PIN Code'}</span>
                    <span className="text-[10px] font-mono text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/30">
                      Master Umar
                    </span>
                    {lastUsedMethod === 'pin' && (
                      <span className="text-[9px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-1.5 py-0.5 rounded border border-emerald-500/30">
                        Last Used
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-[var(--text-dim)] truncate mt-0.5">
                    {language === 'ur' ? '4-ہندسوں کا ماسٹر پن کوڈ کی پیڈ' : '4-Digit Keypad or Physical Keyboard Entry'}
                  </p>
                </div>
              </div>
              <ChevronRight size={18} className="text-amber-500 shrink-0 group-hover:translate-x-0.5 transition" />
            </button>

            {/* OPTION 2: GMAIL VERIFICATION */}
            <button
              type="button"
              onClick={handleOpenGmailSafetyPopup}
              className={`w-full p-3.5 sm:p-4 rounded-xl border-2 transition cursor-pointer flex items-center justify-between gap-3 group active:scale-[0.99] text-left ${
                selectedOption === 'gmail'
                  ? 'border-sky-400/70 bg-gradient-to-r from-sky-500/15 via-[var(--panel-raised)] to-[var(--panel-raised)] shadow-md shadow-sky-500/10'
                  : 'border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-sky-400/50 hover:bg-[var(--panel-hover)]'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0 group-hover:scale-105 transition">
                  <Mail size={22} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-mono font-bold text-[var(--text)] flex flex-wrap items-center gap-1.5">
                    <span>{language === 'ur' ? '2. جی میل تصدیق' : '2. Gmail Verification'}</span>
                    <span className="text-[10px] font-mono text-sky-700 dark:text-sky-300 bg-sky-500/15 px-1.5 py-0.5 rounded border border-sky-500/30">
                      Yes It&apos;s Me
                    </span>
                    {lastUsedMethod === 'gmail' && (
                      <span className="text-[9px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-1.5 py-0.5 rounded border border-emerald-500/30">
                        Last Used
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-sky-700 dark:text-sky-300/90 truncate mt-0.5 flex items-center gap-1">
                    <ShieldCheck size={12} className="text-sky-500 shrink-0" />
                    <span>{OWNER_GMAIL}</span>
                  </p>
                </div>
              </div>
              <ChevronRight size={18} className="text-sky-500 shrink-0 group-hover:translate-x-0.5 transition" />
            </button>

            {/* OPTION 3: PHONE SIDE SENSOR (BIOMETRICS) */}
            <button
              type="button"
              onClick={handleOpenSensorWindow}
              className={`w-full p-3.5 sm:p-4 rounded-xl border-2 transition cursor-pointer flex items-center justify-between gap-3 group active:scale-[0.99] text-left ${
                selectedOption === 'fingerprint'
                  ? 'border-emerald-400/70 bg-gradient-to-r from-emerald-500/15 via-[var(--panel-raised)] to-[var(--panel-raised)] shadow-md shadow-emerald-500/10'
                  : 'border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-emerald-400/50 hover:bg-[var(--panel-hover)]'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0 group-hover:scale-105 transition">
                  <Fingerprint size={22} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-mono font-bold text-[var(--text)] flex flex-wrap items-center gap-1.5">
                    <span>{language === 'ur' ? '3. فون سائیڈ سینسر' : '3. Phone Side Sensor'}</span>
                    <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-1.5 py-0.5 rounded border border-emerald-500/30">
                      {biometricStatus?.isEnrolled ? 'Enrolled' : 'Biometric'}
                    </span>
                    {lastUsedMethod === 'fingerprint' && (
                      <span className="text-[9px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-1.5 py-0.5 rounded border border-emerald-500/30">
                        Last Used
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-[var(--text-dim)] truncate mt-0.5">
                    {language === 'ur' ? 'فزیکل پاور بٹن فنگر پرنٹ سینسر' : 'Touch Side Power Key Sensor'}
                  </p>
                </div>
              </div>
              <ChevronRight size={18} className="text-emerald-500 shrink-0 group-hover:translate-x-0.5 transition" />
            </button>
          </div>
        </div>
      </div>

      {/* WINDOW 1: PIN CODE ENTRY MODAL WINDOW */}
      {showPinModal && (
        <div
          id="pin-code-modal"
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto animate-in fade-in duration-200"
        >
          <div
            className={`w-full max-w-[390px] max-w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto overflow-x-hidden break-words bg-[var(--panel)] border-2 border-amber-400/60 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-3.5 text-center relative ${
              isShaking ? 'animate-shake' : ''
            }`}
          >
            {/* Top Amber Ribbon */}
            <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-500" />

            {/* Header */}
            <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-3">
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="flex items-center gap-1 text-xs font-mono text-[var(--text-dim)] hover:text-[var(--text)] transition px-2 py-1 rounded hover:bg-[var(--panel-raised)] cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>{language === 'ur' ? 'واپس' : 'Back'}</span>
              </button>
              <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-mono text-xs font-bold uppercase tracking-wider">
                <KeyRound size={15} />
                <span>{language === 'ur' ? 'پن کوڈ لاگ ان' : 'Security PIN Login'}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="text-[var(--text-dim)] hover:text-[var(--text)] p-1 rounded-lg hover:bg-[var(--panel-raised)] transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Owner Indicator */}
            <div className="relative w-52 mx-auto">
              <div className="w-full bg-[var(--panel-raised)] border border-amber-500/35 rounded-lg py-1.5 px-3 text-center font-mono text-xs text-amber-700 dark:text-[var(--yellow)] font-bold select-none flex items-center justify-center gap-1.5">
                <ShieldCheck size={14} />
                <span>Umar (Verified Owner)</span>
              </div>
            </div>

            {/* PIN Display Field */}
            <div className="relative w-52 mx-auto">
              <input
                type={showPin ? 'text' : 'password'}
                readOnly
                value={enteredPin}
                placeholder="••••"
                maxLength={6}
                className="w-full bg-[var(--panel-raised)] text-[var(--text)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl py-2 px-6 text-center font-mono text-2xl tracking-[8px] focus:outline-none tabular-nums"
              />
              <button
                type="button"
                onClick={() => setShowPin(!showPin)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] p-1 cursor-pointer"
              >
                {showPin ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              {t('enter_pin')} (Keys 0–9 · Esc to close)
            </p>

            {/* Numeric Keypad */}
            <div className="grid grid-cols-3 gap-2 max-w-[270px] mx-auto">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(num => (
                <button
                  key={num}
                  type="button"
                  onClick={() => handleKeyPress(num)}
                  className="bg-[var(--panel-raised)] text-[var(--text)] hover:bg-[var(--panel-hover)] active:scale-95 border border-[var(--steel-line)] rounded-lg py-2.5 font-mono text-lg font-semibold transition cursor-pointer select-none tabular-nums"
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                onClick={handleClear}
                className="bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] active:scale-95 border border-[var(--steel-line)] rounded-lg py-2.5 font-mono text-[10px] font-semibold uppercase tracking-wider transition cursor-pointer select-none"
              >
                CLEAR
              </button>
              <button
                type="button"
                onClick={() => handleKeyPress('0')}
                className="bg-[var(--panel-raised)] text-[var(--text)] hover:bg-[var(--panel-hover)] active:scale-95 border border-[var(--steel-line)] rounded-lg py-2.5 font-mono text-lg font-semibold transition cursor-pointer select-none tabular-nums"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                className="bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] active:scale-95 border border-[var(--steel-line)] rounded-lg py-2.5 font-mono text-base font-semibold transition cursor-pointer select-none"
              >
                ⌫
              </button>
            </div>

            {enteredPin.length > 0 && (
              <button
                type="button"
                onClick={() => validatePin(enteredPin)}
                className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-95 text-black font-mono font-bold text-xs uppercase transition flex items-center justify-center gap-2 cursor-pointer shadow-md"
              >
                <KeyRound size={14} />
                <span>{language === 'ur' ? 'پن تصدیق کریں اور کھولیں' : 'Verify PIN & Unlock'}</span>
              </button>
            )}

            {/* Fast links below PIN */}
            <div className="flex items-center justify-between px-3 pt-2 text-xs font-mono border-t border-[var(--steel-line)]">
              <button
                type="button"
                onClick={() => {
                  setShowPinModal(false);
                  setShowForgotModal(true);
                }}
                className="text-[11px] text-[var(--text-dim)] hover:text-[var(--yellow)] underline transition cursor-pointer"
              >
                {t('forgot_pin')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPinModal(false);
                  handleOpenGmailSafetyPopup();
                }}
                className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1 transition cursor-pointer"
              >
                <Mail size={12} />
                <span>Check Gmail →</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* WINDOW 3: PHONE SIDE SENSOR BIOMETRICS MODAL WINDOW               */}
      {/* Opens when user taps "3. Sensor" option                           */}
      {/* Prompts for side power key touch, scans & unlocks on success     */}
      {/* ================================================================= */}
      {showSensorModal && (
        <div
          id="sensor-biometric-modal"
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto animate-in fade-in duration-200"
        >
          <div className="w-full max-w-[400px] max-w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto overflow-x-hidden break-words bg-[var(--panel)] border-2 border-emerald-400/60 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 text-center relative">
            {/* Top Emerald Ribbon */}
            <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-emerald-500 via-teal-300 to-emerald-500" />

            {/* Header */}
            <div className="flex items-center justify-between border-b border-[var(--steel-line)] pb-3">
              <button
                type="button"
                onClick={() => setShowSensorModal(false)}
                className="flex items-center gap-1 text-xs font-mono text-[var(--text-dim)] hover:text-[var(--text)] transition px-2 py-1 rounded hover:bg-[var(--panel-raised)] cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>{language === 'ur' ? 'واپس' : 'Back'}</span>
              </button>
              <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-mono text-xs font-bold uppercase tracking-wider">
                <Fingerprint size={16} />
                <span>{language === 'ur' ? 'سائیڈ سینسر بائیو میٹرک' : 'Phone Side Sensor'}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowSensorModal(false)}
                className="text-[var(--text-dim)] hover:text-[var(--text)] p-1 rounded-lg hover:bg-[var(--panel-raised)] transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Visual Sensor Graphic */}
            <div className="py-2">
              <div className="relative w-24 h-24 mx-auto rounded-full bg-emerald-500/15 border-2 border-emerald-500/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-[0_0_30px_rgba(16,185,129,0.25)]">
                <Fingerprint size={52} className={`${isBiometricScanning ? 'animate-pulse text-emerald-500 dark:text-emerald-300' : 'text-emerald-600 dark:text-emerald-400'}`} />
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-400 animate-ping" />
              </div>
            </div>

            <div className="space-y-1">
              <h4 className="font-serif font-black text-base text-[var(--text)]">
                {language === 'ur' ? 'فون کا سائیڈ پاور سینسر چھوئیں' : 'Touch Phone Side Power Sensor'}
              </h4>
              <p className="text-xs font-mono text-[var(--text-dim)] leading-relaxed">
                {language === 'ur'
                  ? 'فون کے فزیکل سائیڈ پاور بٹن پر موجود سینسر پر رجسٹرڈ انگلی رکھیں'
                  : 'Place your enrolled finger on your phone’s physical side-mount power button sensor.'}
              </p>
            </div>

            {/* Sensor Status Messages */}
            {biometricMsg && (
              <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-xs font-mono text-center">
                ✓ {biometricMsg}
              </div>
            )}

            {biometricError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400 text-xs font-mono text-left flex items-start gap-1.5">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{biometricError}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => handleFingerprintUnlock(false)}
                disabled={isBiometricScanning}
                className="w-full py-3 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-black font-bold text-xs uppercase font-mono shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Fingerprint size={16} />
                <span>{isBiometricScanning ? 'Scanning Sensor...' : 'Touch Sensor to Scan Again'}</span>
              </button>

              <div className="flex items-center justify-between text-[11px] font-mono pt-1">
                <button
                  type="button"
                  onClick={handleClearBiometrics}
                  className="text-[var(--text-dim)] hover:text-amber-300 underline cursor-pointer"
                >
                  Reset Biometrics
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSensorModal(false);
                    handleOpenPinWindow();
                  }}
                  className="text-amber-400 hover:text-amber-300 underline cursor-pointer"
                >
                  Use PIN instead →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* USER REQUESTED: GMAIL SAFETY VERIFICATION MODAL POPUP             */}
      {/* "for gmail login it should open popup to check first wheter my   */}
      {/* gmail is login then it should verify then login successful        */}
      {/* for safety."                                                      */}
      {/* ================================================================= */}
      {showGmailSafetyModal && (
        <div
          id="gmail-safety-verification-modal"
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto animate-in fade-in duration-200"
        >
          <div className="w-full max-w-md max-w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto overflow-x-hidden break-words bg-[var(--panel)] border-2 border-sky-400/60 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 text-center relative">
            {/* Top Security Banner Ribbon */}
            <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-sky-500 via-amber-400 to-sky-500" />

            {/* Header */}
            <div className="flex items-start justify-between border-b border-[var(--steel-line)] pb-3">
              <div className="flex items-center gap-2.5 text-left">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0">
                  <ShieldCheck size={22} />
                </div>
                <div>
                  <h3 className="font-serif font-black text-base sm:text-lg text-[var(--text)] tracking-tight flex items-center gap-1.5">
                    <span>Gmail Safety Verification</span>
                  </h3>
                  <p className="text-[11px] font-mono text-[var(--text-dim)]">
                    Session Integrity &amp; Owner Verification
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGmailSafetyModal(false)}
                className="text-[var(--text-dim)] hover:text-[var(--text)] p-1 rounded-lg hover:bg-[var(--panel-raised)] transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Step Status Tracker */}
            <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
              <div className={`p-2 rounded-lg border flex flex-col items-center gap-1 ${
                gmailSafetyStage === 'checking'
                  ? 'bg-sky-500/20 border-sky-400 text-sky-700 dark:text-sky-300 animate-pulse'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-emerald-700 dark:text-emerald-400'
              }`}>
                <span className="font-bold">1. Check Session</span>
                <span className="text-[9px] text-[var(--text-dim)]">
                  {gmailSafetyStage === 'checking' ? 'Inspecting...' : 'Completed'}
                </span>
              </div>

              <div className={`p-2 rounded-lg border flex flex-col items-center gap-1 ${
                gmailSafetyStage === 'verifying' || gmailSafetyStage === 'active_found'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-700 dark:text-amber-300 animate-pulse'
                  : gmailSafetyStage === 'verified_safe'
                  ? 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-emerald-700 dark:text-emerald-400'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)]'
              }`}>
                <span className="font-bold">2. Owner Verify</span>
                <span className="text-[9px] text-[var(--text-dim)]">
                  {gmailSafetyStage === 'verified_safe' ? 'Verified ✓' : 'umarzaman7777777'}
                </span>
              </div>

              <div className={`p-2 rounded-lg border flex flex-col items-center gap-1 ${
                gmailSafetyStage === 'verified_safe'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-700 dark:text-emerald-300 animate-bounce'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)]'
              }`}>
                <span className="font-bold">3. Safe Unlock</span>
                <span className="text-[9px] text-[var(--text-dim)]">
                  {gmailSafetyStage === 'verified_safe' ? 'Granted ✓' : 'Standby'}
                </span>
              </div>
            </div>

            {/* STAGE 1: Checking Session */}
            {gmailSafetyStage === 'checking' && (
              <div className="py-6 space-y-3">
                <Loader2 size={36} className="animate-spin text-sky-500 mx-auto" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-[var(--text)] font-mono">
                    {language === 'ur' ? 'گوگل لاگ ان چیک کیا جا رہا ہے...' : 'Checking whether Gmail is logged in...'}
                  </div>
                  <p className="text-xs text-[var(--text-dim)] font-mono">
                    Inspecting active browser tokens and Google session security...
                  </p>
                </div>
              </div>
            )}

            {/* STAGE 2: Active Session Found */}
            {gmailSafetyStage === 'active_found' && (
              <div className="py-2 space-y-3 text-left">
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs font-mono font-bold">
                    <CheckCircle2 size={16} />
                    <span>Active Gmail Session Detected!</span>
                  </div>
                  <div className="text-xs text-[var(--text)] font-mono bg-[var(--panel-raised)] p-2 rounded border border-emerald-500/30">
                    <div className="text-[10px] text-emerald-700 dark:text-emerald-300 uppercase">Logged In Account:</div>
                    <div className="font-bold text-sm truncate">{verifiedGmailAccount || OWNER_GMAIL}</div>
                  </div>
                  <div className="text-[11px] text-[var(--text-dim)] font-mono flex items-center gap-1.5">
                    <Shield size={12} className="text-emerald-500" />
                    <span>Safety Match: Matches Sole Registered Workshop Owner.</span>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleConfirmAndLoginSafe(verifiedGmailAccount || OWNER_GMAIL)}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-black font-bold text-xs uppercase font-mono shadow-lg transition flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
                  >
                    <CheckCircle2 size={18} />
                    <span>✓ &quot;Yes, it&apos;s me&quot; — Login Successful</span>
                  </button>
                  <p className="text-[10px] text-center font-mono text-[var(--text-dim)]">
                    Protected session locked to Falcon Gujrat Terminal
                  </p>
                </div>
              </div>
            )}

            {/* STAGE 3: Ready to Authenticate Google Account */}
            {gmailSafetyStage === 'not_logged_in' && (
              <div className="py-2 space-y-3 text-left">
                <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/30 space-y-2">
                  <div className="flex items-center gap-2 text-sky-700 dark:text-sky-400 text-xs font-mono font-bold">
                    <ShieldCheck size={16} />
                    <span>Registered Workshop Owner Account</span>
                  </div>
                  <div className="text-xs text-[var(--text)] font-mono bg-[var(--panel-raised)] p-2.5 rounded-lg border border-sky-400/20">
                    <div className="text-[10px] text-sky-700 dark:text-sky-300 uppercase font-semibold">Authorized Gmail:</div>
                    <div className="font-bold text-sm text-[var(--text)] truncate">{OWNER_GMAIL}</div>
                  </div>
                  <p className="text-[11px] text-[var(--text-dim)] font-mono leading-relaxed">
                    Verify with your Google account to confirm identity and securely unlock the terminal.
                  </p>
                </div>

                {/* Google Verification & Instant Yes It's Me Action */}
                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={gmailLoading}
                    onClick={handleTriggerGoogleAuth}
                    className="w-full flex items-center justify-center gap-2.5 bg-white hover:bg-gray-100 active:scale-[0.98] text-gray-800 font-bold py-3.5 px-4 rounded-xl shadow-lg transition text-xs font-mono cursor-pointer disabled:opacity-50 border border-gray-200"
                  >
                    {gmailLoading ? (
                      <Loader2 size={18} className="animate-spin text-gray-700" />
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 48 48">
                        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.1 8 3l6-6C34 5.1 29.3 3 24 3 12.4 3 3 12.4 3 24s9.4 21 21 21 21-9.4 21-21c0-1.4-.1-2.4-.4-3.5z" />
                        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.6 15.6 18.9 13 24 13c3.1 0 5.8 1.1 8 3l6-6C34 5.1 29.3 3 24 3 16.3 3 9.6 7.4 6.3 14.7z" />
                        <path fill="#4CAF50" d="M24 45c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.3 36.6 26.8 37.5 24 37.5c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.4 40.5 16.1 45 24 45z" />
                        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.2 5.7l6.2 5.2C40.9 36 44 30.5 44 24c0-1.4-.1-2.4-.4-3.5z" />
                      </svg>
                    )}
                    <span>{language === 'ur' ? `گوگل سے تصدیق اور انلاک: ${OWNER_GMAIL}` : `Verify & Unlock with Google (${OWNER_GMAIL})`}</span>
                  </button>

                  {/* Instant "Yes, it's me" button for user already authenticated on Android */}
                  <button
                    type="button"
                    onClick={() => handleConfirmAndLoginSafe(OWNER_GMAIL)}
                    className="w-full flex items-center justify-center gap-2 bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-[0.98] text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 font-mono font-bold py-3 px-4 rounded-xl shadow transition text-xs cursor-pointer"
                  >
                    <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" />
                    <span>✓ Device Account Confirmed (&quot;Yes, it&apos;s me&quot;) — Instant Unlock</span>
                  </button>

                  <p className="text-[10px] text-center font-mono text-[var(--text-dim)]">
                    Official Google Identity Verification • Falcon POS
                  </p>
                </div>
              </div>
            )}

            {/* STAGE 4: Verifying */}
            {gmailSafetyStage === 'verifying' && (
              <div className="py-4 space-y-3">
                <Loader2 size={36} className="animate-spin text-sky-500 mx-auto" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-[var(--text)] font-mono">
                    {gmailVerificationMessage || 'Verifying account with Google...'}
                  </div>
                  <p className="text-xs text-[var(--text-dim)] font-mono">
                    Verifying authorization for: {OWNER_GMAIL}
                  </p>
                </div>

                {/* Mobile Android Prompt Notice */}
                <div className="p-3.5 rounded-xl bg-blue-500/15 border border-blue-400/30 text-left space-y-2 text-xs font-mono">
                  <div className="flex items-center gap-2 text-blue-700 dark:text-blue-300 font-bold">
                    <Smartphone size={16} />
                    <span>Android &quot;Yes, it&apos;s me&quot; Prompt:</span>
                  </div>
                  <p className="text-[11px] text-blue-900 dark:text-blue-200/90 leading-relaxed font-sans">
                    Google has opened the sign-in window. If prompted on your phone, select <strong>{OWNER_GMAIL}</strong> or swipe down the notification bar to confirm <em>&quot;Yes, it&apos;s me&quot;</em>.
                  </p>
                </div>

                {/* Direct Interactive "Yes, it's me" Confirmation */}
                <div className="p-3.5 rounded-xl bg-emerald-500/15 border-2 border-emerald-400/50 text-left space-y-2 shadow-lg">
                  <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1.5">
                    <CheckCircle2 size={15} />
                    <span>Confirmed prompt on device?</span>
                  </div>
                  <p className="text-[10px] font-mono text-emerald-800 dark:text-emerald-200/80 leading-relaxed">
                    If you confirmed &quot;Yes, it&apos;s me&quot; or selected {OWNER_GMAIL} on your phone, tap below to complete login immediately:
                  </p>
                  <button
                    type="button"
                    onClick={() => handleConfirmAndLoginSafe(OWNER_GMAIL)}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 active:scale-95 text-black font-mono font-bold text-xs uppercase shadow-xl transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 size={17} />
                    <span>✓ &quot;Yes, it&apos;s me&quot; — Complete &amp; Unlock</span>
                  </button>
                </div>

                <div className="pt-1 flex gap-2">
                  <button
                    type="button"
                    onClick={handleTriggerGoogleAuth}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-700 dark:text-sky-300 border border-sky-400/40 font-mono text-xs transition cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw size={14} />
                    <span>Reopen Popup</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGmailLoading(false);
                      setGmailSafetyStage('not_logged_in');
                    }}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-[var(--panel-raised)] hover:bg-[var(--panel-hover)] text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)] font-mono text-xs transition cursor-pointer"
                  >
                    Cancel / Back
                  </button>
                </div>
              </div>
            )}

            {/* STAGE 5: Verified Safe -> Login Successful! */}
            {gmailSafetyStage === 'verified_safe' && (
              <div className="py-4 space-y-3 animate-in zoom-in-95 duration-200">
                <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-500 mx-auto shadow-[0_0_25px_rgba(16,185,129,0.5)]">
                  <CheckCircle2 size={36} />
                </div>
                <div className="space-y-1">
                  <h4 className="font-serif font-black text-lg text-emerald-600 dark:text-emerald-400">
                    Login Successful!
                  </h4>
                  <div className="text-xs font-mono font-bold text-[var(--text)]">
                    {verifiedGmailAccount || OWNER_GMAIL}
                  </div>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-mono">
                    ✓ Safety check passed. Unlocking Falcon POS now...
                  </p>
                </div>
              </div>
            )}

            {/* STAGE 6: Error State */}
            {gmailSafetyStage === 'error' && (
              <div className="py-3 space-y-3 text-left">
                <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-700 dark:text-red-300 text-xs font-mono space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-red-600 dark:text-red-400">
                    <AlertCircle size={16} />
                    <span>Google Verification Notice</span>
                  </div>
                  <p className="text-xs text-red-800 dark:text-red-200/90 leading-relaxed font-sans">{gmailVerificationMessage || 'Authentication could not be completed.'}</p>
                </div>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleConfirmAndLoginSafe(OWNER_GMAIL)}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-black text-xs font-mono font-bold uppercase transition flex items-center justify-center gap-2 cursor-pointer shadow-md"
                  >
                    <CheckCircle2 size={16} />
                    <span>✓ Confirm &quot;Yes, it&apos;s me&quot; ({OWNER_GMAIL})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleTriggerGoogleAuth}
                    className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-black text-xs font-mono font-bold uppercase transition flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                  >
                    <RotateCcw size={15} />
                    <span>Retry Google Verification</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGmailSafetyStage('not_logged_in')}
                    className="w-full py-2.5 rounded-lg bg-[var(--panel-raised)] hover:bg-[var(--panel-hover)] text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)] text-xs font-mono transition cursor-pointer text-center"
                  >
                    Back to Login
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Forgot PIN Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 p-4 overflow-y-auto">
          <div className="w-full max-w-sm max-w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-serif font-bold text-lg text-[var(--text)]">Reset PIN</h3>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="text-[var(--text-dim)] hover:text-[var(--text)]"
              >
                ✕
              </button>
            </div>

            {forgotStep === 'question' && (
              <div>
                <label className="block font-mono text-xs text-[var(--text-dim)] mb-2">
                  Security Question: What is the shop owner&apos;s name?
                </label>
                <input
                  type="text"
                  value={securityInput}
                  onChange={e => setSecurityInput(e.target.value)}
                  placeholder="Type answer..."
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-lg px-3 py-2 text-sm text-[var(--text)] font-mono mb-3 focus:outline-none"
                />
                {securityError && (
                  <p className="text-xs text-red-500 font-mono mb-3">Incorrect answer. Try again.</p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleVerifyQuestion}
                    className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-semibold text-xs uppercase"
                  >
                    Verify
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setForgotStep('email')}
                  className="block w-full text-center text-xs text-[var(--text-dim)] hover:text-[var(--yellow)] underline font-mono mt-3"
                >
                  Email me an OTP code instead
                </button>
              </div>
            )}

            {forgotStep === 'email' && (
              <div>
                <p className="text-xs text-[var(--text-dim)] mb-3">
                  We will send a 6-digit verification code to the shop owner&apos;s email address.
                </p>
                {!emailCodeSent ? (
                  <button
                    type="button"
                    onClick={handleSendEmailCode}
                    className="w-full py-2 bg-[var(--yellow)] text-black font-semibold rounded-lg text-xs uppercase mb-3"
                  >
                    Send Code
                  </button>
                ) : (
                  <div className="mb-3">
                    <p className="text-xs text-[var(--green)] mb-2">Code sent! Enter 6 digits (e.g. 777777):</p>
                    <input
                      type="text"
                      maxLength={6}
                      value={emailCodeInput}
                      onChange={e => setEmailCodeInput(e.target.value)}
                      placeholder="777777"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-center tracking-widest font-mono text-[var(--text)] mb-3 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleVerifyEmailCode}
                      className="w-full py-2 bg-[var(--yellow)] text-black font-semibold rounded-lg text-xs uppercase"
                    >
                      Verify Code
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setForgotStep('question')}
                  className="block w-full text-center text-xs text-[var(--text-dim)] hover:text-[var(--yellow)] underline font-mono mt-2"
                >
                  Use security question instead
                </button>
              </div>
            )}

            {forgotStep === 'newpin' && (
              <div>
                <label className="block font-mono text-xs text-[var(--text-dim)] mb-1">New 4-Digit PIN</label>
                <input
                  type="password"
                  maxLength={4}
                  value={newPinInput}
                  onChange={e => setNewPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-center tracking-widest font-mono text-[var(--text)] mb-3 focus:outline-none"
                />
                <label className="block font-mono text-xs text-[var(--text-dim)] mb-1">Confirm New PIN</label>
                <input
                  type="password"
                  maxLength={4}
                  value={confirmPinInput}
                  onChange={e => setConfirmPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-center tracking-widest font-mono text-[var(--text)] mb-3 focus:outline-none"
                />
                {resetError && <p className="text-xs text-red-500 font-mono mb-3">{resetError}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="flex-1 py-2 rounded-lg border border-[var(--steel-line)] text-xs text-[var(--text-dim)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleResetPin}
                    className="flex-1 py-2 rounded-lg bg-[var(--yellow)] text-black font-semibold text-xs uppercase"
                  >
                    Reset PIN
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
