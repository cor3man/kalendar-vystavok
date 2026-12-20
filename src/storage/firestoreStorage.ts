// Firestore adapter of the Storage interface (SPEC 4.2–4.4, 6.3). The document mapping, the image
// diff and the transaction plan are pure (firestoreMapping.ts); this file only talks to Firestore.
// Covered by the emulator tests (tests/firebase/firestoreStorage.test.ts), not by unit tests.
import {
  collection,
  doc,
  getDocFromCache,
  getDocFromServer,
  getDocsFromCache,
  getDocsFromServer,
  runTransaction,
  setDoc,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import { defaultPersonalSettings, type PersonalSettings } from '../domain/settings.ts';
import type { DataFile, Id } from '../domain/types.ts';
import { DataFileError, ExternalChangeError, StorageError } from './errors.ts';
import {
  applyWrites,
  diffImages,
  docBytes,
  imageStateOf,
  MAIN_DOC,
  MAX_MAIN_BYTES,
  planSave,
  reassemble,
  revisionOf,
  SAVE_LIMITS,
  toDocs,
  toPersonalDoc,
  type ImageCollection,
  type ImageState,
  type SaveLimits,
} from './firestoreMapping.ts';
import { parseDataValue, type ParseOptions } from './schema.ts';
import type { LoadResult, Storage, StorageInfo } from './Storage.ts';

/** SPEC 4.4: reads again when the revision moved during a load, at most this many times. */
export const MAX_LOAD_ATTEMPTS = 3;

export interface FirestoreStorageDeps {
  db: Firestore;
  /** The signed-in user's uid; null when signed out. */
  uid: () => string | null;
  /** The calendar year, for the personal settings of a user who has none yet. */
  currentYear: () => number;
  parseOptions?: ParseOptions;
  /** Tests use small limits to exercise split saves. */
  limits?: SaveLimits;
  /**
   * False when the browser reports no network (`navigator.onLine`): loads then go to the local
   * cache at once instead of waiting for the server to fail (SPEC 4.6). Default: always online.
   */
  isOnline?: () => boolean;
}

/** Where a load reads from: the server, or the local cache when the server is unreachable. */
interface Source {
  doc: (ref: DocumentReference) => Promise<DocumentSnapshot>;
  docs: (query: Query) => Promise<QuerySnapshot>;
}

const SERVER: Source = { doc: getDocFromServer, docs: getDocsFromServer };
const CACHE: Source = { doc: getDocFromCache, docs: getDocsFromCache };

function codeOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
}

/** Firestore cannot reach the server (or, for a cache read, the document is not cached). */
function isUnavailable(error: unknown): boolean {
  return codeOf(error) === 'unavailable';
}

/** What this window last loaded or saved: the base of the next revision check and image diff. */
interface Known {
  revision: number;
  images: ImageState;
}

/** Firestore's error codes as SPEC 4.10 needs them; anything unexpected is 'failed'. */
export function toStorageError(error: unknown): unknown {
  if (
    error instanceof DataFileError ||
    error instanceof ExternalChangeError ||
    error instanceof StorageError
  ) {
    return error;
  }
  const code = codeOf(error);
  const details = error instanceof Error ? error.message : String(error);
  if (code === 'unavailable') return new StorageError('offline', details, { cause: error });
  if (code === 'permission-denied' || code === 'unauthenticated') {
    return new StorageError('denied', details, { cause: error });
  }
  return new StorageError('failed', details, { cause: error });
}

async function mapErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error: unknown) {
    throw toStorageError(error);
  }
}

function parseSavedAt(savedAt: unknown): number | null {
  if (typeof savedAt !== 'string') return null;
  const ms = Date.parse(savedAt);
  return Number.isNaN(ms) ? null : ms;
}

