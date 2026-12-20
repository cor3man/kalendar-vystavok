// Firestore adapter on the emulator (SPEC 4.2–4.4, 7.2), with the real security rules: every
// client is a signed-in member, as in the app.
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  disableNetwork,
  enableNetwork,
  initializeFirestore,
  memoryLocalCache,
  memoryLruGarbageCollector,
  setLogLevel,
  terminate,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  defaultPersonalSettings,
  splitSettings,
  type PersonalSettings,
} from '../../src/domain/settings.ts';
import type { DataFile, ImageData } from '../../src/domain/types.ts';
import { DataFileError, ExternalChangeError, StorageError } from '../../src/storage/errors.ts';
import { createFirestoreStorage } from '../../src/storage/firestoreStorage.ts';
import type { SaveLimits } from '../../src/storage/firestoreMapping.ts';
import { buildSeed } from '../../src/storage/seed.ts';
import type { Storage } from '../../src/storage/Storage.ts';
import v1File from '../fixtures/v1-minimal.json' with { type: 'json' };
import v2File from '../fixtures/v2-minimal.json' with { type: 'json' };
import { olderDocs } from '../unit/helpers/olderDocs.ts';
import { assertEmulatorEnv, TEST_PROJECT_ID } from './emulatorEnv.ts';

const YEAR = 2030;
const LOGO: ImageData = { dataUrl: 'data:image/png;base64,AAAA', width: 60, height: 30 };
const MEMBERS = { alice: 'alice@example.com', bob: 'bob@example.com' } as const;

let env: RulesTestEnvironment;
let emulator: { host: string; port: number };
/** Apps with a keeping local cache, deleted after each test. */
const cachedApps: FirebaseApp[] = [];

beforeAll(async () => {
  // Offline and denied requests are expected here; the SDK would log each one.
  setLogLevel('silent');
  emulator = assertEmulatorEnv();
  const { host, port } = emulator;
  env = await initializeTestEnvironment({
    projectId: TEST_PROJECT_ID,
    firestore: { host, port, rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

afterEach(async () => {
  for (const app of cachedApps.splice(0)) await deleteApp(app);
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const email of Object.values(MEMBERS))
      await ctx.firestore().doc(`allowlist/${email}`).set({});
  });
});

function google(email: string): TokenOptions {
  return { email, email_verified: true, firebase: { sign_in_provider: 'google.com' } };
}

/** A Firestore client signed in as `uid`. */
function dbAs(uid: string, email: string): Firestore {
  // rules-unit-testing returns the compat instance; the modular API accepts it (it unwraps it).
  return env.authenticatedContext(uid, google(email)).firestore() as unknown as Firestore;
}

/**
 * A client whose local cache keeps documents after a read (LRU), like the app's persistent cache
 * (SPEC 4.6). rules-unit-testing clients drop documents nobody listens to.
 */
function cachedDbAs(uid: keyof typeof MEMBERS): Firestore {
  const app = initializeApp(
    { projectId: TEST_PROJECT_ID, apiKey: 'demo-api-key' },
    `cached-${uid}-${String(cachedApps.length)}`,
  );
  cachedApps.push(app);
  const db = initializeFirestore(app, {
    localCache: memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() }),
  });
  connectFirestoreEmulator(db, emulator.host, emulator.port, {
    mockUserToken: { user_id: uid, ...google(MEMBERS[uid]) },
  });
  return db;
}

function client(uid: keyof typeof MEMBERS, options: { limits?: SaveLimits; db?: Firestore } = {}) {
  const db = options.db ?? dbAs(uid, MEMBERS[uid]);
  const storage = createFirestoreStorage({
    db,
    uid: () => uid,
    currentYear: () => YEAR,
    ...(options.limits === undefined ? {} : { limits: options.limits }),
  });
  return { db, storage };
}

function sample(): DataFile {
  const seed = buildSeed({
    currentYear: 2027,
    appVersion: '2.0.0',
    savedAt: '2027-01-02T03:04:05.000Z',
  });
  return {
    ...seed,
    exhibitions: seed.exhibitions.map((x, i) => (i === 0 ? { ...x, logo: LOGO } : x)),
    settings: { ...seed.settings, weekendTint: 'pink' },
  };
}

/** What another user loads: the same data with their own (default) personal settings. */
function withDefaultPersonal(data: DataFile): DataFile {
  return {
    ...data,
    settings: { ...defaultPersonalSettings(YEAR), ...splitSettings(data.settings).shared },
  };
}

