/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vanillajs" />

declare const __APP_VERSION__: string;

declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}

/** Test hooks injected by Playwright before the app loads (SPEC 7.2); not reachable from a URL. */
interface KalendarTestFlags {
  /** Memory storage and session instead of Firebase. */
  storage?: 'memory';
  /** A data file (JSON text) to start from instead of an empty database. */
  initialData?: string;
  /** Raw documents to start from, e.g. invalid data. */
  documents?: import('./storage/memoryStorage.ts').MemoryDocuments;
  /** Nobody is signed in at start: the login screen (SPEC 5.13). */
  signedOut?: boolean;
  /** The signed-in account is not on the allowlist: «Нет доступа». */
  notMember?: boolean;
  /** The memory storage starts offline (SPEC 4.6). */
  offline?: boolean;
  /** Another tab holds the local cache: «Выйти» cannot clear it (SPEC 4.6). */
  signOutCacheBusy?: boolean;
  /** Every memory sign-in fails with this reason. */
  failSignIn?: import('./firebase/session.ts').SignInErrorKind;
  /** The first `count` loads fail with `kind` (start-up errors, SPEC 4.10). */
  failLoads?: { kind: import('./storage/errors.ts').StorageErrorKind; count?: number };
  /** The first call of this start-up step never finishes (timeouts, SPEC 4.10). */
  stall?: 'app' | 'session' | 'seed' | 'load';
  /** Loading the app's code fails, as a stale chunk after a deploy would (SPEC 4.10). */
  failApp?: boolean;
  /** `emulator` builds only: sign in as this account without the Google popup. */
  emulatorUser?: { email: string };
  /** Set by the app: the memory storage, so tests can simulate other users and failures. */
  memory?: import('./storage/memoryStorage.ts').MemoryStorage;
  /** Set by the app: the memory session. */
  session?: import('./firebase/memorySession.ts').MemorySession;
}

interface Window {
  __KALENDAR_TEST__?: KalendarTestFlags;
}
