// In-memory Storage for unit tests, e2e tests (test flag) and demos (SPEC 6.3, 7.2). It keeps the
// same documents as Firestore (data/main with its revision, countries, logos, users/{uid}) and
// reuses the pure mapping and the schema pipeline, so the settings split, migrations, newer and
// invalid data behave as with the real adapter. It also simulates other users' saves, failures and
// being offline, with a local cache of what was last loaded or written (SPEC 4.6).
import {
  defaultPersonalSettings,
  splitSettings,
  type PersonalSettings,
} from '../domain/settings.ts';
import type { DataFile, Id } from '../domain/types.ts';
import {
  DataFileError,
  ExternalChangeError,
  StorageError,
  type StorageErrorKind,
} from './errors.ts';
import {
  docBytes,
  MAX_MAIN_BYTES,
  reassemble,
  revisionOf,
  toDocs,
  toPersonalDoc,
} from './firestoreMapping.ts';
import { parseDataValue, type ParseOptions, type ParseResult } from './schema.ts';
import type { LoadResult, Storage, StorageInfo } from './Storage.ts';

/** All documents, as plain JSON values (what Firestore would hold). */
export interface MemoryDocuments {
  /** `data/main` including `revision`; null when the database is empty. */
  main: Record<string, unknown> | null;
  countries: Record<Id, unknown>;
  logos: Record<Id, unknown>;
  /** `users/{uid}` documents. */
  users: Record<string, unknown>;
}

/** Where a persisted instance keeps its documents between page loads (e2e reloads). */
export interface MemoryPersistence {
  read(): string | null;
  write(text: string): void;
}

export interface MemoryStorageOptions {
  /** The signed-in user; null simulates nobody signed in. Default 'test-user'. */
  uid?: string | null;
  /** The calendar year for the personal defaults of a user without settings. */
  currentYear?: () => number;
  /**
   * Existing data: written as revision 1, with its personal settings as this user's document,
   * as if the user had worked with it before.
   */
  initial?: DataFile;
  /** Raw documents to start from (e.g. invalid data); wins over `initial`. */
  documents?: MemoryDocuments;
  persistence?: MemoryPersistence;
  parseOptions?: ParseOptions;
  /** Start offline (SPEC 4.6). Default online. */
  online?: boolean;
}

export interface WriteCounts {
  save: number;
  personal: number;
  seed: number;
}

export interface MemoryStorage extends Storage {
  /** A copy of all documents, for assertions. */
  documents(): MemoryDocuments;
  /** Replaces all documents, e.g. with invalid data. */
  setDocuments(documents: MemoryDocuments): void;
  /**
   * Another user or window saves: `change` is applied to the stored data (with default personal
   * settings) and the revision goes up. Without `change` only the revision goes up.
   */
  externalSave(change?: (data: DataFile) => DataFile): void;
  /** The next `count` saves of the data fail with `kind`. */
  failSaves(kind: StorageErrorKind, count?: number): void;
  /** The next `count` personal-settings writes fail with `kind`. */
  failPersonal(kind: StorageErrorKind, count?: number): void;
  /** The next `count` loads (and seed checks) fail with `kind`. */
  failLoads(kind: StorageErrorKind, count?: number): void;
  /**
   * Offline (false): loads read the local cache (what this storage last loaded or wrote), writes
   * fail with `offline` and `checkConnection` answers false (SPEC 4.6).
   */
  setOnline(online: boolean): void;
  /** Forgets the local cache, as signing out does (SPEC 4.6). */
  clearCache(): void;
  /** The signed-in user (the memory session sets it); null: nobody. */
  setUid(uid: string | null): void;
  /** Simulates the security rules denying the signed-in account (SPEC 4.8). */
  setDenied(denied: boolean): void;
  /** Successful writes so far. */
  readonly writes: Readonly<WriteCounts>;
}

const clone = <T>(value: T): T => structuredClone(value);

function emptyDocuments(): MemoryDocuments {
  return { main: null, countries: {}, logos: {}, users: {} };
}

function docsOf(data: DataFile, revision: number): Omit<MemoryDocuments, 'users'> {
  const docs = toDocs(data);
  return {
    main: clone({ ...docs.main, revision }),
    countries: clone(Object.fromEntries(docs.countries)),
    logos: clone(Object.fromEntries(docs.logos)),
  };
}