/** A country no exhibition or event refers to, so it can be removed. */
function unusedCountry(data: DataFile): string {
  const used = new Set([
    ...data.exhibitions.map((x) => x.defaultCountryId),
    ...data.events.map((e) => e.countryId),
  ]);
  const country = data.countries.find((c) => !used.has(c.id));
  if (country === undefined) throw new Error('every seed country is in use');
  return country.id;
}

async function seeded(storage: Storage, data = sample()): Promise<DataFile> {
  expect(await storage.seedIfEmpty(() => Promise.resolve(data))).toBe('seeded');
  return data;
}

async function raw(path: string): Promise<Record<string, unknown> | undefined> {
  let data: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (ctx) => {
    data = (await ctx.firestore().doc(path).get()).data();
  });
  return data;
}

async function ids(collectionName: string): Promise<string[]> {
  let result: string[] = [];
  await env.withSecurityRulesDisabled(async (ctx) => {
    result = (await ctx.firestore().collection(collectionName).get()).docs.map((d) => d.id).sort();
  });
  return result;
}

describe('seed (SPEC 4.2)', () => {
  it('is written exactly once when two users sign in at once', async () => {
    const a = client('alice').storage;
    const b = client('bob').storage;
    const results = await Promise.all([
      a.seedIfEmpty(() => Promise.resolve(sample())),
      b.seedIfEmpty(() => Promise.resolve(sample())),
    ]);
    expect(results.sort()).toEqual(['exists', 'seeded']);
    expect((await raw('data/main'))?.revision).toBe(1);
  });

  it('does not build the seed when the data exists', async () => {
    await seeded(client('alice').storage);
    let built = false;
    const result = await client('bob').storage.seedIfEmpty(() => {
      built = true;
      return Promise.resolve(sample());
    });
    expect(result).toBe('exists');
    expect(built).toBe(false);
  });
});

describe('load and save (SPEC 4.3, 4.4)', () => {
  it('round-trips the data with flags and logos', async () => {
    const data = await seeded(client('alice').storage);
    const loaded = await client('bob').storage.load();
    expect(loaded).toEqual({
      data: withDefaultPersonal(data),
      readOnly: null,
      migratedFrom: null,
      fromCache: false,
    });
  });

  it('writes only the changed image documents and deletes removed ones', async () => {
    const a = client('alice').storage;
    const data = await seeded(a);
    const [first, second] = data.exhibitions;
    if (first === undefined || second === undefined) throw new Error('seed too small');
    const unused = unusedCountry(data);
    const next: DataFile = {
      ...data,
      savedAt: '2027-02-01T00:00:00.000Z',
      countries: data.countries.filter((c) => c.id !== unused),
      exhibitions: [
        { ...first, logo: null },
        { ...second, logo: LOGO },
        ...data.exhibitions.slice(2),
      ],
    };
    await a.save(next);
    expect(await ids('logos')).toEqual([second.id]);
    expect(await ids('countries')).not.toContain(unused);
    expect(a.info()).toEqual({ revision: 2, lastSavedAt: Date.parse(next.savedAt) });
    expect((await client('bob').storage.load()).data).toEqual(withDefaultPersonal(next));
  });

  it('deletes orphan documents with the next save', async () => {
    const a = client('alice').storage;
    const data = await seeded(a);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('logos/no-such-exhibition').set({ logo: LOGO });
      await ctx.firestore().doc('countries/stale').set({ name: 'Старая', flag: null });
    });
    await a.load();
    await a.save(data);
    expect(await ids('logos')).not.toContain('no-such-exhibition');
    expect(await ids('countries')).not.toContain('stale');
  });

  it('splits a large save into several transactions, each raising the revision', async () => {
    const a = client('alice', { limits: { maxWrites: 4, maxBytes: 8 * 1024 * 1024 } }).storage;
    const data = await seeded(client('alice').storage);
    await a.load();
    const next = { ...data, exhibitions: data.exhibitions.map((x) => ({ ...x, logo: LOGO })) };
    await a.save(next);
    const parts = Math.ceil((next.exhibitions.length - 1) / 3);
    expect(a.info().revision).toBe(1 + parts);
    expect((await raw('data/main'))?.revision).toBe(1 + parts);
    expect((await client('bob').storage.load()).data).toEqual(withDefaultPersonal(next));
  });

  it('refuses a main document larger than the limit (SPEC 4.2)', async () => {
    const a = client('alice').storage;
    const data = await seeded(a);
    const huge = {
      ...data,
      events: data.events.map((e, i) => (i === 0 ? { ...e, note: 'x'.repeat(950_000) } : e)),
    };
    await expect(a.save(huge)).rejects.toMatchObject({ kind: 'tooLarge' });
    expect((await raw('data/main'))?.revision).toBe(1);
  });
});

