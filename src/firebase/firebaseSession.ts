// Firebase Auth implementation of the Session (SPEC 4.8, 5.13). Loaded in the Firebase chunk.
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { clearIndexedDbPersistence, terminate, type Firestore } from 'firebase/firestore';
import {
  browserConnectivity,
  toSignInError,
  type ConnectivityTarget,
  type Session,
  type SignedInUser,
} from './session.ts';

export interface FirebaseSessionDeps {
  auth: Auth;
  db: Firestore;
  win: ConnectivityTarget;
  /**
   * Emulator builds only (SPEC 7.2): e2e tests sign in with an unsigned emulator Google token
   * for this e-mail instead of the popup. Always null with the production config.
   */
  emulatorUser: { email: string } | null;
}

function toUser(user: User): SignedInUser {
  return { uid: user.uid, email: user.email ?? '' };
}

export function createFirebaseSession(deps: FirebaseSessionDeps): Session {
  const { auth, db, win, emulatorUser } = deps;

  async function signInOnce(): Promise<User> {
    if (emulatorUser !== null) {
      const token = JSON.stringify({
        sub: emulatorUser.email,
        email: emulatorUser.email,
        email_verified: true,
      });
      return (await signInWithCredential(auth, GoogleAuthProvider.credential(token))).user;
    }
    // Decision 30: popup only; redirect breaks on GitHub Pages with blocked third-party storage.
    return (await signInWithPopup(auth, new GoogleAuthProvider())).user;
  }

  return {
    async restore() {
      await auth.authStateReady();
      return auth.currentUser === null ? null : toUser(auth.currentUser);
    },
    async signIn() {
      try {
        return toUser(await signInOnce());
      } catch (error: unknown) {
        throw toSignInError(error);
      }
    },
    async signOut() {
      // SPEC 4.6: the next person on this PC must not read the data offline. Clearing needs a
      // terminated Firestore; the page is reloaded afterwards.
      await terminate(db);
      let cacheCleared = true;
      try {
        await clearIndexedDbPersistence(db);
      } catch (error: unknown) {
        // The store tells the user on the login screen (SPEC 4.6). Another tab does not block
        // this: Firestore's multi-tab cache closes the other tabs' copies when it is deleted.
        console.warn('Clearing the local cache failed', error);
        cacheCleared = false;
      }
      await signOut(auth);
      return { cacheCleared };
    },
    onSignedOut(listener) {
      // Auth state is shared by the tabs of a browser: «Выйти» in one ends it in all (SPEC 5.13).
      let seen = false;
      return onAuthStateChanged(auth, (user) => {
        if (user !== null) seen = true;
        else if (seen) {
          seen = false;
          listener();
        }
      });
    },
    onConnectivity: (listener) => browserConnectivity(win, listener),
  };
}
