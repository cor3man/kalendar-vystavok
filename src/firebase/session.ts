// Session interface (SPEC 4.8, 5.13, 6.3): the store signs in and out only through it. The
// Firebase Auth implementation follows in M11 together with the login screen.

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

export interface Session {
  /** The remembered session, or null when nobody is signed in. */
  restore(): Promise<SignedInUser | null>;
  /** Google popup sign-in (never redirect, Decision 30). Throws `SignInError`. */
  signIn(): Promise<SignedInUser>;
  /** Signs out and clears the local Firestore cache (SPEC 4.6). */
  signOut(): Promise<void>;
  /** Called with false when the browser or Firestore goes offline, true when back (SPEC 4.6). */
  onConnectivity(listener: (online: boolean) => void): () => void;
}
