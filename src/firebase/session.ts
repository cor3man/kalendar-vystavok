// Session interface (SPEC 4.8, 5.13, 6.3): the store signs in and out only through it. This file
// stays free of the Firebase SDK, so the main bundle does not load it; the Firebase Auth
// implementation is in firebaseSession.ts, the test one in memorySession.ts.

/** Why a Google sign-in failed; the UI maps it to a Russian message (SPEC 5.13). */
export type SignInErrorKind = 'popupClosed' | 'popupBlocked' | 'offline' | 'failed';

export class SignInError extends Error {
  override readonly name = 'SignInError';
  constructor(
    readonly kind: SignInErrorKind,
    /** Technical details (English), shown collapsed. */
    readonly details = '',
  ) {
    super(`Sign-in failed: ${kind}${details === '' ? '' : ` (${details})`}`);
  }
}

export interface SignedInUser {
  uid: string;
  email: string;
}

export interface SignOutResult {
  cacheCleared: boolean;
}

export interface Session {
  /** The remembered session, or null when nobody is signed in. */
  restore(): Promise<SignedInUser | null>;
  /** Google popup sign-in (never redirect, Decision 30). Throws `SignInError`. */
  signIn(): Promise<SignedInUser>;
  /**
   * Signs out and clears the local Firestore cache (SPEC 4.6). `cacheCleared` is false when the
   * cache could not be cleared; the user is signed out anyway.
   */
  signOut(): Promise<SignOutResult>;
  /**
   * Called when a session this window saw ends without its own «Выйти», e.g. «Выйти» in another
   * tab of the same browser (SPEC 5.13).
   */
  onSignedOut(listener: () => void): () => void;
  /** Called with false when the browser goes offline, true when it reports a network (SPEC 4.6). */
  onConnectivity(listener: (online: boolean) => void): () => void;
}

/** Firebase Auth error codes of a popup sign-in (SPEC 5.13); anything else is 'failed'. */
const SIGN_IN_ERRORS: Readonly<Record<string, SignInErrorKind>> = {
  'auth/popup-closed-by-user': 'popupClosed',
  'auth/cancelled-popup-request': 'popupClosed',
  'auth/user-cancelled': 'popupClosed',
  'auth/popup-blocked': 'popupBlocked',
  'auth/network-request-failed': 'offline',
};

/** Maps a Firebase Auth error to a `SignInError`. */
export function toSignInError(error: unknown): SignInError {
  if (error instanceof SignInError) return error;
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  const details = error instanceof Error ? error.message : String(error);
  return new SignInError(SIGN_IN_ERRORS[code] ?? 'failed', details);
}

/** What `browserConnectivity` needs of `window`; tests pass a fake. */
export interface ConnectivityTarget {
  addEventListener(type: 'online' | 'offline', listener: () => void): void;
  removeEventListener(type: 'online' | 'offline', listener: () => void): void;
}

/** The browser's `online` / `offline` events (SPEC 4.6). */
export function browserConnectivity(
  win: ConnectivityTarget,
  listener: (online: boolean) => void,
): () => void {
  const online = () => {
    listener(true);
  };
  const offline = () => {
    listener(false);
  };
  win.addEventListener('online', online);
  win.addEventListener('offline', offline);
  return () => {
    win.removeEventListener('online', online);
    win.removeEventListener('offline', offline);
  };
}
