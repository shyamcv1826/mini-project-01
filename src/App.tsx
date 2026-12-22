import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { AppLanguage, AppUser } from './types.ts';
import { auth, logOutFirebase } from './lib/firebase.ts';
import { apiFetch, getSessionToken, setSessionToken } from './lib/api.ts';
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

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AppUser | null>(null);
  const [language, setLanguageState] = useState<AppLanguage>(() => loadSavedLanguage());
  const [onboarding, setOnboarding] = useState<{
    firebaseUser: { uid: string; email: string; name: string };
  } | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [verificationNotice, setVerificationNotice] = useState<{ ok: boolean; message: string } | null>(null);

  // Handle single-use ?resetToken=..., /reset-password?token=..., and ?verifyEmailToken=... URL links
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const isResetPath = window.location.pathname === '/reset-password';
    const rt = params.get('resetToken') || (isResetPath ? params.get('token') : null);
    const vt = params.get('verifyEmailToken');
    if (rt) {
      setResetToken(rt);
      params.delete('resetToken');
      if (isResetPath) params.delete('token');
      const basePath = isResetPath ? '/' : window.location.pathname;
      const nextUrl = `${basePath}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }
    if (vt) {
      params.delete('verifyEmailToken');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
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
    const profLang = nextUser.patientProfile?.preferredLanguage;
    if (profLang === 'en' || profLang === 'hi' || profLang === 'kn') {
      setLanguageState(profLang);
      saveLanguageLocal(profLang);
    }
  }, []);

  useEffect(() => {
    const token = getSessionToken();
    if (token) {
      apiFetch<{ needsOnboarding: boolean; user: AppUser | null }>('/api/auth/me')
        .then((res) => {
          if (res.user) {
            applyUser(res.user);
          } else {
            setSessionToken(null);
            setUser(null);
          }
        })
        .catch(() => {
          setSessionToken(null);
          setUser(null);
        })
        .finally(() => setBooting(false));
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (getSessionToken()) {
        setBooting(false);
        return;
      }
      if (!fbUser) {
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
        }>('/api/auth/me');
        if (res.needsOnboarding && res.firebaseUser) {
          setOnboarding({ firebaseUser: res.firebaseUser });
          setUser(null);
        } else if (res.user) {
          applyUser(res.user);
          setOnboarding(null);
        }
      } catch {
        setUser(null);
      } finally {
        setBooting(false);
      }
    });
    return () => unsubscribe();
  }, [applyUser]);

  const handleSignOut = async () => {
    setSessionToken(null);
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

  return (
    <LanguageContext.Provider value={langValue}>
      {booting ? (
        <div className="min-h-screen w-full bg-[#F8FAFC] flex items-center justify-center">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <BrandLogo sizeClass="h-12 w-12" showWordmark wordmarkClassName="text-lg" />
            <p className="text-xs text-slate-500">Loading your care workspace…</p>
          </div>
        </div>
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
        <AdminDashboard user={user} onSignOut={handleSignOut} />
      ) : (
        <PatientDashboard
          user={user}
          onUserUpdated={applyUser}
          onSignOut={handleSignOut}
        />
      )}
    </LanguageContext.Provider>
  );
}
