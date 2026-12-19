// Wires the store to the browser: storage adapter, seed loader, downloads, page lifecycle.
import { createLazyStorage } from '../storage/lazyStorage.ts';
import {
  createMemoryStorage,
  type MemoryPersistence,
  type MemoryStorage,
} from '../storage/memoryStorage.ts';
import type { DataFile } from '../domain/types.ts';
import { parseDataFile } from '../storage/schema.ts';
import type { Storage } from '../storage/Storage.ts';
import { downloadJson } from '../ui/common/download.ts';
import { appVersion } from '../version.ts';
import { systemClock, todayISO } from './clock.ts';
import { createIdGenerator } from './ids.ts';
import { createCalendarStore, hasUnsavedChanges, type CalendarStore } from './store.ts';

/** sessionStorage key of the e2e memory storage: survives a reload, not a new tab. */
const MEMORY_KEY = 'kalendar-test-memory';

function currentYear(): number {
  return Number(todayISO(new Date(systemClock.now())).slice(0, 4));
}

/**
 * E2E tests inject `window.__KALENDAR_TEST__ = { storage: 'memory' }` before the app loads
 * (SPEC 7.2); it is not reachable from a URL. The memory storage keeps its documents in
 * sessionStorage, so a reload keeps the data, and its controls are exposed on the flag object.
 */
function createTestStorage(win: Window): MemoryStorage | null {
  const flags = win.__KALENDAR_TEST__;
  if (flags?.storage !== 'memory') return null;
  const persistence: MemoryPersistence = {
    read: () => win.sessionStorage.getItem(MEMORY_KEY),
    write: (text) => {
      try {
        win.sessionStorage.setItem(MEMORY_KEY, text);
      } catch {
        // Over the quota (e.g. the 10-year performance data): a reload starts from the flag again.
        win.sessionStorage.removeItem(MEMORY_KEY);
      }
    },
  };
  let initial: DataFile | undefined;
  if (flags.initialData !== undefined && persistence.read() === null) {
    const parsed = parseDataFile(flags.initialData);
    if (parsed.kind === 'invalid')
      throw new Error(`Invalid test data: ${parsed.issues.join('; ')}`);
    initial = parsed.data;
  }
  const memory = createMemoryStorage({
    uid: flags.signedOut === true ? null : 'test-user',
    currentYear,
    persistence,
    ...(initial === undefined ? {} : { initial }),
    ...(flags.documents === undefined || persistence.read() !== null
      ? {}
      : { documents: flags.documents }),
  });
  flags.memory = memory;
  return memory;
}

function createAppStorage(win: Window): Storage {
  return (
    createTestStorage(win) ??
    // The Firebase SDK is a separate chunk, loaded at start-up.
    createLazyStorage(async () =>
      (await import('../firebase/app.ts')).createFirebaseStorage(import.meta.env, currentYear),
    )
  );
}

export function createAppStore(win: Window = window): CalendarStore {
  return createCalendarStore({
    storage: createAppStorage(win),
    clock: systemClock,
    appVersion,
    // The only import of the seed: a separate chunk, fetched when an empty database is seeded.
    loadSeed: async (request) => (await import('../storage/seed.ts')).buildSeed(request),
    newId: createIdGenerator(),
    download: (fileName, text) => {
      downloadJson(text, fileName);
    },
  });
}

/** Saves when the tab is hidden and warns before closing it with unsaved changes (SPEC 4.3). */
export function installPageLifecycle(store: CalendarStore, win: Window = window): void {
  win.document.addEventListener('visibilitychange', () => {
    if (win.document.visibilityState === 'hidden') void store.getState().flushSave();
  });
  win.addEventListener('beforeunload', (event) => {
    if (hasUnsavedChanges(store.getState())) event.preventDefault();
  });
}
