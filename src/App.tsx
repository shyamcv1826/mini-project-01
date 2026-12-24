import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { AppLanguage, AppUser } from './types.ts';
import { auth, consumeGoogleRedirectResult, logOutFirebase } from './lib/firebase.ts';
import { apiFetch, getRefreshToken, getSessionToken, setSessionToken } from './lib/api.ts';
import {
  clearActiveClientUserMarker,
  clearClientAuthState,
  hasActiveClientUserMarker,
  markActiveClientUser,
} from './lib/clientReset.ts';
import {
  getTranslations,
  LanguageContext,
  loadSavedLanguage,
  saveLanguageLocal,
} from './lib/i18n.ts';
import { AuthPortal } from './components/AuthPortal.tsx';
import { BrandLogo } from './components/BrandLogo.tsx';
import { OnboardingModal } from './components/OnboardingModal.tsx';
import { PatientDashboard } from './components/PatientDashboard.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { NotFoundPage } from './components/NotFoundPage.tsx';
import { isAdminPortalPath, isBlockedLegacyAdminPath } from './lib/adminRoute.ts';
import { Shield, ArrowLeft } from 'lucide-react';

function useRobotsMeta(noindex: boolean) {
  useEffect(() => {
    let meta = document.querySelector('meta[name="robots"]');
    if (noindex) {
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'robots');
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', 'noindex, nofollow');
    } else if (meta) {
      meta.remove();
    }
  }, [noindex]);
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/',
  );
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AppUser | null>(null);
  const [language, setLanguageState] = useState<AppLanguage>(() => loadSavedLanguage());
  const [onboarding, setOnboarding] = useState<{
    firebaseUser: { uid: string; email: string; name: string };
  } | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [verificationNotice, setVerificationNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const processedVerifyTokensRef = useRef<Set<string>>(new Set());
  const suppressAutoRestoreRef = useRef(false);

  const onAdminRoute = isAdminPortalPath(pathname);
  const onBlockedAdminRoute = isBlockedLegacyAdminPath(pathname);
  useRobotsMeta(onAdminRoute || onBlockedAdminRoute);

  useEffect(() => {
    const syncPath = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', syncPath);
    return () => window.removeEventListener('popstate', syncPath);
  }, []);

  // Handle single-use ?resetToken=..., /reset-password?token=..., ?verifyEmailToken=..., and /verify-email?token=... URL links
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const isResetPath = window.location.pathname === '/reset-password';
    const isVerifyPath = window.location.pathname === '/verify-email';
    const rt = params.get('resetToken') || (isResetPath ? params.get('token') : null);
    const vt = params.get('verifyEmailToken') || (isVerifyPath ? params.get('token') : null);
    if (rt) {
      setResetToken(rt);
      params.delete('resetToken');
      if (isResetPath) params.delete('token');
      const basePath = isResetPath ? '/' : window.location.pathname;
      const nextUrl = `${basePath}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
      setPathname(basePath);
    }
    if (vt && !processedVerifyTokensRef.current.has(vt)) {
      processedVerifyTokensRef.current.add(vt);
      params.delete('verifyEmailToken');
      if (isVerifyPath) params.delete('token');
      const basePath = isVerifyPath ? '/' : window.location.pathname;
      const nextUrl = `${basePath}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
      setPathname(basePath);
      apiFetch<{ verified: boolean; message: string }>(
        '/api/auth/verify-email',
        { method: 'POST', body: JSON.stringify({ token: vt }) },
        { requireAuth: false },
      )
        .then((res) => {
          setVerificationNotice({ ok: true, message: res.message });
          setUser((prev) => (prev ? { ...prev, emailVerified: true } : prev));
        })
        .catch((err) => {
          setVerificationNotice({
            ok: false,
            message: err instanceof Error ? err.message : 'Email verification link is invalid or expired.',
          });
        });
    }
  }, []);

  const setLanguage = useCallback(
    (next: AppLanguage) => {
      setLanguageState(next);
      saveLanguageLocal(next);
      if (user && user.role !== 'ADMIN') {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                patientProfile: prev.patientProfile
                  ? { ...prev.patientProfile, preferredLanguage: next }
                  : {
                      age: null,
                      bloodGroup: null,
                      emergencyContact: null,
                      allergies: null,
                      preferredLanguage: next,
                      dashboardTemplate: 'clinical',
                    },
              }
            : prev,
        );
        void apiFetch('/api/patient/profile', {
          method: 'PATCH',
          body: JSON.stringify({ preferredLanguage: next }),
        }).catch(() => {
          // Local storage remains up to date if offline
        });
      }
    },
    [user],
  );

  const applyUser = useCallback((nextUser: AppUser) => {
    setUser(nextUser);
    markActiveClientUser(nextUser.id);
    const profLang = nextUser.patientProfile?.preferredLanguage;
    if (profLang === 'en' || profLang === 'hi' || profLang === 'kn') {
      setLanguageState(profLang);
      saveLanguageLocal(profLang);
    }
  }, []);

  useEffect(() => {
    if (suppressAutoRestoreRef.current) {
      setBooting(false);
      return;
    }
    const portalHeader = { 'X-Auth-Portal': onAdminRoute ? 'admin' : 'patient' };
    const token = getSessionToken();
    const isTransientStatus = (err: unknown): boolean => {
      const status = err && typeof err === 'object' && 'status' in err ? Number((err as { status?: number }).status) : 0;
      return status === 503 || status === 502 || status === 504;
    };

    if (token) {
      apiFetch<{ needsOnboarding: boolean; user: AppUser | null }>('/api/auth/me', {
        headers: portalHeader,
      })
        .then(async (res) => {
          if (suppressAutoRestoreRef.current) return;
          if (res.user) {
            if (!onAdminRoute && res.user.role === 'ADMIN') {
              setUser(res.user);
            } else if (onAdminRoute && res.user.role !== 'ADMIN') {
              setUser(res.user);
            } else {
              applyUser(res.user);
            }
          } else {
            setSessionToken(null);
            await clearClientAuthState();
            setUser(null);
            setOnboarding(null);
          }
        })
        .catch(async (err) => {
          if (isTransientStatus(err)) {
            setVerificationNotice({ ok: false, message: 'Connection interrupted. Retrying shortly…' });
            return;
          }
          const code = err && typeof err === 'object' && 'code' in err ? (err as { code?: string }).code : undefined;
          if (code === 'PORTAL_MISMATCH') {
            setVerificationNotice({ ok: false, message: 'Please sign in with an authorized account for this portal.' });
            return;
          }
          setSessionToken(null);
          await clearClientAuthState();
          setUser(null);
          setOnboarding(null);
        })
        .finally(() => setBooting(false));
      return;
    }

    // Attempt safe HttpOnly cookie session restoration first before falling back to Firebase Auth
    let cancelled = false;
    let cookieRestoreDone = false;
    apiFetch<{ needsOnboarding: boolean; user: AppUser | null }>('/api/auth/me', {
      headers: portalHeader,
    }, { requireAuth: false })
      .then((res) => {
        if (cancelled || suppressAutoRestoreRef.current) return;
        if (res?.user) {
          cookieRestoreDone = true;
          applyUser(res.user);
          setOnboarding(null);
          setBooting(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (isTransientStatus(err)) {
          cookieRestoreDone = true;
          setVerificationNotice({ ok: false, message: 'Database connection temporarily unavailable. Please retry in a moment.' });
          setBooting(false);
        }
      });

    void consumeGoogleRedirectResult()
      .then(async (redirectUser) => {
        if (!redirectUser || cancelled) return;
        setSessionToken(null);
        const idToken = await redirectUser.getIdToken(true);
        const res = await apiFetch<{
          needsOnboarding: boolean;
          user: AppUser | null;
          firebaseUser?: { uid: string; email: string; name: string };
        }>(
          '/api/auth/me',
          {
            headers: {
              Authorization: `Bearer ${idToken}`,
              'X-Auth-Portal': onAdminRoute ? 'admin' : 'patient',
            },
          },
          { requireAuth: false },
        );
        if (cancelled || suppressAutoRestoreRef.current) return;
        if (res.needsOnboarding && res.firebaseUser) {
          setOnboarding({ firebaseUser: res.firebaseUser });
          setUser(null);
        } else if (res.user) {
          if (!onAdminRoute && res.user.role === 'ADMIN') {
            await logOutFirebase().catch(() => {});
            await clearClientAuthState();
            setUser(null);
            setVerificationNotice({ ok: false, message: 'Please use the correct portal for this account.' });
          } else {
            applyUser(res.user);
          }
          setOnboarding(null);
        }
        setBooting(false);
      })
      .catch(() => {
        // Ignore cancelled or unavailable redirect state
      });

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (suppressAutoRestoreRef.current || getSessionToken() || cookieRestoreDone) {
        setBooting(false);
        return;
      }
      if (!fbUser) {
        if (hasActiveClientUserMarker()) {
          clearActiveClientUserMarker();
        }
        setBooting(false);
        return;
      }
      try {
        const res = await apiFetch<{
          needsOnboarding: boolean;
          user: AppUser | null;
          firebaseUser?: { uid: string; email: string; name: string };
        }>('/api/auth/me', {
          headers: { 'X-Auth-Portal': onAdminRoute ? 'admin' : 'patient' },
        });
        if (res.needsOnboarding && res.firebaseUser) {
          if (hasActiveClientUserMarker()) {
            setSessionToken(null);
            try {
              await logOutFirebase();
            } catch {
              // Ignore
            }
            await clearClientAuthState();
            setOnboarding(null);
            setUser(null);
            if (window.location.pathname !== '/') {
              window.history.replaceState({}, '', '/');
              setPathname('/');
            }
          } else {
            setOnboarding({ firebaseUser: res.firebaseUser });
            setUser(null);
          }
        } else if (res.user) {
          if (!onAdminRoute && res.user.role === 'ADMIN') {
            setSessionToken(null);
            try {
              await logOutFirebase();
            } catch {
              // Ignore
            }
            await clearClientAuthState();
            setOnboarding(null);
            setUser(null);
            setVerificationNotice({ ok: false, message: 'Please use the correct portal for this account.' });
          } else {
            applyUser(res.user);
            setOnboarding(null);
          }
        }
      } catch (err) {
        setSessionToken(null);
        try {
          await logOutFirebase();
        } catch {
          // Ignore
        }
        await clearClientAuthState();
        setOnboarding(null);
        setUser(null);
        if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'PORTAL_MISMATCH') {
          setVerificationNotice({ ok: false, message: 'Please use the correct portal for this account.' });
        }
      } finally {
        setBooting(false);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [applyUser, onAdminRoute]);

  const handleSignOut = useCallback(async () => {
    suppressAutoRestoreRef.current = true;
    const sessionToken = getSessionToken();
    const refreshToken = getRefreshToken();

    // Update UI immediately so sign-out never feels stuck
    setSessionToken(null);
    clearActiveClientUserMarker();
    setUser(null);
    setOnboarding(null);
    setVerificationNotice(null);
    setBooting(false);
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
      setPathname('/');
    }

    // Revoke server session & clear HttpOnly cookies (always send bearer/refresh token if available)
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ refreshToken: refreshToken || undefined }),
        signal: controller.signal,
      }).finally(() => window.clearTimeout(timeout));
    } catch {
      // Proceed with local sign-out even if offline or timed out
    }

    // Sign out Firebase Auth BEFORE deleting IndexedDB so auth state releases cleanly
    try {
      await logOutFirebase();
    } catch {
      // Ignore if not signed in via Firebase
    }

    await clearClientAuthState();
  }, []);

  const navigateTo = useCallback((nextPath: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
    }
  }, []);

  const langValue = useMemo(
    () => ({
      language,
      t: getTranslations(language),
      setLanguage,
    }),
    [language, setLanguage],
  );

  // Legacy /admin path always shows 404 Not Found
  if (onBlockedAdminRoute) {
    return (
      <LanguageContext.Provider value={langValue}>
        <NotFoundPage />
      </LanguageContext.Provider>
    );
  }

  return (
    <LanguageContext.Provider value={langValue}>
      {booting ? (
        <div className="min-h-screen w-full bg-[#F8FAFC] flex items-center justify-center">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <BrandLogo sizeClass="h-12 w-12" showWordmark wordmarkClassName="text-lg" />
            <p className="text-xs text-slate-500">Loading your care workspace…</p>
          </div>
        </div>
      ) : onAdminRoute ? (
        user?.role === 'ADMIN' ? (
          <AdminDashboard user={user} onUserUpdated={applyUser} onSignOut={handleSignOut} />
        ) : user ? (
          <div className="min-h-screen w-full bg-[#F8FAFC] flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-xl space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 ring-1 ring-amber-200">
                <Shield className="h-6 w-6" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-[#0F172A]">Administrator Access Required (403)</h1>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  You are currently signed in as <strong>{user.email}</strong> ({user.role}). Sign in with a verified administrator account to open the Admin Portal.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => navigateTo('/')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Return to Patient Portal</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0D9488] px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>Switch to Admin Login</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <AuthPortal
            portalMode="admin"
            initialResetToken={resetToken}
            onResetTokenConsumed={() => setResetToken(null)}
            verificationNotice={verificationNotice}
            onDismissVerificationNotice={() => setVerificationNotice(null)}
            onAuthenticated={(authedUser) => {
              suppressAutoRestoreRef.current = false;
              setOnboarding(null);
              applyUser(authedUser);
              if (authedUser.role === 'ADMIN') {
                navigateTo('/admin');
              } else {
                navigateTo('/');
              }
            }}
            onNeedsOnboarding={(fbInfo) => {
              suppressAutoRestoreRef.current = false;
              setOnboarding({ firebaseUser: fbInfo });
            }}
          />
        )
      ) : onboarding ? (
        <OnboardingModal
          firebaseUser={onboarding.firebaseUser}
          onComplete={(completedUser) => {
            suppressAutoRestoreRef.current = false;
            setOnboarding(null);
            applyUser(completedUser);
          }}
          onCancel={handleSignOut}
        />
      ) : !user ? (
        <AuthPortal
          portalMode="patient"
          initialResetToken={resetToken}
          onResetTokenConsumed={() => setResetToken(null)}
          verificationNotice={verificationNotice}
          onDismissVerificationNotice={() => setVerificationNotice(null)}
          onAuthenticated={(authedUser) => {
            suppressAutoRestoreRef.current = false;
            setOnboarding(null);
            applyUser(authedUser);
            if (authedUser.role === 'ADMIN') {
              navigateTo('/admin');
            } else {
              navigateTo('/');
            }
          }}
          onNeedsOnboarding={(fbInfo) => {
            suppressAutoRestoreRef.current = false;
            setOnboarding({ firebaseUser: fbInfo });
          }}
        />
      ) : user.role === 'ADMIN' ? (
        <AdminDashboard user={user} onUserUpdated={applyUser} onSignOut={handleSignOut} />
      ) : (
        <>
          {verificationNotice && (
            <div
              role="status"
              className={`fixed top-4 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-lg max-w-[92vw] ${
                verificationNotice.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              <span>{verificationNotice.message}</span>
              <button
                type="button"
                onClick={() => setVerificationNotice(null)}
                className="font-bold underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          <PatientDashboard
            user={user}
            onUserUpdated={applyUser}
            onSignOut={handleSignOut}
          />
        </>
      )}
    </LanguageContext.Provider>
  );
}
