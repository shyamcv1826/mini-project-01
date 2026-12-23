import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Always force Google's "Choose an account" picker instead of silently reusing an active session
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({
  prompt: 'select_account',
});

export type GoogleSignInOutcome =
  | { status: 'signed_in'; user: User }
  | { status: 'redirecting' }
  | { status: 'cancelled' };

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return '';
}

export async function signInWithGoogle(): Promise<GoogleSignInOutcome> {
  // Keep prompt=select_account applied on every invocation
  googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

  try {
    const credential = await signInWithPopup(auth, googleAuthProvider);
    // Force a fresh ID token so account switches always hit the backend with the newly chosen account
    await credential.user.getIdToken(true);
    return { status: 'signed_in', user: credential.user };
  } catch (err) {
    const code = getFirebaseErrorCode(err);
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return { status: 'cancelled' };
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, googleAuthProvider);
      return { status: 'redirecting' };
    }
    throw err;
  }
}

export async function consumeGoogleRedirectResult(): Promise<User | null> {
  const result = await getRedirectResult(auth);
  if (!result?.user) return null;
  await result.user.getIdToken(true);
  return result.user;
}

export const logOutFirebase = () => signOut(auth);
