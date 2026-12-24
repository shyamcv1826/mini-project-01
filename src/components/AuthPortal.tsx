import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Mail,
  Lock,
  AlertCircle,
  Eye,
  EyeOff,
  CheckCircle2,
  X,
  User,
  RefreshCw,
  ShieldCheck,
  Shield,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import type { AppUser } from '../types.ts';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import { logOutFirebase, sendFirebaseAdminPasswordReset, signInWithGoogle } from '../lib/firebase.ts';
import { detectDefaultCountryCode } from '../lib/phone.ts';
import {
  EMAIL_UPPERCASE_ERROR,
  MAX_USER_AGE,
  formatPasswordViolationsError,
  validateAge,
  validateEmail,
  validateEmailStartsWithLetter,
  validateLoginIdentifier,
  validatePasswordPolicy,
  validatePhone,
  validateUsername,
} from '../lib/validation.ts';
import { useLanguage } from '../lib/i18n.ts';
import { PhoneInput } from './PhoneInput.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { BrandLogo } from './BrandLogo.tsx';

interface AuthPortalProps {
  portalMode?: 'patient' | 'admin';
  onAuthenticated: (user: AppUser) => void;
  onNeedsOnboarding: (firebaseInfo: { uid: string; email: string; name: string }) => void;
  initialResetToken?: string | null;
  onResetTokenConsumed?: () => void;
  verificationNotice?: { ok: boolean; message: string } | null;
  onDismissVerificationNotice?: () => void;
}

interface HealthQuote {
  text: string;
  author?: string;
}

interface AdminStatusResponse {
  envConfigured: boolean;
  hasAdminAccount: boolean;
  needsSetup: boolean;
  canInviteSetup?: boolean;
  setupTokenRequired?: boolean;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const LOGIN_HERO_IMAGE = '/images/login-hero.jpg';

const DAILY_HEALTH_QUOTES: HealthQuote[] = [
  {
    text: 'Wherever the art of medicine is loved, there is also a love of humanity.',
    author: 'Hippocrates',
  },
  {
    text: "Take care of your body. It's the only place you have to live.",
  },
  {
    text: 'Consistency in small habits builds lasting health.',
  },
  {
    text: 'The greatest wealth is health.',
    author: 'Virgil',
  },
  {
    text: 'Every dose taken on time is a quiet promise kept to yourself.',
  },
  {
    text: 'Good health is daily balance, steady care, and informed choices.',
  },
];

function getInitialDailyQuoteIndex(): number {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return Math.abs(dayOfYear) % DAILY_HEALTH_QUOTES.length;
}

export function AuthPortal({
  portalMode = 'patient',
  onAuthenticated,
  onNeedsOnboarding,
  initialResetToken,
  onResetTokenConsumed,
  verificationNotice,
  onDismissVerificationNotice,
}: AuthPortalProps) {
  const { language, t, setLanguage } = useLanguage();
  const [portal, setPortal] = useState<'patient' | 'admin'>(portalMode);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [heroImgError, setHeroImgError] = useState(false);

  useEffect(() => {
    setPortal(portalMode);
  }, [portalMode]);

  const initialQuoteIdx = useMemo(() => getInitialDailyQuoteIndex(), []);
  const [quoteIdx, setQuoteIdx] = useState<number>(initialQuoteIdx);
  const currentQuote = DAILY_HEALTH_QUOTES[quoteIdx];

  // Patient fields
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [emailInlineError, setEmailInlineError] = useState<string | null>(null);
  const [countryCode, setCountryCode] = useState<string>(() => detectDefaultCountryCode());
  const [phoneDigits, setPhoneDigits] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Optional patient signup fields
  const [age, setAge] = useState('');
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [emergencyCode, setEmergencyCode] = useState<string>(() => detectDefaultCountryCode());
  const [emergencyDigits, setEmergencyDigits] = useState('');

  // Admin portal fields
  const [adminStatus, setAdminStatus] = useState<AdminStatusResponse | null>(null);
  const [adminRegisterMode, setAdminRegisterMode] = useState(false);
  const [adminSetupToken, setAdminSetupToken] = useState('');
  const [adminName, setAdminName] = useState('MediBridge Administrator');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);

