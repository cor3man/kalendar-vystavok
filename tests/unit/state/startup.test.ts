// SPEC 4.10, 7.2 v2.0 (pure): start-up steps, their errors and timeouts, with fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataFile } from '../../../src/domain/types.ts';
import { createMemorySession, MEMORY_USER } from '../../../src/firebase/memorySession.ts';
import { AppLoadError } from '../../../src/state/lazyBackend.ts';
import {
  runStartup,
  STEP_TIMEOUT_MS,
  StepTimeoutError,
  withTimeout,
  type StartupDeps,
  type Timers,
} from '../../../src/state/startup.ts';
import { StorageError } from '../../../src/storage/errors.ts';
import { createMemoryStorage, type MemoryStorage } from '../../../src/storage/memoryStorage.ts';
import fixture from '../../fixtures/v3-minimal.json' with { type: 'json' };

const base = fixture as DataFile;

const timers: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (id) => {
    clearTimeout(id as ReturnType<typeof setTimeout>);
  },
};

const never = <T>() => new Promise<T>(() => undefined);

let storage: MemoryStorage;

function deps(overrides: Partial<StartupDeps> = {}, initial: DataFile | null = base): StartupDeps {
  storage = createMemoryStorage(initial === null ? {} : { initial });
  return {
    prepare: () => Promise.resolve(),
    session: createMemorySession({ storage }),
    storage,
    buildSeed: () => Promise.resolve(structuredClone(base)),
    timers,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('withTimeout', () => {
  it('passes the value through and clears its timer', async () => {
    await expect(withTimeout(Promise.resolve(3), 100, 'data', timers)).resolves.toBe(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes the error through', async () => {
    await expect(
      withTimeout(Promise.reject(new Error('boom')), 100, 'data', timers),
    ).rejects.toThrow('boom');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with StepTimeoutError after the time, and a late result changes nothing', async () => {
    let resolve: (n: number) => void = () => undefined;
    const slow = new Promise<number>((r) => {
      resolve = r;
    });
    const result = withTimeout(slow, 100, 'session', timers).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(100);
    const error = await result;
    expect(error).toBeInstanceOf(StepTimeoutError);
    expect((error as StepTimeoutError).step).toBe('session');
    resolve(1);
    await expect(result).resolves.toBe(error);
  });
});

describe('runStartup (SPEC 4.10)', () => {
  it('restores the session, loads and is ready', async () => {
    const outcome = await runStartup(deps());
    expect(outcome).toMatchObject({ kind: 'ready', user: MEMORY_USER });
    expect(outcome.kind === 'ready' && outcome.result.data).toEqual(base);
    expect(outcome.kind === 'ready' && outcome.result.fromCache).toBe(false);
  });

  it('seeds an empty database once (SPEC 4.2)', async () => {
    const buildSeed = vi.fn(() => Promise.resolve(structuredClone(base)));
    const outcome = await runStartup(deps({ buildSeed }, null));
    expect(outcome.kind).toBe('ready');
    expect(buildSeed).toHaveBeenCalledTimes(1);
    expect(storage.writes.seed).toBe(1);
  });

  it('shows the login screen when nobody is signed in, without touching the data', async () => {
    const d = deps();
    const load = vi.spyOn(d.storage, 'load');
    const outcome = await runStartup({
      ...d,
      session: createMemorySession({ storage, user: null }),
    });
    expect(outcome).toEqual({ kind: 'login' });
    expect(load).not.toHaveBeenCalled();
  });

  it('shows «Нет доступа» with the e-mail when the rules deny the account', async () => {
    const d = deps();
    const outcome = await runStartup({
      ...d,
      session: createMemorySession({ storage, notMember: true }),
    });
    expect(outcome).toEqual({ kind: 'noAccess', user: MEMORY_USER });
  });

  it('reports invalid data with its issues and raw documents (SPEC 4.4)', async () => {
    const d = deps();
    const docs = storage.documents();
    storage.setDocuments({ ...docs, main: { ...docs.main, events: 'broken' } });
    const outcome = await runStartup(d);
    expect(outcome.kind).toBe('invalid');
    if (outcome.kind !== 'invalid') return;
    expect(outcome.issues.join()).toContain('events');
    expect(outcome.raw).toMatchObject({ main: { events: 'broken' } });
  });

  it('opens the cached data when the server cannot be reached (SPEC 4.6)', async () => {
    const d = deps();
    await storage.load();
    storage.setOnline(false);
    const outcome = await runStartup(d);
    expect(outcome.kind === 'ready' && outcome.result.fromCache).toBe(true);
  });

  it('reports offline when there is no connection and nothing cached', async () => {
    const d = deps();
    storage.setOnline(false);
    expect(await runStartup(d)).toMatchObject({ kind: 'error', reason: 'offline', reload: false });
  });

  it('reports a failed load', async () => {
    const d = deps();
    storage.failLoads('failed');
    expect(await runStartup(d)).toMatchObject({ kind: 'error', reason: 'failed', reload: false });
  });

  it('reports an app that could not be loaded; «Повторить» then reloads the page', async () => {
    const outcome = await runStartup(
      deps({ prepare: () => Promise.reject(new AppLoadError(new TypeError('Failed to fetch'))) }),
    );
    expect(outcome).toMatchObject({ kind: 'error', reason: 'failed', reload: true });
    expect(outcome.kind === 'error' && outcome.details).toContain('Failed to fetch');
  });

  it('reports a failed session restore', async () => {
    const d = deps();
    vi.spyOn(d.session, 'restore').mockRejectedValue(new Error('auth broke'));
    expect(await runStartup(d)).toMatchObject({
      kind: 'error',
      reason: 'failed',
      details: 'auth broke',
    });
  });

  it.each([
    ['app', (d: StartupDeps) => ({ ...d, prepare: never<void> }), true],
    [
      'session',
      (d: StartupDeps) => ({ ...d, session: { ...d.session, restore: never<null> } }),
      false,
    ],
    [
      'data (seed)',
      (d: StartupDeps) => ({ ...d, storage: { ...d.storage, seedIfEmpty: never<'exists'> } }),
      false,
    ],
    [
      'data (load)',
      (d: StartupDeps) => ({ ...d, storage: { ...d.storage, load: never<never> } }),
      false,
    ],
  ] as const)(
    'ends on the error screen when the %s step never finishes, after 15 s',
    async (_step, change, reload) => {
      let outcome: unknown = null;
      void runStartup(change(deps())).then((o) => {
        outcome = o;
      });
      await vi.advanceTimersByTimeAsync(STEP_TIMEOUT_MS - 1);
      expect(outcome).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(outcome).toMatchObject({ kind: 'error', reason: 'timeout', reload });
    },
  );

  it('gives every step its own 15 s', async () => {
    const d = deps();
    const slow =
      <T>(value: () => Promise<T>) =>
      () =>
        new Promise<T>((resolve) => {
          setTimeout(() => void value().then(resolve), STEP_TIMEOUT_MS - 1000);
        });
    let outcome: unknown = null;
    void runStartup({
      ...d,
      prepare: slow(() => Promise.resolve()),
      session: { ...d.session, restore: slow(() => d.session.restore()) },
    }).then((o) => {
      outcome = o;
    });
    await vi.advanceTimersByTimeAsync(2 * STEP_TIMEOUT_MS);
    expect(outcome).toMatchObject({ kind: 'ready' });
  });

  it('treats a denied seed check like a denied load: «Нет доступа»', async () => {
    const d = deps();
    vi.spyOn(d.storage, 'seedIfEmpty').mockRejectedValue(new StorageError('denied'));
    expect(await runStartup(d)).toMatchObject({ kind: 'noAccess' });
  });
});
