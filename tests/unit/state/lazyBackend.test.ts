import { describe, expect, it, vi } from 'vitest';
import { splitSettings } from '../../../src/domain/settings.ts';
import type { DataFile } from '../../../src/domain/types.ts';
import {
  createMemorySession,
  MEMORY_USER,
  type MemorySession,
} from '../../../src/firebase/memorySession.ts';
import { AppLoadError, createLazyBackend, type Backend } from '../../../src/state/lazyBackend.ts';
import { createMemoryStorage } from '../../../src/storage/memoryStorage.ts';
import fixture from '../../fixtures/v3-minimal.json' with { type: 'json' };

const base = fixture as DataFile;

function memoryBackend(): Backend & {
  storage: ReturnType<typeof createMemoryStorage>;
  session: MemorySession;
} {
  const storage = createMemoryStorage({ initial: base });
  return { storage, session: createMemorySession({ storage }) };
}

describe('lazy backend', () => {
  it('creates the implementation once, on first use, and forwards every call', async () => {
    const memory = memoryBackend();
    const create = vi.fn(() => Promise.resolve<Backend>(memory));
    const lazy = createLazyBackend(create);
    expect(create).not.toHaveBeenCalled();
    expect(lazy.storage.info()).toEqual({ lastSavedAt: null, revision: null });

    expect(await lazy.session.restore()).toEqual(MEMORY_USER);
    expect(await lazy.storage.seedIfEmpty(() => Promise.resolve(base))).toBe('exists');
    expect((await lazy.storage.load()).data).toEqual(base);
    await lazy.storage.save({ ...base, events: [] });
    await lazy.storage.savePersonal(splitSettings(base.settings).personal);
    expect(await lazy.storage.checkConnection()).toBe(true);
    expect(await lazy.session.signIn()).toEqual(MEMORY_USER);
    await lazy.session.signOut();
    expect(await lazy.session.restore()).toBeNull();
    expect(create).toHaveBeenCalledTimes(1);
    expect(lazy.storage.info().revision).toBe(2);
    expect(memory.storage.writes).toMatchObject({ save: 1, personal: 1 });
  });

  it('reports a failed set-up as AppLoadError and tries it again on the next call', async () => {
    const memory = memoryBackend();
    const create = vi
      .fn<() => Promise<Backend>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockResolvedValue(memory);
    const lazy = createLazyBackend(create);
    const error: unknown = await lazy.prepare().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppLoadError);
    expect((error as Error).message).toContain('Failed to fetch');
    await lazy.prepare();
    expect((await lazy.storage.load()).data).toEqual(base);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('passes sign-out listeners registered before the set-up on to the session', async () => {
    const memory = memoryBackend();
    const lazy = createLazyBackend(() => Promise.resolve(memory));
    const early = vi.fn();
    const removed = vi.fn();
    lazy.session.onSignedOut(early);
    lazy.session.onSignedOut(removed)();
    await lazy.prepare();
    const late = vi.fn();
    lazy.session.onSignedOut(late);
    memory.session.signOutElsewhere();
    expect(early).toHaveBeenCalledTimes(1);
    expect(late).toHaveBeenCalledTimes(1);
    expect(removed).not.toHaveBeenCalled();
  });

  it('passes connectivity listeners registered before the set-up on to the session', async () => {
    const memory = memoryBackend();
    const onConnectivity = vi.spyOn(memory.session, 'onConnectivity');
    const lazy = createLazyBackend(() => Promise.resolve(memory));
    const early = vi.fn();
    const removed = vi.fn();
    lazy.session.onConnectivity(early);
    lazy.session.onConnectivity(removed)();
    await lazy.prepare();
    expect(onConnectivity).toHaveBeenCalledWith(early);
    expect(onConnectivity).not.toHaveBeenCalledWith(removed);
    const late = vi.fn();
    lazy.session.onConnectivity(late);
    expect(onConnectivity).toHaveBeenCalledWith(late);
  });
});