  // Forgot password modal
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotPortal, setForgotPortal] = useState<'patient' | 'admin'>('patient');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotResult, setForgotResult] = useState<{ message: string; resetPreviewUrl?: string; resetTokenPreview?: string } | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [adminResetBanner, setAdminResetBanner] = useState(false);

  // Reset password modal (via ?resetToken=... or preview link)
  const [resetToken, setResetToken] = useState<string | null>(initialResetToken ?? null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetNewPassword, setShowResetNewPassword] = useState(false);
  const [showResetConfirmPassword, setShowResetConfirmPassword] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setResetError(null);
      setResetSuccess(null);
    }
  }, [initialResetToken]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('adminReset') === '1') {
      if (portal === 'admin') {
        setAdminResetBanner(true);
      }
      params.delete('adminReset');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, [portal]);

  useEffect(() => {
    if (portal === 'admin' && !adminStatus) {
      apiFetch<AdminStatusResponse>('/api/admin/status', {}, { requireAuth: false })
        .then(setAdminStatus)
        .catch(() => setAdminStatus({ envConfigured: false, hasAdminAccount: true, needsSetup: false }));
    }
  }, [portal, adminStatus]);

  // Live username availability check during signup
  useEffect(() => {
    if (portal !== 'patient' || mode !== 'signup') return;
    const trimmed = username.trim();
    if (!trimmed) {
      setUsernameStatus('idle');
      setUsernameError(null);
      return;
    }
    const localCheck = validateUsername(trimmed);
    if (!localCheck.valid) {
      setUsernameStatus('invalid');
      setUsernameError(localCheck.error || 'Invalid username.');
      return;
    }
    let cancelled = false;
    setUsernameStatus('checking');
    setUsernameError(null);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ available: boolean; valid: boolean; error: string | null }>(
          `/api/auth/check-username?username=${encodeURIComponent(trimmed)}`,
          {},
          { requireAuth: false },
        );
        if (cancelled) return;
        if (!res.valid) {
          setUsernameStatus('invalid');
          setUsernameError(res.error || 'Invalid username.');
        } else if (!res.available) {
          setUsernameStatus('taken');
          setUsernameError(res.error || 'Username already taken');
        } else {
          setUsernameStatus('available');
          setUsernameError(null);
        }
      } catch {
        if (!cancelled) setUsernameStatus('idle');
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, mode, portal]);

  const phoneValidation = validatePhone(phoneDigits, countryCode);
  const emergencyValidation = emergencyDigits ? validatePhone(emergencyDigits, emergencyCode) : { valid: true };
  const passwordPolicy = validatePasswordPolicy(password);
  const passwordsMismatch = mode === 'signup' && confirmPassword.length > 0 && password !== confirmPassword;
  const ageCheck = validateAge(age);

  const handlePatientSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'signup') {
      const uCheck = validateUsername(username);
      if (!uCheck.valid) {
        setError(uCheck.error || 'Invalid username.');
        return;
      }
      if (usernameStatus === 'taken') {
        setError('Username already taken');
        return;
      }
      const eCheck = validateEmail(email);
      if (!eCheck.valid) {
        const msg =
          eCheck.code === 'INVALID_EMAIL_START'
            ? t.emailMustStartWithLetter
            : eCheck.error || 'Please enter a valid email address.';
        setEmailInlineError(msg);
        setError(msg);
        return;
      }
      setEmailInlineError(null);
      if (!phoneValidation.valid) {
        setError(phoneValidation.error || 'Please enter a valid 10-digit mobile number.');
        return;
      }
      if (!passwordPolicy.valid) {
        setError(passwordPolicy.error || 'Password does not meet security requirements.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (!ageCheck.valid) {
        setError(ageCheck.error || `Age must be between 0 and ${MAX_USER_AGE}.`);
        return;
      }
      if (!emergencyValidation.valid) {
        const emMsg = 'error' in emergencyValidation ? emergencyValidation.error : undefined;
        setError(`Emergency contact: ${emMsg || 'Please enter a valid mobile number.'}`);
        return;
      }
    }

    if (mode === 'login') {
      const idCheck = validateLoginIdentifier(email);
      if (!idCheck.valid) {
        const msg =
          idCheck.code === 'INVALID_EMAIL_START'
            ? t.emailMustStartWithLetter
            : idCheck.error || 'Please enter a valid email address, 10-digit mobile number, or username.';
        setEmailInlineError(msg);
        setError(msg);
        return;
      }
      setEmailInlineError(null);
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const rawIdentifier = email.trim();
        const res = await apiFetch<{ token: string; refreshToken?: string; user: AppUser }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({
              email: rawIdentifier,
              identifier: rawIdentifier,
              password,
              rememberMe,
            }),
          },
          { requireAuth: false },
        );
        setSessionToken(res.token, res.refreshToken ?? null);
        onAuthenticated(res.user);
      } else {
        const res = await apiFetch<{
          token: string;
          refreshToken?: string;
          user: AppUser;
          verificationPreviewUrl?: string;
        }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({
              name: name.trim(),
              username: username.trim(),
              email: email.trim(),
              countryCode,
              phone: phoneDigits ? `${countryCode}${phoneDigits}` : '',
              password,
              age: age.trim() === '' ? '' : Number(age),
              bloodGroup,
              emergencyCountryCode: emergencyCode,
              emergencyContact: emergencyDigits ? `${emergencyCode}${emergencyDigits}` : '',
              preferredLanguage: language,
            }),
          },
          { requireAuth: false },
        );
        if (res.user.role === 'ADMIN') {
          setSessionToken(null);
          setError('Invalid email or password.');
          return;
        }
        setSessionToken(res.token, res.refreshToken ?? null);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const isRegisteringAdmin = Boolean(adminStatus?.needsSetup || adminRegisterMode);
      if (isRegisteringAdmin) {
        const violationErr = formatPasswordViolationsError(adminPassword);
        if (violationErr) {
          setError(violationErr);
          setLoading(false);
          return;
        }
        const res = await apiFetch<{ token: string; refreshToken?: string; user: AppUser }>(
          '/api/admin/setup',
          {
            method: 'POST',
            body: JSON.stringify({
              name: adminName.trim(),
              username: adminUsername.trim(),
              email: adminEmail.trim().toLowerCase(),
              password: adminPassword,
              setupToken: adminSetupToken.trim() || undefined,
            }),
          },
          { requireAuth: false },
        );
        setSessionToken(res.token, res.refreshToken ?? null);
        onAuthenticated(res.user);
      } else {
        const res = await apiFetch<{ token: string; refreshToken?: string; user: AppUser }>(
          '/api/admin/login',
          {
            method: 'POST',
            body: JSON.stringify({
              email: adminEmail.trim().toLowerCase(),
              password: adminPassword,
            }),
          },
          { requireAuth: false },
        );
        setSessionToken(res.token, res.refreshToken ?? null);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Administrator sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    setForgotResult(null);
    const eCheck = validateEmailStartsWithLetter(forgotEmail);
    if (!eCheck.valid) {
      setForgotError(
        eCheck.code === 'INVALID_EMAIL_START'
          ? t.emailMustStartWithLetter
          : eCheck.error || 'Please enter a valid email address.',
      );
      return;
    }
    const normalizedEmail = eCheck.normalized;
    setForgotLoading(true);
    try {
      if (forgotPortal === 'admin') {
        const [, res] = await Promise.all([
          sendFirebaseAdminPasswordReset(normalizedEmail),
          apiFetch<{ sent: boolean; message: string }>(
            '/api/admin/forgot-password',
            {
              method: 'POST',
              body: JSON.stringify({ email: normalizedEmail }),
            },
            { requireAuth: false },
          ),
        ]);
        setForgotResult({
          message: res.message || t.adminForgotPasswordNeutral,
        });
      } else {
        const res = await apiFetch<{
          sent: boolean;
          message: string;
          resetPreviewUrl?: string;
          resetTokenPreview?: string;
        }>(
          '/api/auth/forgot-password',
          {
            method: 'POST',
            body: JSON.stringify({ email: normalizedEmail }),
          },
          { requireAuth: false },
        );
        setForgotResult({
          message: res.message,
          resetPreviewUrl: res.resetPreviewUrl,
          resetTokenPreview: res.resetTokenPreview,
        });
      }
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Could not process reset request.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetToken) return;
    setResetError(null);
    const pwCheck = validatePasswordPolicy(resetNewPassword);
    if (!pwCheck.valid) {
      setResetError(pwCheck.error || 'New password does not meet policy requirements.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }
    setResetLoading(true);
    try {
      const res = await apiFetch<{ reset: boolean; message: string }>(
        '/api/auth/reset-password',
        {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword: resetNewPassword }),
        },
        { requireAuth: false },
      );
      setResetSuccess(res.message);
      setResetNewPassword('');
      setResetConfirmPassword('');
      onResetTokenConsumed?.();
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      // Clear any stale in-memory app session synchronously before opening the Google account picker
      setSessionToken(null);
      const outcome = await signInWithGoogle();
      if (outcome.status === 'cancelled' || outcome.status === 'redirecting') {
        return;
      }
      const idToken = await outcome.user.getIdToken(true);
      const me = await apiFetch<{
        needsOnboarding: boolean;
        user: AppUser | null;
        firebaseUser?: { uid: string; email: string; name: string };
      }>(
        '/api/auth/me',
        {
          headers: {
            Authorization: `Bearer ${idToken}`,
            'X-Auth-Portal': portal,
          },
        },
        { requireAuth: false },
      );
      if (me.needsOnboarding && me.firebaseUser) {
        if (portal === 'admin') {
          await logOutFirebase().catch(() => {});
          setError('Please use the correct portal for this account.');
          return;
        }
        onNeedsOnboarding(me.firebaseUser);
      } else if (me.user) {
        if ((portal === 'patient' && me.user.role === 'ADMIN') || (portal === 'admin' && me.user.role !== 'ADMIN')) {
          await logOutFirebase().catch(() => {});
          setSessionToken(null);
          setError('Please use the correct portal for this account.');
          return;
        }
        onAuthenticated(me.user);
      }
    } catch (err) {
      await logOutFirebase().catch(() => {});
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      setError(msg.replace('Firebase: ', ''));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden flex flex-col justify-between bg-[#07262A]">
      {!heroImgError ? (
        <img
          src={LOGIN_HERO_IMAGE}
          alt="Clinician with stethoscope using secure MediBridge login portal"
          onError={() => setHeroImgError(true)}
          className="fixed inset-0 h-full w-full object-cover object-center select-none pointer-events-none"
        />
      ) : (
        <div
          className="fixed inset-0 bg-gradient-to-br from-[#062226] via-[#0B3D40] to-[#0D9488] pointer-events-none"
          aria-hidden="true"
        />
      )}

      <div
        className="fixed inset-0 bg-gradient-to-br from-[#041C20]/72 via-[#083036]/45 to-[#0A5A60]/48 pointer-events-none"
        aria-hidden="true"
      />
      <div
        className="fixed inset-0 bg-gradient-to-t from-[#031618]/82 via-transparent to-[#041B1E]/55 pointer-events-none"
        aria-hidden="true"
      />

      <header className="relative z-20 flex items-center justify-between gap-4 px-5 py-4 sm:px-10 sm:py-5">
        <BrandLogo
          sizeClass="h-10 w-10 sm:h-11 sm:w-11"
          showWordmark
          onDark
          wordmarkClassName="text-lg sm:text-xl drop-shadow-sm"
        />
        <LanguageSwitcher value={language} onChange={setLanguage} compact />
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6 sm:px-8 lg:px-12">
        <div className="w-full max-w-[1220px] grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="order-2 lg:order-1 lg:col-span-5 flex flex-col justify-end space-y-5 max-w-lg mx-auto lg:mx-0">
            <div className="hidden lg:block space-y-2.5">
              <p className="text-xs font-semibold tracking-wider text-teal-200 drop-shadow">
                Patient Medication Care &amp; Safety
              </p>
              <h1 className="font-display text-3xl xl:text-[38px] font-bold tracking-tight leading-[1.12] text-white text-balance drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]">
                Your Health, Connected Safely.
              </h1>
            </div>

            <figure className="rounded-2xl bg-[#041E22]/60 backdrop-blur-md px-5 py-4 ring-1 ring-white/20 shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
              <div className="flex items-stretch gap-3.5">
                <span
                  className="w-[3px] shrink-0 rounded-full bg-gradient-to-b from-teal-300 via-[#2DD4BF] to-emerald-400"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold tracking-wide text-teal-200">
                      Thought for Today
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuoteIdx((prev) => (prev + 1) % DAILY_HEALTH_QUOTES.length)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-teal-100/85 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                      aria-label="Show next health quote"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Next</span>
                    </button>
                  </div>
                  <blockquote className="font-serif italic text-[15px] sm:text-base leading-relaxed text-white">
                    &ldquo;{currentQuote.text}&rdquo;
                  </blockquote>
                  {currentQuote.author && (
                    <figcaption className="text-xs font-medium text-teal-200/90">
                      &mdash; {currentQuote.author}
                    </figcaption>
                  )}
                </div>
              </div>
            </figure>

            <div className="flex flex-wrap items-center gap-3 text-xs text-teal-100/90">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-300 shrink-0" />
                <span>Private patient records</span>
              </span>
              <span aria-hidden="true" className="text-white/35">·</span>
              <span>English, हिन्दी &amp; ಕನ್ನಡ</span>
            </div>
          </div>

          <div className="order-1 lg:order-2 lg:col-span-7 flex justify-center lg:justify-start lg:pl-4 xl:pl-8">
            <div className="w-full max-w-[460px] rounded-2xl border border-white/45 bg-[#0A343D]/72 backdrop-blur-xl px-6 py-6 sm:px-8 sm:py-7 shadow-[0_24px_70px_rgba(2,18,22,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]">
              {/* Segmented Portal Toggle: Patient Portal vs Admin Login */}
              <div
                className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-black/25 p-1 border border-white/20"
                role="tablist"
                aria-label="Portal selection"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={portal === 'patient'}
                  onClick={() => {
                    setPortal('patient');
                    setError(null);
                    setAdminRegisterMode(false);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-semibold transition-all cursor-pointer ${
                    portal === 'patient'
                      ? 'bg-[#0D9488] text-white shadow-sm'
                      : 'text-teal-100/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <User className="h-3.5 w-3.5" />
                  <span>Patient Portal</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={portal === 'admin'}
                  onClick={() => {
                    setPortal('admin');
                    setError(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-semibold transition-all cursor-pointer ${
                    portal === 'admin'
                      ? 'bg-[#0D9488] text-white shadow-sm'
                      : 'text-teal-100/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>Admin Login</span>
                </button>
              </div>

              {portal === 'admin' && (
                <div className="mb-4 flex items-center justify-between gap-2 rounded-xl bg-black/25 px-3 py-2 border border-white/20 text-xs text-teal-100">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <ShieldCheck className="h-3.5 w-3.5 text-teal-300" />
                    <span>Server-Verified Admin Gate</span>
                  </span>
                  {adminStatus?.canInviteSetup && !adminStatus.needsSetup && (
                    <button
                      type="button"
                      onClick={() => {
                        setAdminRegisterMode((prev) => !prev);
                        setError(null);
                      }}
                      className="text-[11px] font-semibold text-teal-200 underline underline-offset-2 hover:text-white cursor-pointer"
                    >
                      {adminRegisterMode ? 'Back to Sign In' : 'Register Admin'}
                    </button>
                  )}
                </div>
              )}

              {verificationNotice && (
                <div
                  className={`mb-4 flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                    verificationNotice.ok
                      ? 'border-emerald-300/60 bg-emerald-950/75 text-emerald-100'
                      : 'border-amber-300/60 bg-amber-950/75 text-amber-100'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{verificationNotice.message}</span>
                  </div>
                  {onDismissVerificationNotice && (
                    <button
                      type="button"
                      onClick={onDismissVerificationNotice}
                      className="text-white/70 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              {error && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-300/60 bg-red-950/75 px-3.5 py-2.5 text-xs text-red-100 backdrop-blur-sm">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-300" />
                  <span>{error}</span>
                </div>
              )}

              {/* ========== ADMIN LOGIN / FIRST-RUN SETUP ========== */}
              {portal === 'admin' ? (
                <div className="space-y-4">
                  <div className="text-center mb-3">
                    <h2 className="font-display text-2xl font-bold tracking-tight text-white">
                      {adminStatus?.needsSetup || adminRegisterMode ? 'Register Admin Account' : 'Administrator Access'}
                    </h2>
                    <p className="mt-1 text-xs text-teal-100/85">
                      {adminStatus?.needsSetup || adminRegisterMode
                        ? 'Create a password-protected administrator account using your onboarding access.'
                        : 'Restricted to authorized MediBridge pharmacy administrators.'}
                    </p>
                  </div>

                  {!adminStatus ? (
                    <div className="flex items-center justify-center py-6 text-teal-100 text-xs gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Checking admin security status…</span>
                    </div>
                  ) : (
                    <form onSubmit={handleAdminSubmit} noValidate className="space-y-3.5" autoComplete="on">
                      {(adminStatus.needsSetup || adminRegisterMode) && (
                        <>
                          {(adminStatus.needsSetup || adminStatus.setupTokenRequired) && (
                            <div className="relative">
                              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/80" />
                              <input
                                id="admin-setup-token"
                                name="setupToken"
                                type="password"
                                autoComplete="off"
                                value={adminSetupToken}
                                onChange={(e) => setAdminSetupToken(e.target.value)}
                                placeholder={
                                  adminStatus.needsSetup
                                    ? 'Create Admin Setup Token (optional, min 6 chars)'
                                    : 'Admin Invite / Setup Token'
                                }
                                className="w-full rounded-lg bg-white/18 pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-white/75 border border-white/40 focus:border-teal-200 focus:bg-white/25 focus:outline-none"
                              />
                            </div>
                          )}
                          <div className="relative">
                            <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/80" />
                            <input
                              id="admin-setup-name"
                              name="name"
                              type="text"
                              required
                              autoComplete="name"
                              value={adminName}
                              onChange={(e) => setAdminName(e.target.value)}
                              placeholder="Administrator Full Name"
                              className="w-full rounded-lg bg-white/18 pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-white/75 border border-white/40 focus:border-teal-200 focus:bg-white/25 focus:outline-none"
                            />
                          </div>
                          <div className="relative">
                            <Shield className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/80" />
                            <input
                              id="admin-setup-username"
                              name="username"
                              type="text"
                              required
                              autoComplete="username"
                              value={adminUsername}
                              onChange={(e) => setAdminUsername(e.target.value)}
                              placeholder="Admin Username (e.g. admin)"
                              className="w-full rounded-lg bg-white/18 pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-white/75 border border-white/40 focus:border-teal-200 focus:bg-white/25 focus:outline-none"
                            />
                          </div>
                        </>
                      )}

                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/90" />
                        <input
                          id="admin-email"
                          name="email"
                          type="email"
                          required={Boolean(adminStatus.needsSetup)}
                          autoComplete="email"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          placeholder={adminStatus.needsSetup ? 'Admin Email (e.g. admin@medibridge.org)' : 'Admin Email or Username'}
                          className="w-full rounded-lg bg-white/20 pl-11 pr-4 py-3 text-sm font-medium text-white placeholder:text-white/75 border border-white/45 focus:border-teal-200 focus:bg-white/28 focus:outline-none"
                        />
                      </div>

                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/90" />
                        <input
                          id="admin-password"
                          name="password"
                          type={showAdminPassword ? 'text' : 'password'}
                          required
                          autoComplete={adminStatus.needsSetup ? 'new-password' : 'current-password'}
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          placeholder={adminStatus.needsSetup ? 'Create Strong Admin Password' : 'Administrator Password'}
                          className="w-full rounded-lg bg-white/20 pl-11 pr-11 py-3 text-sm font-medium text-white placeholder:text-white/75 border border-white/45 focus:border-teal-200 focus:bg-white/28 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPassword((p) => !p)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-white/80 hover:text-white cursor-pointer"
                          aria-label={showAdminPassword ? 'Hide admin password' : 'Show admin password'}
                        >
                          {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>

                      {adminResetBanner && (
                        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-300/60 bg-emerald-950/75 px-3.5 py-2.5 text-xs text-emerald-100">
                          <div className="flex items-start gap-2">
                            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                            <span>{t.adminResetReturnedNotice}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setAdminResetBanner(false)}
                            className="text-white/70 hover:text-white cursor-pointer"
                            aria-label="Dismiss notice"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      {!adminStatus.needsSetup && !adminRegisterMode && (
                        <div className="flex items-center justify-end -mt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setForgotPortal('admin');
                              setForgotEmail(adminEmail.includes('@') ? adminEmail.trim().toLowerCase() : '');
                              setForgotError(null);
                              setForgotResult(null);
                              setForgotOpen(true);
                            }}
                            className="text-xs font-medium text-teal-100 hover:text-white underline underline-offset-2 cursor-pointer"
                          >
                            {t.adminForgotPasswordLink}
                          </button>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full rounded-lg bg-[#0D9488] hover:bg-teal-600 py-3 px-6 text-sm font-bold text-white shadow-lg shadow-black/25 disabled:opacity-55 transition-all cursor-pointer"
                      >
                        {loading
                          ? 'Verifying…'
                          : adminStatus.needsSetup || adminRegisterMode
                            ? 'Create Admin & Open Dashboard'
                            : 'Unlock Admin Dashboard'}
                      </button>
                    </form>
                  )}

                  <p className="text-center text-[11px] text-teal-100/80 pt-1">
                    Verified server-side with role-based access control. Non-admin accounts receive HTTP 403.
                  </p>
                </div>
              ) : (
                /* ========== PATIENT LOGIN / SIGN UP ========== */
                <>
                  <div className="text-center mb-5">
                    <h2 className="font-display text-2xl font-bold tracking-tight text-white">
                      {mode === 'login' ? 'Sign In' : 'Create Account'}
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-teal-100/85">
                      {mode === 'login'
                        ? 'Enter your email, mobile number, or username'
                        : 'Set up your secure MediBridge patient account'}
                    </p>
                  </div>

                  <form onSubmit={handlePatientSubmit} className="space-y-3.5" autoComplete="on">
                    {mode === 'signup' && (
                      <>
                        <div className="relative">
                          <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/80" />
                          <input
                            id="signup-name"
                            name="name"
                            type="text"
                            required
                            autoComplete="name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder={t.fullName}
                            className="w-full rounded-lg bg-white/18 pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-white/75 border border-white/40 focus:border-teal-200 focus:bg-white/25 focus:outline-none"
                          />
                        </div>

                        <div>
                          <div className="relative">
                            <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/80" />
                            <input
                              id="signup-username"
                              name="username"
                              type="text"
                              required
                              autoComplete="username"
                              value={username}
                              onChange={(e) => setUsername(e.target.value)}
                              placeholder="Username (starts with letter, e.g. aarav_01)"
                              className={`w-full rounded-lg bg-white/18 pl-10 pr-9 py-2.5 text-sm text-white placeholder:text-white/75 border focus:bg-white/25 focus:outline-none ${
                                usernameStatus === 'taken' || usernameStatus === 'invalid'
                                  ? 'border-red-300'
                                  : usernameStatus === 'available'
                                    ? 'border-emerald-300'
                                    : 'border-white/40 focus:border-teal-200'
                              }`}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2">
                              {usernameStatus === 'checking' && <Loader2 className="h-3.5 w-3.5 animate-spin text-white/80" />}
                              {usernameStatus === 'available' && <CheckCircle2 className="h-4 w-4 text-emerald-300" />}
                              {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                                <AlertCircle className="h-4 w-4 text-red-300" />
                              )}
                            </span>
                          </div>
                          {usernameError && (
                            <p className="mt-1 text-[11px] font-medium text-red-200">{usernameError}</p>
                          )}
                          {usernameStatus === 'available' && (
                            <p className="mt-1 text-[11px] font-medium text-emerald-200">Username is available</p>
                          )}
                        </div>
                      </>
                    )}

                    {/* Email, 10-digit Indian mobile, or Username */}
                    <div>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/90" />
                        <input
                          id="auth-email"
                          name="email"
                          type={mode === 'signup' ? 'email' : 'text'}
                          required
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          autoComplete={mode === 'login' ? 'username' : 'email'}
                          value={email}
                          onBeforeInput={(e) => {
                            if (mode !== 'signup') return;
                            const inputData = (e as unknown as { data?: string | null }).data;
                            if (inputData && /[A-Z]/.test(inputData)) {
                              e.preventDefault();
                              setEmailInlineError(EMAIL_UPPERCASE_ERROR);
                            }
                          }}
                          onPaste={(e) => {
                            if (mode !== 'signup') return;
                            const pasted = e.clipboardData.getData('text');
                            if (/[A-Z]/.test(pasted)) {
                              e.preventDefault();
                              setEmailInlineError(EMAIL_UPPERCASE_ERROR);
                            }
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEmail(val);
                            const trimmed = val.trim();
                            if (mode === 'signup') {
                              if (/[A-Z]/.test(val)) {
                                setEmailInlineError(EMAIL_UPPERCASE_ERROR);
                              } else if (trimmed && !/^[a-zA-Z]/.test(trimmed)) {
                                setEmailInlineError(t.emailMustStartWithLetter);
                              } else {
                                setEmailInlineError(null);
                              }
                            } else if (trimmed.includes('@') && !/^[a-zA-Z]/.test(trimmed)) {
                              setEmailInlineError(t.emailMustStartWithLetter);
                            } else {
                              setEmailInlineError(null);
                            }
                          }}
                          placeholder={
                            mode === 'login'
                              ? 'Email, mobile number, or username'
                              : 'Email address'
                          }
                          aria-label={mode === 'login' ? 'Email, mobile number, or username' : 'Email Address'}
                          className={`w-full rounded-lg bg-white/20 pl-11 pr-4 py-3 text-sm font-medium text-white placeholder:text-white/80 border focus:bg-white/28 focus:outline-none focus:ring-2 transition-all ${
                            emailInlineError
                              ? 'border-red-300 focus:border-red-300 focus:ring-red-300/40'
                              : 'border-white/45 focus:border-teal-200 focus:ring-teal-300/45'
                          }`}
                        />
                      </div>
                      {emailInlineError && (
                        <p className="mt-1 text-[11px] font-medium text-red-200" role="alert">
                          {emailInlineError}
                        </p>
                      )}
                    </div>

                    {mode === 'signup' && (
                      <div className="rounded-lg bg-white/95 p-2.5 text-slate-900">
                        <PhoneInput
                          id="signup-phone"
                          name="phone"
                          label={t.mobileNumber}
                          countryCode={countryCode}
                          onCountryCodeChange={(code) => {
                            setCountryCode(code);
                            setError(null);
                          }}
                          digits={phoneDigits}
                          onDigitsChange={(val) => {
                            setPhoneDigits(val);
                            setError(null);
                          }}
                          required={true}
                        />
                      </div>
                    )}

                    <div>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/90" />
                        <input
                          id="auth-password"
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={mode === 'signup' ? 8 : 1}
                          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            setError(null);
                          }}
                          onBlur={() => {
                            if (mode === 'signup' && password) setPasswordTouched(true);
                          }}
                          placeholder="Password"
                          aria-label="Password"
                          className="w-full rounded-lg bg-white/20 pl-11 pr-11 py-3 text-sm font-medium text-white placeholder:text-white/80 border border-white/45 focus:border-teal-200 focus:bg-white/28 focus:outline-none focus:ring-2 focus:ring-teal-300/45 transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-white/80 hover:text-white cursor-pointer"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {mode === 'signup' && passwordTouched && password && !validatePasswordPolicy(password).valid && (
                        <p className="mt-1 text-[11px] font-medium text-red-200" role="alert">
                          {formatPasswordViolationsError(password)}
                        </p>
                      )}
                    </div>

                    {mode === 'login' && (
                      <div className="flex items-center justify-between gap-2 text-xs text-white/90 px-0.5">
                        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-white/60 bg-white/20 text-[#0D9488] focus:ring-teal-300"
                          />
                          <span>Remember Me</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotEmail(email.includes('@') ? email : '');
                            setForgotError(null);
                            setForgotResult(null);
                            setForgotOpen(true);
                          }}
                          className="font-medium text-teal-100 hover:text-white hover:underline transition-colors cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      </div>
                    )}

                    {mode === 'signup' && (
                      <div className="space-y-3">
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/85" />
                          <input
                            id="signup-confirm-password"
                            name="confirmPassword"
                            type={showConfirmPassword ? 'text' : 'password'}
                            required
                            minLength={8}
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Confirm Password"
                            className={`w-full rounded-lg bg-white/20 pl-11 pr-11 py-2.5 text-sm text-white placeholder:text-white/75 border focus:bg-white/28 focus:outline-none focus:ring-2 transition-all ${
                              passwordsMismatch
                                ? 'border-red-300 focus:ring-red-300/40'
                                : 'border-white/45 focus:border-teal-200 focus:ring-teal-300/40'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((prev) => !prev)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-white/80 hover:text-white cursor-pointer"
                            aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                          >
                            {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        {passwordsMismatch && (
                          <p className="text-[11px] font-medium text-red-200">Passwords do not match.</p>
                        )}

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <input
                              type="number"
                              min={0}
                              max={MAX_USER_AGE}
                              value={age}
                              onChange={(e) => setAge(e.target.value)}
                              placeholder={`${t.age} (max ${MAX_USER_AGE})`}
                              className="w-full rounded-lg bg-white/20 px-3 py-2 text-xs text-white placeholder:text-white/75 border border-white/40 focus:border-teal-200 focus:outline-none"
                            />
                            {!ageCheck.valid && (
                              <p className="mt-1 text-[10px] text-red-200">{ageCheck.error}</p>
                            )}
                          </div>
                          <select
                            value={bloodGroup}
                            onChange={(e) => setBloodGroup(e.target.value)}
                            aria-label={t.bloodGroup}
                            className="w-full rounded-lg bg-white/95 px-3 py-2 text-xs font-medium text-slate-900 border border-white/40 focus:border-teal-300 focus:outline-none"
                          >
                            {BLOOD_GROUPS.map((bg) => (
                              <option key={bg} value={bg}>
                                Blood: {bg}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="rounded-lg bg-white/95 p-2.5 text-slate-900">
                          <PhoneInput
                            id="signup-emergency"
                            name="emergencyContact"
                            label={t.emergencyContact}
                            countryCode={emergencyCode}
                            onCountryCodeChange={(code) => {
                              setEmergencyCode(code);
                              setError(null);
                            }}
                            digits={emergencyDigits}
                            onDigitsChange={(val) => {
                              setEmergencyDigits(val);
                              setError(null);
                            }}
                          />
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={
                        loading ||
                        (mode === 'signup' &&
                          (usernameStatus === 'taken' ||
                            usernameStatus === 'invalid' ||
                            !phoneValidation.valid ||
                            !emergencyValidation.valid ||
                            !passwordPolicy.valid ||
                            !ageCheck.valid ||
                            password !== confirmPassword))
                      }
                      className="w-full rounded-lg bg-white hover:bg-teal-50 active:bg-teal-100 py-3 px-6 text-sm font-bold text-[#0B3940] shadow-lg shadow-black/25 disabled:opacity-55 disabled:cursor-not-allowed transition-all cursor-pointer"
                    >
                      {loading ? 'Please wait…' : mode === 'login' ? 'Login' : 'Create Account'}
                    </button>
                  </form>

                  <div className="my-4 flex items-center gap-3">
                    <span className="h-px flex-1 bg-white/25" />
                    <span className="text-[11px] font-medium text-white/80">or</span>
                    <span className="h-px flex-1 bg-white/25" />
                  </div>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleGoogleSignIn}
                    className="w-full flex items-center justify-center gap-2.5 rounded-lg bg-white/16 hover:bg-white/25 border border-white/40 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <svg className="h-4 w-4 shrink-0 bg-white rounded-full p-[1px]" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                    <span>{t.continueWithGoogle}</span>
                  </button>

                  <p className="mt-4 text-center text-xs text-teal-100/90">
                    {mode === 'login' ? (
                      <>
                        New to MediBridge?{' '}
                        <button
                          type="button"
                          onClick={() => {
                            setMode('signup');
                            setError(null);
                            setEmailInlineError(null);
                          }}
                          className="font-bold text-white underline underline-offset-2 hover:text-teal-200 cursor-pointer"
                        >
                          Create an account
                        </button>
                      </>
                    ) : (
                      <>
                        Already have an account?{' '}
                        <button
                          type="button"
                          onClick={() => {
                            setMode('login');
                            setError(null);
                            setEmailInlineError(null);
                          }}
                          className="font-bold text-white underline underline-offset-2 hover:text-teal-200 cursor-pointer"
                        >
                          Login
                        </button>
                      </>
                    )}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 px-6 pb-4 text-center text-[11px] text-white/65">
        &copy; {new Date().getFullYear()} MediBridge Patient &amp; Pharmacy Platform
      </footer>

      {/* Forgot Password Modal */}
      {forgotOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04191B]/70 backdrop-blur-sm p-4"
          onClick={() => setForgotOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <BrandLogo sizeClass="h-9 w-9" />
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F172A]">
                    {forgotPortal === 'admin' ? t.adminForgotPasswordTitle : 'Forgot Password'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {forgotPortal === 'admin'
                      ? t.adminForgotPasswordSubtitle
                      : 'Request a single-use expiring reset link (30 min)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="Close password reset modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {forgotError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {forgotError}
              </div>
            )}

            {forgotResult ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  <span>{forgotResult.message}</span>
                </div>
                {forgotResult.resetTokenPreview && (
                  <button
                    type="button"
                    onClick={() => {
                      setForgotOpen(false);
                      setResetToken(forgotResult.resetTokenPreview ?? null);
                      setResetError(null);
                      setResetSuccess(null);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0D9488] px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open Single-Use Reset Form</span>
                  </button>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(false)}
                    className="rounded-xl border border-slate-300 bg-white px-5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {t.emailAddress}
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="email"
                      value={forgotEmail}
                      onChange={(e) => {
                        const val = e.target.value;
                        setForgotEmail(val);
                        const trimmed = val.trim();
                        if (trimmed && !/^[a-zA-Z]/.test(trimmed)) {
                          setForgotError(t.emailMustStartWithLetter);
                        } else {
                          setForgotError(null);
                        }
                      }}
                      placeholder="user123@gmail.com"
                      className={`w-full rounded-xl bg-slate-50 pl-10 pr-4 py-2.5 text-sm text-slate-900 border focus:bg-white focus:outline-none ${
                        forgotError
                          ? 'border-red-400 focus:border-red-500'
                          : 'border-slate-200 focus:border-[#0D9488]'
                      }`}
                    />
                  </div>
                  {forgotError && (
                    <p className="mt-1.5 text-[11px] font-medium text-red-600" role="alert">
                      {forgotError}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(false)}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className="rounded-xl bg-[#0D9488] px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                  >
                    {forgotLoading
                      ? 'Sending…'
                      : forgotPortal === 'admin'
                        ? t.adminSendResetLinkBtn
                        : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Reset Password Modal (single-use token) */}
      {resetToken && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04191B]/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <BrandLogo sizeClass="h-9 w-9" />
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F172A]">Set New Password</h3>
                  <p className="text-xs text-slate-500">Single-use expiring link verified</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setResetToken(null);
                  onResetTokenConsumed?.();
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {resetError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {resetError}
              </div>
            )}

            {resetSuccess ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  <span>{resetSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResetToken(null);
                    setResetSuccess(null);
                    setMode('login');
                  }}
                  className="w-full rounded-xl bg-[#0D9488] px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={handleResetPasswordSubmit} className="space-y-3.5">
                <div>
                  <label htmlFor="reset-new-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      id="reset-new-pw"
                      type={showResetNewPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="Enter strong new password"
                      className="w-full rounded-xl border border-slate-300 pl-3.5 pr-10 py-2.5 text-sm focus:border-[#0D9488] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetNewPassword((p) => !p)}
                      aria-label={showResetNewPassword ? 'Hide new password' : 'Show new password'}
                      aria-pressed={showResetNewPassword}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-500 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/40 cursor-pointer"
                    >
                      {showResetNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {resetNewPassword && !validatePasswordPolicy(resetNewPassword).valid && (
                    <p className="mt-1 text-[11px] font-medium text-red-600" role="alert">
                      {formatPasswordViolationsError(resetNewPassword)}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="reset-confirm-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <input
                      id="reset-confirm-pw"
                      type={showResetConfirmPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      placeholder="Repeat new password"
                      className="w-full rounded-xl border border-slate-300 pl-3.5 pr-10 py-2.5 text-sm focus:border-[#0D9488] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetConfirmPassword((p) => !p)}
                      aria-label={showResetConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      aria-pressed={showResetConfirmPassword}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-500 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/40 cursor-pointer"
                    >
                      {showResetConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setResetToken(null);
                      onResetTokenConsumed?.();
                    }}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resetLoading || !validatePasswordPolicy(resetNewPassword).valid}
                    className="rounded-xl bg-[#0D9488] px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                  >
                    {resetLoading ? 'Updating…' : 'Update Password'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
