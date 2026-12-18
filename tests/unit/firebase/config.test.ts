import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FirebaseConfigError,
  isDemoProject,
  readFirebaseConfig,
  type EnvRecord,
} from '../../../src/firebase/config.ts';

/** Parses a dotenv file the simple way Vite does for our files (KEY=value, # comments). */
function readEnvFile(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined) env[match[1]] = match[2];
  }
  return env;
}

function without(env: EnvRecord, key: string): EnvRecord {
  return Object.fromEntries(Object.entries(env).filter(([k]) => k !== key));
}

const WEB: EnvRecord = {
  VITE_FIREBASE_API_KEY: 'key',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo-x.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-x',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo-x.appspot.com',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '1',
  VITE_FIREBASE_APP_ID: '1:1:web:1',
};

const EMULATOR: EnvRecord = {
  ...WEB,
  VITE_FIREBASE_EMULATOR: '1',
  VITE_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9099',
  VITE_FIREBASE_FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
};

describe('readFirebaseConfig (SPEC Decision 34)', () => {
  it('reads the web config without an emulator', () => {
    const config = readFirebaseConfig(WEB);
    expect(config.emulator).toBeNull();
    expect(config.web).toEqual({
      apiKey: 'key',
      authDomain: 'demo-x.firebaseapp.com',
      projectId: 'demo-x',
      storageBucket: 'demo-x.appspot.com',
      messagingSenderId: '1',
      appId: '1:1:web:1',
    });
  });

  it('reads the emulator hosts in emulator mode', () => {
    expect(readFirebaseConfig(EMULATOR).emulator).toEqual({
      authUrl: 'http://127.0.0.1:9099',
      firestoreHost: '127.0.0.1',
      firestorePort: 8080,
    });
    expect(readFirebaseConfig({ ...EMULATOR, VITE_FIREBASE_EMULATOR: true }).emulator).not.toBe(
      null,
    );
  });

  it('refuses emulator mode with a real project id', () => {
    expect(() =>
      readFirebaseConfig({ ...EMULATOR, VITE_FIREBASE_PROJECT_ID: 'some-real-project' }),
    ).toThrow(FirebaseConfigError);
  });

  it('refuses a missing or empty value', () => {
    expect(() => readFirebaseConfig(without(WEB, 'VITE_FIREBASE_API_KEY'))).toThrow(
      /VITE_FIREBASE_API_KEY/,
    );
    expect(() => readFirebaseConfig({ ...WEB, VITE_FIREBASE_APP_ID: '  ' })).toThrow(
      /VITE_FIREBASE_APP_ID/,
    );
    expect(() => readFirebaseConfig(without(EMULATOR, 'VITE_FIREBASE_AUTH_EMULATOR_URL'))).toThrow(
      /AUTH_EMULATOR_URL/,
    );
  });

  it('refuses malformed emulator hosts', () => {
    expect(() =>
      readFirebaseConfig({ ...EMULATOR, VITE_FIREBASE_FIRESTORE_EMULATOR_HOST: '127.0.0.1' }),
    ).toThrow(/host:port/);
    expect(() =>
      readFirebaseConfig({ ...EMULATOR, VITE_FIREBASE_FIRESTORE_EMULATOR_HOST: 'h:70000' }),
    ).toThrow(/host:port/);
    expect(() =>
      readFirebaseConfig({ ...EMULATOR, VITE_FIREBASE_AUTH_EMULATOR_URL: '127.0.0.1:9099' }),
    ).toThrow(/http:\/\/host:port/);
  });

  it('knows demo project ids', () => {
    expect(isDemoProject('demo-kalendar')).toBe(true);
    expect(isDemoProject('some-real-project')).toBe(false);
  });

  it('accepts the committed emulator env file', () => {
    const emulator = readFirebaseConfig(readEnvFile('.env.emulator'));
    expect(emulator.emulator).not.toBeNull();
    expect(isDemoProject(emulator.web.projectId)).toBe(true);
  });
});