describe('older schema versions (SPEC 4.5)', () => {
  /** Writes `data/main` and the countries as the app of that version stored them. */
  async function storeOlder(file: Record<string, unknown>) {
    const docs = olderDocs(file);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc('data/main').set(docs.main);
      for (const [id, doc] of Object.entries(docs.countries))
        await db.doc(`countries/${id}`).set(doc);
    });
  }

  it.each([
    ['v1', v1File, 1],
    ['v2', v2File, 2],
  ] as const)(
    'loads a %s main document migrated, and saves it back with the revision check',
    async (_, file, version) => {
      await storeOlder(file);
      const alice = client('alice').storage;
      const loaded = await alice.load();
      expect(loaded.migratedFrom).toBe(version);
      expect(loaded.readOnly).toBeNull();
      expect(loaded.data.schemaVersion).toBe(3);
      expect(loaded.data.events).toEqual((file as { events: unknown }).events);
      expect(loaded.data.directions).toEqual([]);
      // v1 data keeps the pink tint it was printed with (SPEC 4.5); v2 keeps its own.
      expect(loaded.data.settings.weekendTint).toBe(
        (file as { settings: { weekendTint?: string } }).settings.weekendTint ?? 'pink',
      );

      // Another user saved in between: the save-back is refused, never written blindly.
      const bob = client('bob').storage;
      await bob.save((await bob.load()).data);
      await expect(alice.save(loaded.data)).rejects.toBeInstanceOf(ExternalChangeError);

      const again = await alice.load();
      expect(again.migratedFrom).toBeNull();
      expect(await raw('data/main')).toMatchObject({ schemaVersion: 3, revision: 2 });
    },
  );
});

describe('conflicts (SPEC 4.3)', () => {
  it('detects another user’s save, and force overwrites it', async () => {
    const a = client('alice').storage;
    const b = client('bob').storage;
    const data = await seeded(a);
    await b.load();
    await a.save({ ...data, holidays: [] });
    const mine = { ...data, events: data.events.slice(1) };
    await expect(b.save(mine)).rejects.toBeInstanceOf(ExternalChangeError);
    await b.save(mine, { force: true });
    expect(b.info().revision).toBe(3);
    expect((await client('alice').storage.load()).data.events).toEqual(mine.events);
    // Alice's window now conflicts in turn.
    await expect(a.save(data)).rejects.toBeInstanceOf(ExternalChangeError);
  });

  it('an overwrite also restores image documents another user changed', async () => {
    const a = client('alice').storage;
    const b = client('bob').storage;
    const data = await seeded(a);
    await b.load();
    const renamed = {
      ...data,
      countries: data.countries.map((c) => ({ ...c, name: `${c.name}!` })),
    };
    await a.save(renamed);
    await b.save(data, { force: true });
    const loaded = await client('alice').storage.load();
    expect(loaded.data.countries).toEqual(data.countries);
  });
});

describe('personal settings (SPEC 4.2, 4.3)', () => {
  it('are kept per user, without a revision and never in conflict', async () => {
    const a = client('alice').storage;
    const b = client('bob').storage;
    await seeded(a);
    await b.load();
    const alice: PersonalSettings = { ...defaultPersonalSettings(2027), lastFormat: 'h1' };
    const bob: PersonalSettings = { ...defaultPersonalSettings(2029), recentColors: ['#ABCDEF'] };
    await a.savePersonal(alice);
    await b.savePersonal(bob);
    await a.savePersonal({ ...alice, lastYear: 2028 });
    expect((await raw('data/main'))?.revision).toBe(1);
    expect(splitSettings((await client('alice').storage.load()).data.settings).personal).toEqual({
      ...alice,
      lastYear: 2028,
    });
    expect(splitSettings((await client('bob').storage.load()).data.settings).personal).toEqual(bob);
  });

  it('are read field by field: an invalid field gets its default, the others stay (SPEC 4.4)', async () => {
    await seeded(client('alice').storage);
    const stored = {
      ...defaultPersonalSettings(2027),
      lastFormat: 'h1',
      selectionMode: 'drag',
      startup: 'sometimes',
      layers: { directionIds: [], groupIds: 'g1', cities: ['Минск'] },
    };
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('users/alice').set({ settings: stored });
    });
    const { data } = await client('alice').storage.load();
    expect(splitSettings(data.settings).personal).toEqual({
      ...defaultPersonalSettings(2027),
      lastFormat: 'h1',
      selectionMode: 'drag',
      startup: 'last',
      layers: { directionIds: [], groupIds: [], cities: ['Минск'] },
    });
  });
});

