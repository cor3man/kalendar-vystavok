// In-memory Session for unit tests, e2e tests (test flag) and demos (SPEC 6.3, 7.2). It drives a
// MemoryStorage: signing in sets its user, signing out clears its local cache (SPEC 4.6).
import type { MemoryStorage } from '../storage/memoryStorage.ts';
import {
  browserConnectivity,
  type ConnectivityTarget,
  SignInError,
  type Session,
  type SignedInUser,
  type SignInErrorKind,
} from './session.ts';

/** The account a memory sign-in gives. */
export const MEMORY_USER: SignedInUser = { uid: 'test-user', email: 'test.user@example.com' };

/** Where the signed-in user is kept between page loads (e2e reloads). */
export interface SessionPersistence {
  read(): string | null;
  write(text: string | null): void;
}

export interface MemorySessionOptions {
  storage: MemoryStorage;
  /** The account a sign-in gives. Default MEMORY_USER. */
  account?: SignedInUser;
  /** The remembered user at start; null: nobody is signed in. Default `account`. */
  user?: SignedInUser | null;
  persistence?: SessionPersistence;
  /** The account is signed in but not on the allowlist: the storage denies it (SPEC 4.8). */
  notMember?: boolean;
  /** Another tab holds the local cache: signing out cannot clear it (SPEC 4.6). */
  cacheBusy?: boolean;
  /** For connectivity events; none in unit tests. */
  win?: ConnectivityTarget;
}

export interface MemorySession extends Session {
  /** The next `count` sign-ins fail with `kind`. */
  failSignIn(kind: SignInErrorKind, count?: number): void;
  /** Simulates «Выйти» in another tab: signed out, the sign-out listeners are called. */
  signOutElsewhere(): void;
  readonly signOuts: number;
}

function isUser(value: unknown): value is SignedInUser {
  return (
    typeof value === 'object' &&
    value !== null &&
    'uid' in value &&
    typeof value.uid === 'string' &&
    'email' in value &&
    typeof value.email === 'string'
  );
}

export function createMemorySession(options: MemorySessionOptions): MemorySession {
  const { storage, persistence } = options;
  const account = options.account ?? MEMORY_USER;
  const stored = persistence?.read();
  const remembered: unknown =
    stored === null || stored === undefined ? undefined : JSON.parse(stored);
  let user: SignedInUser | null =
    remembered === undefined
      ? options.user === undefined
        ? account
        : options.user
      : isUser(remembered)
        ? remembered
        : null;
  let failure: { kind: SignInErrorKind; count: number } = { kind: 'failed', count: 0 };
  let signOuts = 0;
  const signedOutListeners = new Set<() => void>();

  function apply() {
    storage.setUid(user?.uid ?? null);
    storage.setDenied(user !== null && options.notMember === true);
    persistence?.write(JSON.stringify(user));
  }
  apply();

  return {
    restore: () => Promise.resolve(user),
    signIn() {
      if (failure.count > 0) {
        failure.count--;
        return Promise.reject(new SignInError(failure.kind, 'Simulated sign-in failure'));
      }
      user = account;
      apply();
      return Promise.resolve(user);
    },
    signOut() {
      user = null;
      signOuts++;
      const cacheCleared = options.cacheBusy !== true;
      if (cacheCleared) storage.clearCache();
      apply();
      return Promise.resolve({ cacheCleared });
    },
    onSignedOut(listener) {
      signedOutListeners.add(listener);
      return () => signedOutListeners.delete(listener);
    },
    signOutElsewhere() {
      user = null;
      apply();
      for (const listener of [...signedOutListeners]) listener();
    },
    onConnectivity: (listener) =>
      options.win === undefined ? () => undefined : browserConnectivity(options.win, listener),
    failSignIn(kind, count = 1) {
      failure = { kind, count };
    },
    get signOuts() {
      return signOuts;
    },
  };
}
