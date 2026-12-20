// memoryStorage follows the Storage contract of the Firestore adapter (SPEC 6.3), so store and UI
// e2e tests on it mean the same as on Firestore. Mirrors tests/firebase/firestoreStorage.test.ts.
import { describe, expect, it } from 'vitest';
import { splitSettings } from '../../../src/domain/settings.ts';
import type { DataFile } from '../../../src/domain/types.ts';
import { DataFileError, ExternalChangeError, StorageError } from '../../../src/storage/errors.ts';
import { MAX_MAIN_BYTES } from '../../../src/storage/firestoreMapping.ts';
import { createMemoryStorage, type MemoryDocuments } from '../../../src/storage/memoryStorage.ts';
import fixture from '../../fixtures/v3-minimal.json' with { type: 'json' };

const base = fixture as DataFile;
const LOGO = { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', width: 60, height: 30 };
const withLogo: DataFile = {
  ...base,
  exhibitions: base.exhibitions.map((x, i) => (i === 0 ? { ...x, logo: LOGO } : x)),
};

describe('seed (SPEC 4.2)', () => {
  it('is written once, on an empty database only', async () => {
    const storage = createMemoryStorage();
    let built = 0;
    const build = () => {
      built++;
      return Promise.resolve(withLogo);
    };
    expect(await storage.seedIfEmpty(build)).toBe('seeded');
    expect(await storage.seedIfEmpty(build)).toBe('exists');
    expect(built).toBe(1);
    expect(storage.info().revision).toBe(1);
    expect(storage.documents().main?.revision).toBe(1);
    expect(Object.keys(storage.documents().logos)).toEqual([withLogo.exhibitions[0]?.id]);
  });

  it('does not write when another client seeded while the seed was built', async () => {
    const storage = createMemoryStorage();
    const result = await storage.seedIfEmpty(() => {
      storage.setDocuments(createMemoryStorage({ initial: base }).documents());
      return Promise.resolve(withLogo);
    });
    expect(result).toBe('exists');
    expect(storage.writes.seed).toBe(0);
  });
});

describe('load and save (SPEC 4.3, 4.4)', () => {
  it('round-trips the data with flags, logos and the personal settings', async () => {
    const storage = createMemoryStorage({ initial: withLogo });
    const { data, readOnly, migratedFrom, fromCache } = await storage.load();
    expect(data).toEqual(withLogo);
    expect(readOnly).toBeNull();
    expect(migratedFrom).toBeNull();
    expect(fromCache).toBe(false);
    expect(storage.info()).toEqual({ revision: 1, lastSavedAt: Date.parse(base.savedAt) });

    const next = { ...data, events: [], savedAt: '2027-04-01T00:00:00.000Z' };
    await storage.save(next);
    expect(storage.info()).toEqual({ revision: 2, lastSavedAt: Date.parse(next.savedAt) });
    expect((await storage.load()).data).toEqual(next);
  });

  it('stores logos and flags apart from the main document, as in Firestore', () => {
    const docs = createMemoryStorage({ initial: withLogo }).documents();
    const main = docs.main as { exhibitions: { logo: unknown }[]; countryOrder: string[] };
    expect(main.exhibitions.every((x) => x.logo === null)).toBe(true);
    expect(main.countryOrder).toEqual(base.countries.map((c) => c.id));
    expect(Object.keys(docs.countries)).toEqual(base.countries.map((c) => c.id));
  });

  it('refuses a save before a load', async () => {
    const storage = createMemoryStorage({ initial: base });
    await expect(storage.save(base)).rejects.toMatchObject({ kind: 'failed' });
  });

  it('allows a forced save before a load: an import over invalid data (SPEC 4.4)', async () => {
    const docs = createMemoryStorage({ initial: base }).documents();
    const storage = createMemoryStorage({
      documents: { ...docs, main: { ...docs.main, revision: 6, events: 'broken' } },
    });
    await expect(storage.load()).rejects.toMatchObject({ kind: 'invalid' });
    await storage.save(withLogo, { force: true });
    expect(storage.documents().main?.revision).toBe(7);
    expect((await storage.load()).data.exhibitions).toEqual(withLogo.exhibitions);
  });

  it('refuses a main document larger than the limit', async () => {
    const storage = createMemoryStorage({ initial: base });
    await storage.load();
    const note = 'x'.repeat(MAX_MAIN_BYTES);
    const big = { ...base, events: base.events.map((e) => ({ ...e, note })) };
    await expect(storage.save(big)).rejects.toMatchObject({ kind: 'tooLarge' });
    expect(storage.documents().main?.revision).toBe(1);
  });

  it('opens data of a newer app read-only', async () => {
    const newer = { ...base, schemaVersion: 99 } as unknown as DataFile;
    const result = await createMemoryStorage({ initial: newer }).load();
    expect(result.readOnly).toBe('newerVersion');
  });

  it('keeps its documents across instances through the persistence', async () => {
    let text: string | null = null;
    const persistence = {
      read: () => text,
      write: (t: string) => {
        text = t;
      },
    };
    const first = createMemoryStorage({ persistence, initial: base });
    await first.load();
    await first.save({ ...base, events: [] });
    const second = createMemoryStorage({ persistence, initial: withLogo });
    expect((await second.load()).data.events).toEqual([]);
  });
});

describe('conflicts (SPEC 4.3)', () => {
  it('detects another client’s save, and force overwrites it', async () => {
    const storage = createMemoryStorage({ initial: base });
    await storage.load();
    storage.externalSave((d) => ({ ...d, appVersion: 'other' }));
    await expect(storage.save(base)).rejects.toBeInstanceOf(ExternalChangeError);
    await storage.save(base, { force: true });
    expect(storage.documents().main).toMatchObject({ revision: 3, appVersion: base.appVersion });
    await storage.save({ ...base, events: [] });
    expect(storage.info().revision).toBe(4);
  });

  it('a revision-only external save also conflicts', async () => {
    const storage = createMemoryStorage({ initial: base });
    await storage.load();
    storage.externalSave();
    await expect(storage.save(base)).rejects.toBeInstanceOf(ExternalChangeError);
  });

  it('refuses externalSave on an empty or invalid database', () => {
    expect(() => {
      createMemoryStorage().externalSave();
    }).toThrow();
    const docs = createMemoryStorage({ initial: base }).documents();
    const broken = createMemoryStorage({
      documents: { ...docs, main: { ...docs.main, events: 'x' } },
    });
    expect(() => {
      broken.externalSave((d) => d);
    }).toThrow();
  });
});

describe('personal settings (Decision 33)', () => {
  it('are kept per user, without a revision and never in conflict', async () => {
    const one = createMemoryStorage({ uid: 'one', initial: base });
    const docs = one.documents();
    await one.load();
    one.externalSave();
    const personal = { ...splitSettings(base.settings).personal, lastYear: 2040 };
    await one.savePersonal(personal);
    expect(one.documents().main?.revision).toBe(2);

    const two = createMemoryStorage({
      uid: 'two',
      documents: one.documents(),
      currentYear: () => 2031,
    });
    const loaded = (await two.load()).data.settings;
    // A user without a document gets the defaults: the current year in the year format.
    expect(loaded).toMatchObject({ lastYear: 2031, lastFormat: 'year' });
    expect(docs.users).toHaveProperty('one');
    expect(
      (await createMemoryStorage({ uid: 'one', documents: one.documents() }).load()).data.settings
        .lastYear,
    ).toBe(2040);
  });

  it('are read field by field: an invalid field gets its default, the others stay (SPEC 4.4)', async () => {
    const storage = createMemoryStorage({ uid: 'one', initial: base, currentYear: () => 2031 });
    const docs = storage.documents();
    const personal = { ...splitSettings(base.settings).personal, lastFormat: 'h2', lastYear: 1.5 };
    storage.setDocuments({ ...docs, users: { one: { settings: personal } } });
    const loaded = (await storage.load()).data.settings;
    expect(loaded).toMatchObject({ lastYear: 2031, lastFormat: 'h2' });
  });
});

describe('offline (SPEC 4.6)', () => {
  it('loads the local cache, read from the last load, while offline', async () => {
    const storage = createMemoryStorage({ initial: base });
    await storage.load();
    storage.externalSave((d) => ({ ...d, events: [] }));
    storage.setOnline(false);
    expect(await storage.checkConnection()).toBe(false);
    const cached = await storage.load();
    expect(cached.fromCache).toBe(true);
    expect(cached.data.events).toEqual(base.events);
    storage.setOnline(true);
    expect(await storage.checkConnection()).toBe(true);
    const fresh = await storage.load();
    expect(fresh.fromCache).toBe(false);
    expect(fresh.data.events).toEqual([]);
  });

  it('refuses every write while offline, and keeps pending data for later', async () => {
    const storage = createMemoryStorage({ initial: base });
    await storage.load();
    storage.setOnline(false);
    const personal = splitSettings(base.settings).personal;
    await expect(storage.save(base)).rejects.toMatchObject({ kind: 'offline' });
    await expect(storage.savePersonal(personal)).rejects.toMatchObject({ kind: 'offline' });
    await expect(storage.seedIfEmpty(() => Promise.resolve(base))).rejects.toMatchObject({
      kind: 'offline',
    });
    storage.setOnline(true);
    await storage.save({ ...base, events: [] });
    expect(storage.documents().main?.revision).toBe(2);
  });

  it('is offline with no data when nothing is cached', async () => {
    const storage = createMemoryStorage({ initial: base, online: false });
    await expect(storage.load()).rejects.toMatchObject({ kind: 'offline' });
  });

  it('caches its own writes and keeps the cache across instances until it is cleared', async () => {
    let text: string | null = null;
    const persistence = {
      read: () => text,
      write: (t: string) => {
        text = t;
      },
    };
    const first = createMemoryStorage({ persistence, initial: base });
    await first.load();
    await first.save({ ...base, events: [] });
    await first.savePersonal({ ...splitSettings(base.settings).personal, lastYear: 2044 });
    const second = createMemoryStorage({ persistence, online: false });
    const cached = await second.load();
    expect(cached.data.events).toEqual([]);
    expect(cached.data.settings.lastYear).toBe(2044);
    second.clearCache();
    const third = createMemoryStorage({ persistence, online: false });
    await expect(third.load()).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('errors (SPEC 4.4, 4.10)', () => {
  it('reports missing data', async () => {
    await expect(createMemoryStorage().load()).rejects.toMatchObject({ kind: 'notFound' });
  });

  it('reports invalid documents as DataFileError', async () => {
    const docs: MemoryDocuments = createMemoryStorage({ initial: base }).documents();
    const noRevision = createMemoryStorage({
      documents: { ...docs, main: { ...docs.main, revision: 0 } },
    });
    await expect(noRevision.load()).rejects.toBeInstanceOf(DataFileError);
    const badEvents = createMemoryStorage({
      documents: { ...docs, main: { ...docs.main, events: [{ id: 1 }] } },
    });
    await expect(badEvents.load()).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('gives the raw documents with invalid data, only the user’s own settings (SPEC 4.4)', async () => {
    const docs: MemoryDocuments = createMemoryStorage({ initial: base, uid: 'one' }).documents();
    const broken = { ...docs, main: { ...docs.main, events: 'broken' } };
    const storage = createMemoryStorage({
      uid: 'one',
      documents: { ...broken, users: { ...broken.users, two: { settings: {} } } },
    });
    const error: unknown = await storage.load().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataFileError);
    expect((error as DataFileError).raw).toEqual(broken);
  });

  it('is denied when nobody is signed in', async () => {
    const storage = createMemoryStorage({ uid: null, initial: base });
    await expect(storage.load()).rejects.toMatchObject({ kind: 'denied' });
    await expect(storage.seedIfEmpty(() => Promise.resolve(base))).rejects.toMatchObject({
      kind: 'denied',
    });
    await expect(storage.savePersonal(splitSettings(base.settings).personal)).rejects.toMatchObject(
      { kind: 'denied' },
    );
    await expect(storage.save(base)).rejects.toMatchObject({ kind: 'denied' });
  });

  it('simulates failures of loads, saves and personal writes', async () => {
    const storage = createMemoryStorage({ initial: base });
    storage.failLoads('offline');
    await expect(storage.load()).rejects.toEqual(
      new StorageError('offline', 'Simulated load failure'),
    );
    await storage.load();
    storage.failSaves('failed', 2);
    await expect(storage.save(base)).rejects.toMatchObject({ kind: 'failed' });
    await expect(storage.save(base)).rejects.toMatchObject({ kind: 'failed' });
    await storage.save(base);
    storage.failPersonal('offline');
    const personal = splitSettings(base.settings).personal;
    await expect(storage.savePersonal(personal)).rejects.toMatchObject({ kind: 'offline' });
    await storage.savePersonal(personal);
    expect(storage.writes).toEqual({ save: 1, personal: 1, seed: 0 });
  });
});
