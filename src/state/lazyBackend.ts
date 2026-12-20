// Session and storage whose implementation is created on first use (SPEC 6.3, 4.10). The app wires
// Firebase this way: the SDK is loaded in its own chunk, once, for both; the store keeps a plain
// Session and Storage from the start.
import type { Session, SignedInUser } from '../firebase/session.ts';
import type { Storage, StorageInfo } from '../storage/Storage.ts';

export interface Backend {
  session: Session;
  storage: Storage;
}

/** The app's own code (a script chunk) could not be loaded or set up (SPEC 4.10). */
export class AppLoadError extends Error {
  override readonly name = 'AppLoadError';
  constructor(cause: unknown) {
    super(
      `The app could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}`,
      {
        cause,
      },
    );
  }
}

export interface LazyBackend extends Backend {
  /** Creates the implementation now (start-up step "load the app"). Throws `AppLoadError`. */
  prepare: () => Promise<void>;
}

export function createLazyBackend(create: () => Promise<Backend>): LazyBackend {
  let pending: Promise<Backend> | null = null;
  let ready: Backend | null = null;
  const listeners = new Set<(online: boolean) => void>();
  const signedOutListeners = new Set<() => void>();

  function get(): Promise<Backend> {
    pending ??= create().then(
      (backend) => {
        ready = backend;
        // Connectivity listeners registered before the set-up.
        for (const listener of listeners) backend.session.onConnectivity(listener);
        for (const listener of signedOutListeners) backend.session.onSignedOut(listener);
        return backend;
      },
      (error: unknown) => {
        // A failed set-up (e.g. a chunk that did not load) is tried again on the next call.
        pending = null;
        throw error instanceof AppLoadError ? error : new AppLoadError(error);
      },
    );
    return pending;
  }

  const session: Session = {
    restore: async (): Promise<SignedInUser | null> => (await get()).session.restore(),
    signIn: async () => (await get()).session.signIn(),
    signOut: async () => (await get()).session.signOut(),
    onSignedOut(listener) {
      if (ready !== null) return ready.session.onSignedOut(listener);
      signedOutListeners.add(listener);
      return () => signedOutListeners.delete(listener);
    },
    onConnectivity(listener) {
      if (ready !== null) return ready.session.onConnectivity(listener);
      // Registered on the implementation once it exists; until then nothing can be reported.
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  const storage: Storage = {
    load: async () => (await get()).storage.load(),
    save: async (data, options) => (await get()).storage.save(data, options),
    checkConnection: async () => (await get()).storage.checkConnection(),
    seedIfEmpty: async (build) => (await get()).storage.seedIfEmpty(build),
    savePersonal: async (settings) => (await get()).storage.savePersonal(settings),
    info: (): StorageInfo => ready?.storage.info() ?? { lastSavedAt: null, revision: null },
  };

  return {
    session,
    storage,
    prepare: async () => {
      await get();
    },
  };
}