function parseSavedAt(savedAt: unknown): number | null {
  if (typeof savedAt !== 'string') return null;
  const ms = Date.parse(savedAt);
  return Number.isNaN(ms) ? null : ms;
}

/** What the persistence holds: the documents and this browser's local cache. */
interface Persisted {
  documents: MemoryDocuments;
  cache: MemoryDocuments | null;
}

function isPersisted(value: unknown): value is Persisted {
  return (
    typeof value === 'object' &&
    value !== null &&
    'documents' in value &&
    isDocuments(value.documents) &&
    'cache' in value
  );
}

function isDocuments(value: unknown): value is MemoryDocuments {
  return (
    typeof value === 'object' &&
    value !== null &&
    'main' in value &&
    'countries' in value &&
    'logos' in value &&
    'users' in value
  );
}

export function createMemoryStorage(options: MemoryStorageOptions = {}): MemoryStorage {
  let uid = options.uid === undefined ? 'test-user' : options.uid;
  let denied = false;
  const currentYear = options.currentYear ?? (() => new Date().getFullYear());
  const { persistence } = options;

  function readPersisted(): Persisted | null {
    const stored = persistence?.read();
    if (stored === null || stored === undefined) return null;
    const parsed: unknown = JSON.parse(stored);
    return isPersisted(parsed) ? parsed : null;
  }

  function initialDocuments(): MemoryDocuments {
    if (options.documents !== undefined) return clone(options.documents);
    const persisted = readPersisted();
    if (persisted !== null) return persisted.documents;
    if (options.initial === undefined) return emptyDocuments();
    const users: Record<string, unknown> = {};
    if (uid !== null)
      users[uid] = clone(toPersonalDoc(splitSettings(options.initial.settings).personal));
    return { ...docsOf(options.initial, 1), users };
  }

  let docs = initialDocuments();
  /** This browser's local cache: the documents as last loaded or written here (SPEC 4.6). */
  let cache: MemoryDocuments | null = readPersisted()?.cache ?? null;
  let online = options.online ?? true;
  let knownRevision: number | null = null;
  let lastSavedAt: number | null = null;
  const writes: WriteCounts = { save: 0, personal: 0, seed: 0 };
  const failures: Record<'save' | 'personal' | 'load', { kind: StorageErrorKind; count: number }> =
    {
      save: { kind: 'failed', count: 0 },
      personal: { kind: 'failed', count: 0 },
      load: { kind: 'failed', count: 0 },
    };

  function persist() {
    const persisted: Persisted = { documents: docs, cache };
    persistence?.write(JSON.stringify(persisted));
  }

  /** Keeps what this browser has just read or written, for loads while offline. */
  function remember() {
    cache = clone(docs);
  }

  function requireOnline() {
    if (!online) throw new StorageError('offline', 'Simulated: no connection');
  }
  persist();

  function maybeFail(op: keyof typeof failures) {
    const f = failures[op];
    if (f.count > 0) {
      f.count--;
      throw new StorageError(f.kind, `Simulated ${op} failure`);
    }
  }

  function requireUid(): string {
    if (uid === null) throw new StorageError('denied', 'Not signed in');
    if (denied) throw new StorageError('denied', 'Simulated: not on the allowlist');
    return uid;
  }

  function parseStored(personal: unknown, from: MemoryDocuments = docs): ParseResult {
    if (from.main === null) throw new DataFileError('notFound');
    const reassembled = reassemble(
      {
        main: from.main,
        countries: new Map(Object.entries(from.countries)),
        logos: new Map(Object.entries(from.logos)),
        personal,
      },
      defaultPersonalSettings(currentYear()),
    );
    if (reassembled.kind === 'invalid') return reassembled;
    return parseDataValue(clone(reassembled.raw), options.parseOptions);
  }

  function load(): Promise<LoadResult> {
    const id = requireUid();
    maybeFail('load');
    const fromCache = !online;
    const from = fromCache ? cache : docs;
    if (from === null) throw new StorageError('offline', 'Simulated: no connection, no cache');
    const parsed = parseStored(from.users[id], from);
    if (parsed.kind === 'invalid') {
      const users = from.users[id] === undefined ? {} : { [id]: from.users[id] };
      throw new DataFileError('invalid', parsed.issues, clone({ ...from, users }));
    }
    knownRevision = revisionOf(from.main);
    lastSavedAt = parseSavedAt(from.main?.savedAt);
    if (!fromCache) {
      remember();
      persist();
    }
    return Promise.resolve(
      parsed.kind === 'newer'
        ? { data: parsed.data, readOnly: 'newerVersion', migratedFrom: null, fromCache }
        : { data: parsed.data, readOnly: null, migratedFrom: parsed.migratedFrom, fromCache },
    );
  }

  function checkConnection(): Promise<boolean> {
    requireUid();
    return Promise.resolve(online);
  }

  function save(data: DataFile, saveOptions: { force?: boolean } = {}): Promise<void> {
    requireUid();
    const force = saveOptions.force === true;
    const mainBytes = docBytes(toDocs(data).main);
    if (mainBytes > MAX_MAIN_BYTES) {
      throw new StorageError('tooLarge', `Main document ${String(mainBytes)} bytes`);
    }
    // A forced save may come before a load: an import written over invalid data (SPEC 4.4).
    if (knownRevision === null && !force) {
      throw new StorageError('failed', 'Save before the data was loaded');
    }
    requireOnline();
    maybeFail('save');
    const current = docs.main === null ? null : revisionOf(docs.main);
    if (!force && current !== knownRevision) throw new ExternalChangeError();
    const revision = (force ? (current ?? 0) : (knownRevision ?? 0)) + 1;
    docs = { ...docsOf(data, revision), users: docs.users };
    knownRevision = revision;
    lastSavedAt = parseSavedAt(data.savedAt);
    writes.save++;
    remember();
    persist();
    return Promise.resolve();
  }

  async function seedIfEmpty(build: () => Promise<DataFile>): Promise<'seeded' | 'exists'> {
    requireUid();
    requireOnline();
    maybeFail('load');
    // A function, not a narrowed field: another client may seed while the seed is built.
    const exists = () => docs.main !== null;
    if (exists()) return 'exists';
    const data = await build();
    if (exists()) return 'exists';
    docs = { ...docsOf(data, 1), users: docs.users };
    knownRevision = 1;
    lastSavedAt = parseSavedAt(data.savedAt);
    writes.seed++;
    remember();
    persist();
    return 'seeded';
  }

  function savePersonal(settings: PersonalSettings): Promise<void> {
    const id = requireUid();
    requireOnline();
    maybeFail('personal');
    docs = { ...docs, users: { ...docs.users, [id]: clone(toPersonalDoc(settings)) } };
    writes.personal++;
    if (cache !== null) cache = { ...cache, users: clone(docs.users) };
    persist();
    return Promise.resolve();
  }

  /** Runs `op` as a promise, so synchronous throws become rejections like the real adapter. */
  function async<T>(op: () => Promise<T>): Promise<T> {
    try {
      return op();
    } catch (error: unknown) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  return {
    load: () => async(load),
    save: (data, saveOptions) => async(() => save(data, saveOptions)),
    checkConnection: () => async(checkConnection),
    seedIfEmpty: (build) => async(() => seedIfEmpty(build)),
    savePersonal: (settings) => async(() => savePersonal(settings)),
    info: (): StorageInfo => ({ lastSavedAt, revision: knownRevision }),
    documents: () => clone(docs),
    setDocuments(next) {
      docs = clone(next);
      persist();
    },
    externalSave(change) {
      if (docs.main === null) throw new Error('externalSave on an empty database');
      const revision = (revisionOf(docs.main) ?? 0) + 1;
      if (change === undefined) {
        docs = { ...docs, main: { ...docs.main, revision } };
      } else {
        const parsed = parseStored(undefined);
        if (parsed.kind === 'invalid') throw new Error('externalSave on invalid data');
        docs = { ...docsOf(change(parsed.data), revision), users: docs.users };
      }
      persist();
    },
    failSaves(kind, count = 1) {
      failures.save = { kind, count };
    },
    failPersonal(kind, count = 1) {
      failures.personal = { kind, count };
    },
    failLoads(kind, count = 1) {
      failures.load = { kind, count };
    },
    setOnline(value) {
      online = value;
    },
    setUid(next) {
      uid = next;
    },
    setDenied(next) {
      denied = next;
    },
    clearCache() {
      cache = null;
      persist();
    },
    writes,
  };
}
