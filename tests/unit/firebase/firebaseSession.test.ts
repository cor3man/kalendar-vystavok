// Firebase Auth session (SPEC 4.6, 5.13): signing out reports whether the local cache was cleared.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';

const firestore = vi.hoisted(() => ({
  terminate: vi.fn<() => Promise<void>>(),
  clearIndexedDbPersistence: vi.fn<() => Promise<void>>(),
}));
type AuthListener = (user: { uid: string } | null) => void;
const auth = vi.hoisted(() => ({
  signOut: vi.fn<() => Promise<void>>(),
  onAuthStateChanged: vi.fn<(a: unknown, listener: AuthListener) => () => void>(),
}));

vi.mock('firebase/firestore', () => firestore);
vi.mock('firebase/auth', () => ({
  ...auth,
  GoogleAuthProvider: vi.fn(),
  signInWithCredential: vi.fn(),
  signInWithPopup: vi.fn(),
}));

const { createFirebaseSession } = await import('../../../src/firebase/firebaseSession.ts');

function session() {
  // The Firebase functions are mocked; the instances are only passed through to them.
  return createFirebaseSession({
    auth: {} as unknown as Auth,
    db: {} as unknown as Firestore,
    win: { addEventListener: () => undefined, removeEventListener: () => undefined },
    emulatorUser: null,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  firestore.terminate.mockResolvedValue(undefined);
  firestore.clearIndexedDbPersistence.mockResolvedValue(undefined);
  auth.signOut.mockResolvedValue(undefined);
  auth.onAuthStateChanged.mockReturnValue(() => undefined);
});

/** The listener the session gave to `onAuthStateChanged`. */
function authListener(): AuthListener {
  const listener = auth.onAuthStateChanged.mock.calls[0]?.[1];
  if (listener === undefined) throw new Error('onAuthStateChanged was not called');
  return listener;
}

describe('firebase session: signed out in another tab (SPEC 5.13)', () => {
  it('reports the end of a session that this window saw', () => {
    const listener = vi.fn();
    session().onSignedOut(listener);
    const changed = authListener();
    changed(null); // nobody signed in at first: nothing ended
    expect(listener).not.toHaveBeenCalled();
    changed({ uid: 'u1' });
    changed({ uid: 'u1' });
    expect(listener).not.toHaveBeenCalled();
    changed(null);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stops listening when removed', () => {
    const unsubscribe = vi.fn();
    auth.onAuthStateChanged.mockReturnValue(unsubscribe);
    session().onSignedOut(vi.fn())();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('firebase session sign-out', () => {
  it('clears the local cache, then signs out', async () => {
    expect(await session().signOut()).toEqual({ cacheCleared: true });
    expect(firestore.terminate).toHaveBeenCalledTimes(1);
    expect(firestore.clearIndexedDbPersistence).toHaveBeenCalledTimes(1);
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('still signs out and reports the kept cache when another tab holds it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    firestore.clearIndexedDbPersistence.mockRejectedValue(
      Object.assign(new Error('Failed to delete the IndexedDB database'), {
        code: 'failed-precondition',
      }),
    );
    expect(await session().signOut()).toEqual({ cacheCleared: false });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