describe('errors (SPEC 4.4, 4.10)', () => {
  it('reports missing data', async () => {
    await expect(client('alice').storage.load()).rejects.toMatchObject({ kind: 'notFound' });
  });

  it('reports an invalid main document as DataFileError', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('data/main').set({ revision: 1, countryOrder: [], app: 'other' });
    });
    const error: unknown = await client('alice')
      .storage.load()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataFileError);
    expect((error as DataFileError).kind).toBe('invalid');
  });

  it('is denied for an account that is not on the allowlist, and when signed out', async () => {
    await seeded(client('alice').storage);
    const stranger = createFirestoreStorage({
      db: dbAs('eve', 'eve@example.com'),
      uid: () => 'eve',
      currentYear: () => YEAR,
    });
    await expect(stranger.load()).rejects.toMatchObject({ kind: 'denied' });
    const signedOut = createFirestoreStorage({
      db: dbAs('alice', MEMBERS.alice),
      uid: () => null,
      currentYear: () => YEAR,
    });
    await expect(signedOut.load()).rejects.toMatchObject({ kind: 'denied' });
  });

  // Only reads honour disableNetwork(); transactions talk to the backend directly. A save without
  // a connection fails with the same 'unavailable' code (mapping: tests/unit/storage).
  it('reports offline for a load without a connection and with nothing cached', async () => {
    await seeded(client('alice').storage);
    const offline = client('bob');
    await disableNetwork(offline.db);
    const error: unknown = await offline.storage.load().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StorageError);
    expect((error as StorageError).kind).toBe('offline');
  });

  it('gives the raw documents with invalid data (SPEC 4.4)', async () => {
    await seeded(client('alice').storage);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('data/main').update({ events: 'broken' });
    });
    const error: unknown = await client('alice')
      .storage.load()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataFileError);
    const raw = (error as DataFileError).raw as {
      main: { events: unknown };
      countries: Record<string, unknown>;
      users: Record<string, unknown>;
    };
    expect(raw.main.events).toBe('broken');
    expect(Object.keys(raw.countries).length).toBeGreaterThan(0);
    expect(raw.users).toEqual({});
  });
});

describe('offline (SPEC 4.6)', () => {
  it('loads the local cache when the server cannot be reached', async () => {
    const data = await seeded(client('alice').storage);
    const db = cachedDbAs('bob');
    const storage = createFirestoreStorage({ db, uid: () => 'bob', currentYear: () => YEAR });
    expect((await storage.load()).fromCache).toBe(false);
    expect(await storage.checkConnection()).toBe(true);

    await disableNetwork(db);
    expect(await storage.checkConnection()).toBe(false);
    const cached = await storage.load();
    expect(cached.fromCache).toBe(true);
    expect(cached.data).toEqual(withDefaultPersonal(data));
    await enableNetwork(db);
    expect(await storage.checkConnection()).toBe(true);
  });

  it('reads the cache at once when the browser reports no network', async () => {
    await seeded(client('alice').storage);
    const db = cachedDbAs('bob');
    let online = true;
    const storage = createFirestoreStorage({
      db,
      uid: () => 'bob',
      currentYear: () => YEAR,
      isOnline: () => online,
    });
    await storage.load();
    await client('alice').storage.load();
    online = false;
    expect((await storage.load()).fromCache).toBe(true);
    await terminate(db);
  });

  it('saves changes made before the connection was lost once it is back', async () => {
    const data = await seeded(client('alice').storage);
    const db = cachedDbAs('alice');
    const storage = createFirestoreStorage({ db, uid: () => 'alice', currentYear: () => YEAR });
    await storage.load();
    await disableNetwork(db);
    expect((await storage.load()).fromCache).toBe(true);
    await enableNetwork(db);
    await storage.save({ ...data, events: [] });
    expect((await raw('data/main'))?.revision).toBe(2);
  });
});

describe('forced save before a load (SPEC 4.4)', () => {
  it('writes an imported file over invalid data and its images', async () => {
    const before = await seeded(client('alice').storage);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('data/main').update({ events: 'broken', revision: 5 });
    });
    const { storage } = client('alice');
    await expect(storage.load()).rejects.toMatchObject({ kind: 'invalid' });
    const removed = unusedCountry(before);
    const imported = { ...before, countries: before.countries.filter((c) => c.id !== removed) };
    await expect(storage.save(imported)).rejects.toMatchObject({ kind: 'failed' });
    await storage.save(imported, { force: true });
    expect((await raw('data/main'))?.revision).toBe(6);
    expect(await ids('countries')).not.toContain(removed);
    expect((await storage.load()).data.countries).toEqual(imported.countries);
  });
});
