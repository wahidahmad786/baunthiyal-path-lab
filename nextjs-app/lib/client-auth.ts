'use client';
import { getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';

export const previewOnly = process.env.NEXT_PUBLIC_UI_PREVIEW === 'true';
export const clientAuthConfigured = !!process.env.NEXT_PUBLIC_FIREBASE_API_KEY;

export function isMobileAuthClient(
  client: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>,
) {
  return (
    /Android|iPhone|iPad|iPod/i.test(client.userAgent) ||
    (client.platform === 'MacIntel' && client.maxTouchPoints > 1)
  );
}

const mobileRestoration = new WeakMap<Auth, Promise<void>>();
let durableStorageAvailable: boolean | undefined;

function useDurableMobileAuth() {
  if (typeof window === 'undefined' || !isMobileAuthClient(window.navigator)) return false;
  if (durableStorageAvailable === undefined) {
    try {
      // Probe capability before Firebase moves a saved session. Never store credentials here.
      const key = 'bpl.auth.persistence-check';
      window.localStorage.setItem(key, '1');
      window.localStorage.removeItem(key);
      durableStorageAvailable = true;
    } catch {
      durableStorageAvailable = false;
    }
  }
  return durableStorageAvailable;
}

export function labClientAuth() {
  const app =
    getApps().find((a) => a.name === 'bpl-client') ||
    initializeApp(
      {
        apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
        authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      },
      'bpl-client',
    );
  const auth = getAuth(app);
  if (useDurableMobileAuth() && !mobileRestoration.has(auth)) {
    // Upgrade a still-open mobile session after Firebase restores it.
    // Cleared sessions cannot be restored and need one normal sign-in.
    const restore = auth
      .authStateReady()
      .then(async () => {
        if (auth.currentUser?.emailVerified) await setPersistence(auth, browserLocalPersistence);
      })
      .catch(() => {
        // A persistence failure must not prevent the current page opening.
      });
    mobileRestoration.set(auth, restore);
  }
  return auth;
}

export async function labClientAuthForSignIn() {
  const auth = labClientAuth();
  await mobileRestoration.get(auth);
  if (typeof window !== 'undefined' && isMobileAuthClient(window.navigator)) {
    if (useDurableMobileAuth()) await setPersistence(auth, browserLocalPersistence);
    // If localStorage is blocked, let Firebase use its available browser storage.
  } else {
    await setPersistence(auth, browserSessionPersistence);
  }
  return auth;
}

export function signInError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  switch (code) {
    case 'auth/popup-blocked':
      return 'Allow pop-ups for this site, then choose Continue with Google again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled. Choose Continue with Google to try again.';
    case 'auth/unauthorized-domain':
      return 'This website domain needs to be authorized in Firebase Authentication settings.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider needs to be enabled in Firebase Authentication.';
    case 'auth/network-request-failed':
      return 'Unable to reach Google sign-in. Check your connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'This email uses another sign-in method. Sign in with your email and password first.';
    default:
      return error instanceof Error && !code
        ? error.message
        : 'Unable to sign in. Check your credentials and administrator access.';
  }
}
