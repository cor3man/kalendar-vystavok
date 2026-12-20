// Firebase wiring of the app (SPEC Decision 34, 6.4): the app, Auth and Firestore from the
// build-time config, connected to the Emulator Suite in an `emulator` build. Loaded in its own
// chunk through the lazy backend (state/lazyBackend.ts).
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import type { Backend } from '../state/lazyBackend.ts';
import { createFirestoreStorage } from '../storage/firestoreStorage.ts';
import { readFirebaseConfig, type EnvRecord } from './config.ts';
import { createFirebaseSession } from './firebaseSession.ts';
import type { ConnectivityTarget } from './session.ts';

export interface FirebaseBackendOptions {
  env: EnvRecord;
  currentYear: () => number;
  win: ConnectivityTarget & { navigator: { onLine: boolean } };
  /** E2E sign-in hook (SPEC 7.2); honoured only in an `emulator` build. */
  emulatorUser: { email: string } | null;
}

/**
 * Creates the Firebase session and the Firestore storage. Throws `FirebaseConfigError` on a bad
 * env file.
 */
export function createFirebaseBackend(options: FirebaseBackendOptions): Backend {
  const config = readFirebaseConfig(options.env);
  const app = initializeApp(config.web);
  const auth = getAuth(app);
  // SPEC 4.6: the last loaded data stays readable offline; several windows may share it.
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  if (config.emulator !== null) {
    connectAuthEmulator(auth, config.emulator.authUrl, { disableWarnings: true });
    connectFirestoreEmulator(db, config.emulator.firestoreHost, config.emulator.firestorePort);
  }
  const session = createFirebaseSession({
    auth,
    db,
    win: options.win,
    emulatorUser: config.emulator === null ? null : options.emulatorUser,
  });
  const storage = createFirestoreStorage({
    db,
    uid: () => auth.currentUser?.uid ?? null,
    currentYear: options.currentYear,
    isOnline: () => options.win.navigator.onLine,
  });
  return { session, storage };
}
