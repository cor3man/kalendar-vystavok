// A Storage whose adapter is created on first use (SPEC 6.3). The app wires Firestore this way:
// the Firebase SDK is loaded in its own chunk and the signed-in user is restored before the first
// read, while the store keeps a plain Storage from the start.
import type { Storage, StorageInfo } from './Storage.ts';

export function createLazyStorage(create: () => Promise<Storage>): Storage {
  let adapter: Promise<Storage> | null = null;
  let ready: Storage | null = null;

  function get(): Promise<Storage> {
    adapter ??= create().then(
      (storage) => {
        ready = storage;
        return storage;
      },
      (error: unknown) => {
        // A failed set-up (e.g. a chunk that did not load) is tried again on the next call.
        adapter = null;
        throw error;
      },
    );
    return adapter;
  }

  return {
    load: async () => (await get()).load(),
    save: async (data, options) => (await get()).save(data, options),
    checkConnection: async () => (await get()).checkConnection(),
    seedIfEmpty: async (build) => (await get()).seedIfEmpty(build),
    savePersonal: async (settings) => (await get()).savePersonal(settings),
    info: (): StorageInfo => ready?.info() ?? { lastSavedAt: null, revision: null },
  };
}