export function createFirestoreStorage(deps: FirestoreStorageDeps): Storage {
  const { db } = deps;
  const limits = deps.limits ?? SAVE_LIMITS;
  const mainRef = doc(db, MAIN_DOC.collection, MAIN_DOC.id);
  let known: Known | null = null;
  let lastSavedAt: number | null = null;

  const imageRef = (name: ImageCollection, id: Id): DocumentReference => doc(db, name, id);

  function requireUid(): string {
    const uid = deps.uid();
    if (uid === null) throw new StorageError('denied', 'Not signed in');
    return uid;
  }

  async function readCollection(source: Source, name: ImageCollection): Promise<Map<Id, unknown>> {
    const snap = await source.docs(collection(db, name));
    return new Map(snap.docs.map((d) => [d.id, d.data()]));
  }

  /** The image documents as stored now on the server (before an overwrite, SPEC 4.3). */
  async function readImageState(): Promise<ImageState> {
    const [countries, logos] = await Promise.all([
      readCollection(SERVER, 'countries'),
      readCollection(SERVER, 'logos'),
    ]);
    return imageStateOf({ countries, logos });
  }

  /** The user's personal document; from the cache it may be missing, which means defaults. */
  async function readPersonal(source: Source, uid: string): Promise<unknown> {
    try {
      return (await source.doc(doc(db, 'users', uid))).data();
    } catch (error: unknown) {
      if (source === CACHE && isUnavailable(error)) return undefined;
      throw error;
    }
  }

  async function loadFrom(source: Source, uid: string): Promise<LoadResult> {
    const fromCache = source === CACHE;
    for (let attempt = 1; attempt <= MAX_LOAD_ATTEMPTS; attempt++) {
      const first = await source.doc(mainRef);
      if (!first.exists()) throw new DataFileError('notFound');
      const [countries, logos, personal] = await Promise.all([
        readCollection(source, 'countries'),
        readCollection(source, 'logos'),
        readPersonal(source, uid),
      ]);
      // The cache cannot change under a read; only the server needs the second look.
      const again = fromCache ? first : await source.doc(mainRef);
      const main = first.data();
      if (!again.exists() || revisionOf(again.data()) !== revisionOf(main)) continue;

      const stored = { main, countries, logos, personal };
      const raw = {
        main,
        countries: Object.fromEntries(countries),
        logos: Object.fromEntries(logos),
        users: personal === undefined ? {} : { [uid]: personal },
      };
      const reassembled = reassemble(stored, defaultPersonalSettings(deps.currentYear()));
      if (reassembled.kind === 'invalid') {
        throw new DataFileError('invalid', reassembled.issues, raw);
      }
      const parsed = parseDataValue(reassembled.raw, deps.parseOptions);
      if (parsed.kind === 'invalid') throw new DataFileError('invalid', parsed.issues, raw);

      known = { revision: reassembled.revision, images: imageStateOf({ countries, logos }) };
      lastSavedAt = parseSavedAt(main.savedAt);
      return parsed.kind === 'newer'
        ? { data: parsed.data, readOnly: 'newerVersion', migratedFrom: null, fromCache }
        : { data: parsed.data, readOnly: null, migratedFrom: parsed.migratedFrom, fromCache };
    }
    throw new StorageError(
      'failed',
      `The data changed during every one of ${String(MAX_LOAD_ATTEMPTS)} loads`,
    );
  }

  /** SPEC 4.4, 4.6: the server first; the local cache when the server cannot be reached. */
  async function load(): Promise<LoadResult> {
    const uid = requireUid();
    if (deps.isOnline?.() !== false) {
      try {
        return await loadFrom(SERVER, uid);
      } catch (error: unknown) {
        if (!isUnavailable(error)) throw error;
      }
    }
    try {
      return await loadFrom(CACHE, uid);
    } catch (error: unknown) {
      // Nothing cached: there is no data to show without a connection (SPEC 4.6).
      if (isUnavailable(error)) {
        throw new StorageError('offline', 'No connection and no cached data', { cause: error });
      }
      throw error;
    }
  }

  async function checkConnection(): Promise<boolean> {
    requireUid();
    try {
      await getDocFromServer(mainRef);
      return true;
    } catch (error: unknown) {
      if (isUnavailable(error)) return false;
      throw error;
    }
  }

  async function save(data: DataFile, options: { force?: boolean } = {}): Promise<void> {
    const force = options.force === true;
    requireUid();
    const docs = toDocs(data);
    const mainBytes = docBytes(docs.main);
    if (mainBytes > MAX_MAIN_BYTES) {
      throw new StorageError('tooLarge', `Main document ${String(mainBytes)} bytes`);
    }
    // A forced save may come before any successful load: an imported file written over invalid
    // data (SPEC 4.4). It never trusts what this window knows about the image documents.
    let base: Known;
    if (force) base = { revision: known?.revision ?? 0, images: await readImageState() };
    else if (known === null) throw new StorageError('failed', 'Save before the data was loaded');
    else base = known;
    const parts = planSave(diffImages(base.images, docs), mainBytes, limits);

    for (const [i, part] of parts.entries()) {
      const last = i === parts.length - 1;
      const expected = base.revision;
      const next = await runTransaction(db, async (tx) => {
        const snap = await tx.get(mainRef);
        const current = snap.exists() ? revisionOf(snap.data()) : null;
        if (!force && current !== expected) throw new ExternalChangeError();
        const revision = (force ? (current ?? 0) : expected) + 1;
        for (const w of part) {
          if (w.kind === 'set') tx.set(imageRef(w.collection, w.id), w.doc);
          else tx.delete(imageRef(w.collection, w.id));
        }
        if (last) tx.set(mainRef, { ...docs.main, revision });
        else tx.set(mainRef, { revision }, { merge: true });
        return revision;
      });
      // Committed: later parts and the next save build on it, even if a later part fails.
      base = { revision: next, images: applyWrites(base.images, part) };
      known = base;
    }
    lastSavedAt = parseSavedAt(data.savedAt);
  }

  async function seedIfEmpty(build: () => Promise<DataFile>): Promise<'seeded' | 'exists'> {
    requireUid();
    // Without a network there is nothing to seed; the load then reads the cache (SPEC 4.6).
    if (deps.isOnline?.() === false) throw new StorageError('offline', 'The browser is offline');
    if ((await getDocFromServer(mainRef)).exists()) return 'exists';
    const data = await build();
    const docs = toDocs(data);
    const created = await runTransaction(db, async (tx) => {
      if ((await tx.get(mainRef)).exists()) return false;
      for (const [id, country] of docs.countries) tx.set(imageRef('countries', id), country);
      for (const [id, logo] of docs.logos) tx.set(imageRef('logos', id), logo);
      tx.set(mainRef, { ...docs.main, revision: 1 });
      return true;
    });
    if (!created) return 'exists';
    known = { revision: 1, images: imageStateOf(docs) };
    lastSavedAt = parseSavedAt(data.savedAt);
    return 'seeded';
  }

  async function savePersonal(settings: PersonalSettings): Promise<void> {
    await setDoc(doc(db, 'users', requireUid()), toPersonalDoc(settings));
  }

  return {
    load: () => mapErrors(load),
    save: (data, options) => mapErrors(() => save(data, options)),
    checkConnection: () => mapErrors(checkConnection),
    seedIfEmpty: (build) => mapErrors(() => seedIfEmpty(build)),
    savePersonal: (settings) => mapErrors(() => savePersonal(settings)),
    info: (): StorageInfo => ({ lastSavedAt, revision: known?.revision ?? null }),
  };
}
