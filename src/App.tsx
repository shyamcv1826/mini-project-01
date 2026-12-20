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

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AppUser | null>(null);
  const [language, setLanguageState] = useState<AppLanguage>(() => loadSavedLanguage());
  const [onboarding, setOnboarding] = useState<{
    firebaseUser: { uid: string; email: string; name: string };
  } | null>(null);

  const setLanguage = useCallback(
    (next: AppLanguage) => {
      setLanguageState(next);
      saveLanguageLocal(next);
      if (user) {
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
        <div className="min-h-screen w-full bg-[#F4F8F8] flex items-center justify-center">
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
          onAuthenticated={(authedUser) => {
            setOnboarding(null);
            applyUser(authedUser);
          }}
          onNeedsOnboarding={(fbInfo) => {
            setOnboarding({ firebaseUser: fbInfo });
          }}
        />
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
