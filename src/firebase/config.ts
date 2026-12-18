// Firebase configuration from the build-time env file (SPEC Decision 34, 6.4).
// `.env.production` holds the real web config; `.env.emulator` points the app at the Emulator
// Suite and must use a `demo-` project id, so a test build can never reach the real project.

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export interface EmulatorConfig {
  /** Auth emulator URL, e.g. `http://127.0.0.1:9099`. */
  authUrl: string;
  firestoreHost: string;
  firestorePort: number;
}

export interface FirebaseConfig {
  web: FirebaseWebConfig;
  /** Non-null only in an `emulator` build. */
  emulator: EmulatorConfig | null;
}

/** Env values as Vite exposes them (`import.meta.env`). */
export type EnvRecord = Readonly<Record<string, string | boolean | undefined>>;

export class FirebaseConfigError extends Error {
  override readonly name = 'FirebaseConfigError';
}

/** Project ids that the Emulator Suite treats as offline-only demo projects. */
export function isDemoProject(projectId: string): boolean {
  return projectId.startsWith('demo-');
}

const WEB_KEYS = {
  apiKey: 'VITE_FIREBASE_API_KEY',
  authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
  projectId: 'VITE_FIREBASE_PROJECT_ID',
  storageBucket: 'VITE_FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
  appId: 'VITE_FIREBASE_APP_ID',
} as const satisfies Record<keyof FirebaseWebConfig, string>;

function required(env: EnvRecord, key: string): string {
  const value = env[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new FirebaseConfigError(`Missing ${key} in the env file`);
  }
  return value.trim();
}

function parseHostPort(value: string, key: string): { host: string; port: number } {
  const match = /^([^:\s]+):(\d{1,5})$/.exec(value);
  const port = match === null ? NaN : Number(match[2]);
  if (match?.[1] === undefined || !(port > 0 && port < 65536)) {
    throw new FirebaseConfigError(`${key} must be host:port, got "${value}"`);
  }
  return { host: match[1], port };
}

function readEmulator(env: EnvRecord): EmulatorConfig {
  const authUrl = required(env, 'VITE_FIREBASE_AUTH_EMULATOR_URL');
  if (!/^http:\/\/[^/\s]+:\d{1,5}$/.test(authUrl)) {
    throw new FirebaseConfigError(
      `VITE_FIREBASE_AUTH_EMULATOR_URL must be http://host:port, got "${authUrl}"`,
    );
  }
  const key = 'VITE_FIREBASE_FIRESTORE_EMULATOR_HOST';
  const { host, port } = parseHostPort(required(env, key), key);
  return { authUrl, firestoreHost: host, firestorePort: port };
}

/**
 * Reads and checks the Firebase config. Throws `FirebaseConfigError` when a value is missing or
 * when emulator mode is combined with a project id that does not start with `demo-`.
 */
export function readFirebaseConfig(env: EnvRecord): FirebaseConfig {
  const web: FirebaseWebConfig = {
    apiKey: required(env, WEB_KEYS.apiKey),
    authDomain: required(env, WEB_KEYS.authDomain),
    projectId: required(env, WEB_KEYS.projectId),
    storageBucket: required(env, WEB_KEYS.storageBucket),
    messagingSenderId: required(env, WEB_KEYS.messagingSenderId),
    appId: required(env, WEB_KEYS.appId),
  };
  const flag = env.VITE_FIREBASE_EMULATOR;
  const useEmulator = flag === '1' || flag === 'true' || flag === true;
  if (!useEmulator) return { web, emulator: null };
  if (!isDemoProject(web.projectId)) {
    throw new FirebaseConfigError(`Emulator mode needs a demo- project id, got "${web.projectId}"`);
  }
  return { web, emulator: readEmulator(env) };
}
