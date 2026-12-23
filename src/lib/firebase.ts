import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  EmailAuthProvider,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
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

export interface FirebasePasswordChangeResult {
  attempted: boolean;
  updated: boolean;
  errorCode?: string;
}

export async function reauthenticateAndUpdateFirebasePassword(
  currentPassword: string,
  newPassword: string,
): Promise<FirebasePasswordChangeResult> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    return { attempted: false, updated: false };
  }
  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  if (!hasPasswordProvider) {
    return { attempted: false, updated: false };
  }
  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPassword);
    return { attempted: true, updated: true };
  } catch (err) {
    return {
      attempted: true,
      updated: false,
      errorCode: getFirebaseErrorCode(err) || 'auth/unknown',
    };
  }
}

export async function sendFirebaseAdminPasswordReset(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  try {
    const continueUrl =
      typeof window !== 'undefined' ? `${window.location.origin}/?adminReset=1` : 'https://localhost/?adminReset=1';
    await sendPasswordResetEmail(auth, normalized, {
      url: continueUrl,
      handleCodeInApp: false,
    });
    return true;
  } catch {
    // Intentionally swallow errors (e.g. auth/user-not-found) to prevent account enumeration
    return false;
  }
}

export const logOutFirebase = () => signOut(auth);
