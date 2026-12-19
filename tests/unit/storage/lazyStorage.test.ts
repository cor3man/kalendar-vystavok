import { describe, expect, it, vi } from 'vitest';
import { splitSettings } from '../../../src/domain/settings.ts';
import type { DataFile } from '../../../src/domain/types.ts';
import { createLazyStorage } from '../../../src/storage/lazyStorage.ts';
import { createMemoryStorage } from '../../../src/storage/memoryStorage.ts';
import fixture from '../../fixtures/v3-minimal.json' with { type: 'json' };

const base = fixture as DataFile;

describe('lazy storage', () => {
  it('creates the adapter once, on first use, and forwards every call', async () => {
    const memory = createMemoryStorage({ initial: base });
    const create = vi.fn(() => Promise.resolve(memory));
    const lazy = createLazyStorage(create);
    expect(create).not.toHaveBeenCalled();
    expect(lazy.info()).toEqual({ lastSavedAt: null, revision: null });

    expect(await lazy.seedIfEmpty(() => Promise.resolve(base))).toBe('exists');
    expect((await lazy.load()).data).toEqual(base);
    await lazy.save({ ...base, events: [] });
    await lazy.savePersonal(splitSettings(base.settings).personal);
    expect(create).toHaveBeenCalledTimes(1);
    expect(lazy.info().revision).toBe(2);
    expect(memory.writes).toMatchObject({ save: 1, personal: 1 });
  });

  it('tries the set-up again after it failed', async () => {
    const memory = createMemoryStorage({ initial: base });
    const create = vi
      .fn<() => Promise<typeof memory>>()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValue(memory);
    const lazy = createLazyStorage(create);
    await expect(lazy.load()).rejects.toThrow('chunk failed');
    expect((await lazy.load()).data).toEqual(base);
    expect(create).toHaveBeenCalledTimes(2);
  });
});
