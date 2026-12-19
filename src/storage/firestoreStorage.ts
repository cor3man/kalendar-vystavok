// Firestore adapter of the Storage interface (SPEC 4.2–4.4, 6.3). The document mapping, the image
// diff and the transaction plan are pure (firestoreMapping.ts); this file only talks to Firestore.
// Covered by the emulator tests (tests/firebase/firestoreStorage.test.ts), not by unit tests.
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  setDoc,
  type DocumentReference,
  type Firestore,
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
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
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

  async function readCollection(name: ImageCollection): Promise<Map<Id, unknown>> {
    const snap = await getDocs(collection(db, name));
    return new Map(snap.docs.map((d) => [d.id, d.data()]));
  }

  /** The image documents as stored now (before an overwrite, SPEC 4.3). */
  async function readImageState(): Promise<ImageState> {
    const [countries, logos] = await Promise.all([
      readCollection('countries'),
      readCollection('logos'),
    ]);
    return imageStateOf({ countries, logos });
  }

  async function load(): Promise<LoadResult> {
    const uid = requireUid();
    for (let attempt = 1; attempt <= MAX_LOAD_ATTEMPTS; attempt++) {
      const first = await getDoc(mainRef);
      if (!first.exists()) throw new DataFileError('notFound');
      const [countries, logos, personal] = await Promise.all([
        readCollection('countries'),
        readCollection('logos'),
        getDoc(doc(db, 'users', uid)),
      ]);
      const again = await getDoc(mainRef);
      const main = first.data();
      if (!again.exists() || revisionOf(again.data()) !== revisionOf(main)) continue;

      const stored = { main, countries, logos, personal: personal.data() };
      const reassembled = reassemble(stored, defaultPersonalSettings(deps.currentYear()));
      if (reassembled.kind === 'invalid') throw new DataFileError('invalid', reassembled.issues);
      const parsed = parseDataValue(reassembled.raw, deps.parseOptions);
      if (parsed.kind === 'invalid') throw new DataFileError('invalid', parsed.issues);

      known = { revision: reassembled.revision, images: imageStateOf({ countries, logos }) };
      lastSavedAt = parseSavedAt(main.savedAt);
      return parsed.kind === 'newer'
        ? { data: parsed.data, readOnly: 'newerVersion', migratedFrom: null }
        : { data: parsed.data, readOnly: null, migratedFrom: parsed.migratedFrom };
    }
    throw new StorageError(
      'failed',
      `The data changed during every one of ${String(MAX_LOAD_ATTEMPTS)} loads`,
    );
  }

  async function save(data: DataFile, options: { force?: boolean } = {}): Promise<void> {
    const force = options.force === true;
    requireUid();
    const docs = toDocs(data);
    const mainBytes = docBytes(docs.main);
    if (mainBytes > MAX_MAIN_BYTES) {
      throw new StorageError('tooLarge', `Main document ${String(mainBytes)} bytes`);
    }
    if (known === null) throw new StorageError('failed', 'Save before the data was loaded');
    // An overwrite cannot trust what this window knows about the image documents.
    let base: Known = force ? { ...known, images: await readImageState() } : known;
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
    if ((await getDoc(mainRef)).exists()) return 'exists';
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
    seedIfEmpty: (build) => mapErrors(() => seedIfEmpty(build)),
    savePersonal: (settings) => mapErrors(() => savePersonal(settings)),
    info: (): StorageInfo => ({ lastSavedAt, revision: known?.revision ?? null }),
  };
}
