// Wires the store to the browser: session and storage, seed loader, downloads, page lifecycle.
import type { DataFile } from '../domain/types.ts';
import { createMemorySession, MEMORY_USER } from '../firebase/memorySession.ts';
import {
  createMemoryStorage,
  type MemoryPersistence,
  type MemoryStorage,
} from '../storage/memoryStorage.ts';
import { parseDataFile } from '../storage/schema.ts';
import { downloadJson } from '../ui/common/download.ts';
import { appVersion } from '../version.ts';
import { systemClock, todayISO } from './clock.ts';
import { createIdGenerator } from './ids.ts';
import { createLazyBackend, type Backend, type LazyBackend } from './lazyBackend.ts';
import {
  createCalendarStore,
  hasUnsavedChanges,
  toLoginNotice,
  type CalendarStore,
} from './store.ts';

/** sessionStorage keys of the e2e memory backend: survive a reload, not a new tab. */
const MEMORY_KEY = 'kalendar-test-memory';
const SESSION_KEY = 'kalendar-test-session';
/** sessionStorage key of the login notice (SPEC 4.6, 5.13): survives the sign-out reload. */
const LOGIN_NOTICE_KEY = 'kalendar-login-notice';

function currentYear(): number {
  return Number(todayISO(new Date(systemClock.now())).slice(0, 4));
}

function sessionPersistence(win: Window, key: string): MemoryPersistence {
  return {
    read: () => win.sessionStorage.getItem(key),
    write: (text) => {
      try {
        win.sessionStorage.setItem(key, text);
      } catch {
        // Over the quota (e.g. the 10-year performance data): a reload starts from the flag again.
        win.sessionStorage.removeItem(key);
      }
    },
  };
}

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

/** The first call of `run` never finishes (SPEC 4.10 timeout tests); later calls run. */
function stallOnce<A extends unknown[], T>(run: (...args: A) => Promise<T>) {
  let stalled = false;
  return (...args: A): Promise<T> => {
    if (stalled) return run(...args);
    stalled = true;
    return never<T>();
  };
}

function createMemoryBackend(win: Window, flags: KalendarTestFlags): Backend {
  const persistence = sessionPersistence(win, MEMORY_KEY);
  let initial: DataFile | undefined;
  if (flags.initialData !== undefined && persistence.read() === null) {
    const parsed = parseDataFile(flags.initialData);
    if (parsed.kind === 'invalid')
      throw new Error(`Invalid test data: ${parsed.issues.join('; ')}`);
    initial = parsed.data;
  }
  const memory: MemoryStorage = createMemoryStorage({
    uid: MEMORY_USER.uid,
    currentYear,
    persistence,
    online: flags.offline !== true,
    ...(initial === undefined ? {} : { initial }),
    ...(flags.documents === undefined || persistence.read() !== null
      ? {}
      : { documents: flags.documents }),
  });
  if (flags.failLoads !== undefined) memory.failLoads(flags.failLoads.kind, flags.failLoads.count);
  const session = createMemorySession({
    storage: memory,
    user: flags.signedOut === true ? null : MEMORY_USER,
    notMember: flags.notMember === true,
    cacheBusy: flags.signOutCacheBusy === true,
    win,
    persistence: {
      read: () => win.sessionStorage.getItem(SESSION_KEY),
      write: (text) => {
        if (text === null) win.sessionStorage.removeItem(SESSION_KEY);
        else win.sessionStorage.setItem(SESSION_KEY, text);
      },
    },
  });
  if (flags.failSignIn !== undefined) session.failSignIn(flags.failSignIn, Infinity);
  flags.memory = memory;
  flags.session = session;

  const { stall } = flags;
  const restore = () => session.restore();
  const seedIfEmpty = (build: () => Promise<DataFile>) => memory.seedIfEmpty(build);
  const load = () => memory.load();
  return {
    session: {
      restore: stall === 'session' ? stallOnce(restore) : restore,
      signIn: () => session.signIn(),
      signOut: () => session.signOut(),
      onSignedOut: (listener) => session.onSignedOut(listener),
      onConnectivity: (listener) => session.onConnectivity(listener),
    },
    storage: {
      load: stall === 'load' ? stallOnce(load) : load,
      save: (data, options) => memory.save(data, options),
      checkConnection: () => memory.checkConnection(),
      seedIfEmpty: stall === 'seed' ? stallOnce(seedIfEmpty) : seedIfEmpty,
      savePersonal: (settings) => memory.savePersonal(settings),
      info: () => memory.info(),
    },
  };
}

/**
 * E2E tests inject `window.__KALENDAR_TEST__ = { storage: 'memory' }` before the app loads
 * (SPEC 7.2); it is not reachable from a URL. The memory backend keeps its documents and the
 * signed-in user in sessionStorage, so a reload keeps them; its controls are exposed on the flag
 * object. Otherwise the Firebase SDK is loaded in its own chunk at start-up.
 */
function createAppBackend(win: Window): LazyBackend {
  const flags = win.__KALENDAR_TEST__;
  if (flags?.storage === 'memory') {
    const create =
      flags.failApp === true
        ? () => Promise.reject(new TypeError('Failed to fetch dynamically imported module (test)'))
        : () => Promise.resolve(createMemoryBackend(win, flags));
    return createLazyBackend(flags.stall === 'app' ? stallOnce(create) : create);
  }
  return createLazyBackend(async () =>
    (await import('../firebase/app.ts')).createFirebaseBackend({
      env: import.meta.env,
      currentYear,
      win,
      // Honoured only in an `emulator` build (createFirebaseBackend checks the config).
      emulatorUser: flags?.emulatorUser ?? null,
    }),
  );
}

export function createAppStore(win: Window = window): CalendarStore {
  const backend = createAppBackend(win);
  return createCalendarStore({
    storage: backend.storage,
    session: backend.session,
    prepare: backend.prepare,
    reload: () => {
      win.location.reload();
    },
    loginNotice: {
      save: (notice) => {
        win.sessionStorage.setItem(LOGIN_NOTICE_KEY, notice);
      },
      take: () => {
        const kept = win.sessionStorage.getItem(LOGIN_NOTICE_KEY);
        win.sessionStorage.removeItem(LOGIN_NOTICE_KEY);
        return toLoginNotice(kept);
      },
    },
    isBrowserOnline: () => win.navigator.onLine,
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
