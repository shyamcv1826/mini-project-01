import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { AppLanguage, AppUser } from './types.ts';
import { auth, consumeGoogleRedirectResult, logOutFirebase } from './lib/firebase.ts';
import { apiFetch, getSessionToken, setSessionToken } from './lib/api.ts';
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
    const portalHeader = { 'X-Auth-Portal': onAdminRoute ? 'admin' : 'patient' };
    const token = getSessionToken();
    if (token) {
      apiFetch<{ needsOnboarding: boolean; user: AppUser | null }>('/api/auth/me', {
        headers: portalHeader,
      })
        .then(async (res) => {
          if (res.user) {
            if (!onAdminRoute && res.user.role === 'ADMIN') {
              setSessionToken(null);
              await clearClientAuthState();
              setUser(null);
              setVerificationNotice({ ok: false, message: 'Please use the correct portal for this account.' });
            } else if (onAdminRoute && res.user.role !== 'ADMIN') {
              setSessionToken(null);
              await clearClientAuthState();
              setUser(null);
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
          setSessionToken(null);
          await clearClientAuthState();
          setUser(null);
          setOnboarding(null);
          if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'PORTAL_MISMATCH') {
            setVerificationNotice({ ok: false, message: 'Please use the correct portal for this account.' });
          }
        })
        .finally(() => setBooting(false));
      return;
    }

    let cancelled = false;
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
        if (cancelled) return;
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
      if (getSessionToken()) {
        setBooting(false);
        return;
      }
      if (!fbUser) {
        if (hasActiveClientUserMarker()) {
          clearActiveClientUserMarker();
        }
        setUser(null);
        setOnboarding(null);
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

  const handleSignOut = async () => {
    const activeToken = getSessionToken();
    if (activeToken) {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      } catch {
        // Proceed with local sign-out even if offline
      }
    }
    setSessionToken(null);
    clearActiveClientUserMarker();
    setUser(null);
    setOnboarding(null);
    try {
      await logOutFirebase();
    } catch {
      // Ignore if not signed in via Firebase
    }
  };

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
          <NotFoundPage />
        ) : (
          <AuthPortal
            portalMode="admin"
            initialResetToken={resetToken}
            onResetTokenConsumed={() => setResetToken(null)}
            verificationNotice={verificationNotice}
            onDismissVerificationNotice={() => setVerificationNotice(null)}
            onAuthenticated={(authedUser) => {
              setOnboarding(null);
              applyUser(authedUser);
            }}
            onNeedsOnboarding={(fbInfo) => {
              setOnboarding({ firebaseUser: fbInfo });
            }}
          />
        )
      ) : onboarding ? (
        <OnboardingModal
          firebaseUser={onboarding.firebaseUser}
          onComplete={(completedUser) => {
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
            setOnboarding(null);
            applyUser(authedUser);
          }}
          onNeedsOnboarding={(fbInfo) => {
            setOnboarding({ firebaseUser: fbInfo });
          }}
        />
      ) : user.role === 'ADMIN' ? (
        <AuthPortal
          portalMode="patient"
          initialResetToken={resetToken}
          onResetTokenConsumed={() => setResetToken(null)}
          verificationNotice={{ ok: false, message: 'Please use the correct portal for this account.' }}
          onDismissVerificationNotice={() => {
            setVerificationNotice(null);
            void handleSignOut();
          }}
          onAuthenticated={(authedUser) => {
            if (authedUser.role === 'ADMIN') {
              void handleSignOut();
              return;
            }
            setOnboarding(null);
            applyUser(authedUser);
          }}
          onNeedsOnboarding={(fbInfo) => {
            setOnboarding({ firebaseUser: fbInfo });
          }}
        />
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
