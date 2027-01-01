import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

let isSigningIn = false;
// Strictly keep Google OAuth access token in memory only (never in localStorage/sessionStorage).
let cachedAccessToken: string | null = null;

function createGoogleProvider(loginHint?: string, includeSheetsScope = false): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  if (includeSheetsScope) {
    provider.addScope(SHEETS_SCOPE);
  }
  const params: Record<string, string> = {
    prompt: 'select_account',
  };
  if (loginHint) {
    params.login_hint = loginHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

export function initAuth(
  onAuthSuccess: (user: User, token: string | null) => void,
  onAuthFailure: () => void
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      onAuthSuccess(user, cachedAccessToken);
      return;
    }
    if (isSigningIn) {
      return;
    }
    cachedAccessToken = null;
    onAuthFailure();
  });
}

export async function googleSignIn(
  loginHint?: string
): Promise<{ user: User; accessToken: string | null }> {
  isSigningIn = true;
  try {
    const provider = createGoogleProvider(loginHint, false);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken ?? null;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

/** On-demand Google Sheets API OAuth scope request (only needed if Admin uses Direct Sheets API mode). */
export async function requestSheetsAccessToken(loginHint?: string): Promise<string> {
  isSigningIn = true;
  try {
    const provider = createGoogleProvider(loginHint, true);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Izin akses Google Sheets tidak diperoleh.');
    }
    cachedAccessToken = credential.accessToken;
    return cachedAccessToken;
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearCachedToken(): void {
  cachedAccessToken = null;
}

export async function logout(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}
