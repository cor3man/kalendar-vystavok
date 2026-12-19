// Firebase wiring of the app (SPEC Decision 34, 6.4): the app, Auth and Firestore from the
// build-time config, connected to the Emulator Suite in an `emulator` build. Loaded in its own
// chunk by state/bootstrap.ts. Sign-in comes with the Session in M11; until then the storage uses
// whatever user Firebase Auth restores.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { createFirestoreStorage } from '../storage/firestoreStorage.ts';
import type { Storage } from '../storage/Storage.ts';
import { readFirebaseConfig, type EnvRecord } from './config.ts';

/**
 * Creates the Firestore storage once Firebase Auth has restored the remembered user (or found
 * none: the adapter then reports `denied`). Throws `FirebaseConfigError` on a bad env file.
 */
export async function createFirebaseStorage(
  env: EnvRecord,
  currentYear: () => number,
): Promise<Storage> {
  const config = readFirebaseConfig(env);
  const app = initializeApp(config.web);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (config.emulator !== null) {
    connectAuthEmulator(auth, config.emulator.authUrl, { disableWarnings: true });
    connectFirestoreEmulator(db, config.emulator.firestoreHost, config.emulator.firestorePort);
  }
  await auth.authStateReady();
  return createFirestoreStorage({ db, uid: () => auth.currentUser?.uid ?? null, currentYear });
}
