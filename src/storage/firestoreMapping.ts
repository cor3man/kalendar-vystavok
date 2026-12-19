// DataFile <-> Firestore documents (SPEC 4.2), the image diff of a save and how a save is split
// into transactions (SPEC 4.3). Pure: no Firebase SDK, so it is unit-tested without the emulator.
import { splitSettings, type PersonalSettings, type SharedSettings } from '../domain/settings.ts';
import type { DataFile, Exhibition, Id, ImageData } from '../domain/types.ts';
import { parsePersonalSettings } from './schema.ts';

export const MAIN_DOC = { collection: 'data', id: 'main' } as const;

/** The settings stored in `data/main` (Decision 33). */
const SHARED_KEYS: readonly (keyof SharedSettings)[] = ['weekendTint', 'heldMark'];
export type ImageCollection = 'countries' | 'logos';

/** `data/main` without the revision, which the save transaction sets. */
export interface MainDocBody {
  app: DataFile['app'];
  schemaVersion: DataFile['schemaVersion'];
  savedAt: string;
  appVersion: string;
  /** Every `logo` is null: logos live in `logos/{exhibitionId}`. */
  exhibitions: Exhibition[];
  events: DataFile['events'];
  holidays: DataFile['holidays'];
  directions: DataFile['directions'];
  groups: DataFile['groups'];
  settings: SharedSettings;
  /** The order of `DataFile.countries`. */
  countryOrder: Id[];
}

export interface CountryDoc {
  name: string;
  flag: ImageData | null;
}

export interface LogoDoc {
  logo: ImageData;
}

export interface PersonalDoc {
  settings: PersonalSettings;
}

export interface DataDocs {
  main: MainDocBody;
  countries: ReadonlyMap<Id, CountryDoc>;
  logos: ReadonlyMap<Id, LogoDoc>;
}

/** Splits a DataFile into its documents (SPEC 4.2). Personal settings are left out. */
export function toDocs(data: DataFile): DataDocs {
  const countries = new Map<Id, CountryDoc>();
  for (const c of data.countries) countries.set(c.id, { name: c.name, flag: c.flag });
  const logos = new Map<Id, LogoDoc>();
  for (const x of data.exhibitions) if (x.logo !== null) logos.set(x.id, { logo: x.logo });
  return {
    main: {
      app: data.app,
      schemaVersion: data.schemaVersion,
      savedAt: data.savedAt,
      appVersion: data.appVersion,
      exhibitions: data.exhibitions.map((x) => ({ ...x, logo: null })),
      events: data.events,
      holidays: data.holidays,
      directions: data.directions,
      groups: data.groups,
      settings: splitSettings(data.settings).shared,
      countryOrder: data.countries.map((c) => c.id),
    },
    countries,
    logos,
  };
}

export function toPersonalDoc(settings: PersonalSettings): PersonalDoc {
  return { settings };
}

/** Documents as read from Firestore: untrusted until validated by the schema. */
export interface StoredDocs {
  main: Readonly<Record<string, unknown>>;
  countries: ReadonlyMap<Id, unknown>;
  logos: ReadonlyMap<Id, unknown>;
  /** The `users/{uid}` document, or undefined when the user has none. */
  personal: unknown;
}

export type Reassembled =
  /** `raw` still goes through the schema pipeline (parseDataValue). */
  | { kind: 'ok'; raw: Record<string, unknown>; revision: number }
  | { kind: 'invalid'; issues: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The revision of a main document, or null when it is not an integer ≥ 1. */
export function revisionOf(main: unknown): number | null {
  if (!isRecord(main)) return null;
  const r = main.revision;
  return typeof r === 'number' && Number.isInteger(r) && r >= 1 ? r : null;
}

/**
 * Reassembles one DataFile-shaped object (SPEC 4.2): countries in `countryOrder`, each logo in its
 * exhibition, the shared settings joined with the user's personal ones (or `defaults`). Orphan
 * country and logo documents are ignored; a listed country without a document is invalid.
 */
export function reassemble(stored: StoredDocs, defaults: PersonalSettings): Reassembled {
  const revision = revisionOf(stored.main);
  // `revision` and `countryOrder` belong to the storage, not to DataFile (SPEC 4.4).
  const rest = Object.fromEntries(
    Object.entries(stored.main).filter(([key]) => key !== 'revision' && key !== 'countryOrder'),
  );
  const countryOrder = stored.main.countryOrder;
  const issues: string[] = [];
  if (revision === null) issues.push('revision: Expected an integer ≥ 1');
  if (!Array.isArray(countryOrder) || !countryOrder.every((id) => typeof id === 'string')) {
    issues.push('countryOrder: Expected a list of ids');
  }
  if (revision === null || !Array.isArray(countryOrder)) return { kind: 'invalid', issues };

  const countries: unknown[] = [];
  (countryOrder as string[]).forEach((id, i) => {
    const doc = stored.countries.get(id);
    if (!isRecord(doc)) {
      issues.push(`countryOrder.${String(i)}: No valid document countries/${id}`);
      return;
    }
    countries.push({ id, name: doc.name, flag: doc.flag });
  });
  if (issues.length > 0) return { kind: 'invalid', issues };

  const exhibitions = Array.isArray(rest.exhibitions)
    ? rest.exhibitions.map((x: unknown) => {
        if (!isRecord(x) || typeof x.id !== 'string') return x;
        const doc = stored.logos.get(x.id);
        return { ...x, logo: isRecord(doc) ? doc.logo : null };
      })
    : rest.exhibitions;

  const personalField = isRecord(stored.personal) ? stored.personal.settings : undefined;
  // Lenient, field by field (SPEC 4.4): personal settings never make the data invalid.
  const personal = parsePersonalSettings(personalField, defaults);
  const storedSettings = isRecord(rest.settings) ? rest.settings : {};
  // Only the shared keys the document has: an older schema version may lack them, and an
  // undefined key would hide the default its migration adds (SPEC 4.5).
  const shared = Object.fromEntries(
    SHARED_KEYS.filter((key) => storedSettings[key] !== undefined).map((key) => [
      key,
      storedSettings[key],
    ]),
  );
  // Unchecked here: migrations and the schema handle the joined settings next (parseDataValue).
  const settings = { ...personal, ...shared };

  return { kind: 'ok', raw: { ...rest, countries, exhibitions, settings }, revision };
}

/** JSON with sorted object keys, so equal documents give equal strings whatever the key order. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return value === undefined ? 'null' : JSON.stringify(value);
}

const encoder = new TextEncoder();

/** Size estimate of a document in bytes (UTF-8 JSON; Firestore counts a little less). */
export function docBytes(doc: unknown): number {
  return encoder.encode(JSON.stringify(doc)).length;
}

/** Firestore limits a document to 1 MiB; a larger main document is refused (SPEC 4.2). */
export const MAX_MAIN_BYTES = 900 * 1024;

/** Image documents as stored: id → `stableStringify` of the document. */
export interface ImageState {
  countries: ReadonlyMap<Id, string>;
  logos: ReadonlyMap<Id, string>;
}

export function imageStateOf(docs: {
  countries: ReadonlyMap<Id, unknown>;
  logos: ReadonlyMap<Id, unknown>;
}): ImageState {
  const keyed = (m: ReadonlyMap<Id, unknown>) =>
    new Map([...m].map(([id, doc]) => [id, stableStringify(doc)]));
  return { countries: keyed(docs.countries), logos: keyed(docs.logos) };
}

export type ImageWrite =
  | { kind: 'set'; collection: ImageCollection; id: Id; doc: CountryDoc | LogoDoc; bytes: number }
  | { kind: 'delete'; collection: ImageCollection; id: Id; bytes: number };

/** Bytes counted for a delete or a revision-only update of the main document. */
export const SMALL_WRITE_BYTES = 256;

/**
 * The image documents to write since `stored` (SPEC 4.3): added and changed ones are set, removed
 * ones and orphans (stored but not in `next`) are deleted. Unchanged documents are not written.
 */
export function diffImages(stored: ImageState, next: DataDocs): ImageWrite[] {
  const writes: ImageWrite[] = [];
  const collections = [
    ['countries', next.countries, stored.countries],
    ['logos', next.logos, stored.logos],
  ] as const;
  for (const [collection, docs, before] of collections) {
    for (const [id, doc] of docs) {
      if (before.get(id) !== stableStringify(doc)) {
        writes.push({ kind: 'set', collection, id, doc, bytes: docBytes(doc) });
      }
    }
    for (const id of before.keys()) {
      if (!docs.has(id)) writes.push({ kind: 'delete', collection, id, bytes: SMALL_WRITE_BYTES });
    }
  }
  return writes;
}

/** The image state after `writes` were committed. */
export function applyWrites(state: ImageState, writes: readonly ImageWrite[]): ImageState {
  const countries = new Map(state.countries);
  const logos = new Map(state.logos);
  for (const w of writes) {
    const target = w.collection === 'countries' ? countries : logos;
    if (w.kind === 'set') target.set(w.id, stableStringify(w.doc));
    else target.delete(w.id);
  }
  return { countries, logos };
}

export interface SaveLimits {
  /** Document writes per transaction; Firestore allows 500. */
  maxWrites: number;
  /** Bytes per transaction; Firestore allows 10 MiB. */
  maxBytes: number;
}

/** SPEC 4.3: at most 400 writes and 8 MiB per transaction. */
export const SAVE_LIMITS: SaveLimits = { maxWrites: 400, maxBytes: 8 * 1024 * 1024 };

/**
 * Splits the image writes of one save into transactions (SPEC 4.3). Every part keeps one write
 * for `data/main`: a revision raise in the earlier parts, the whole document in the last part.
 * Always returns at least one part (the last one may hold no image writes).
 */
export function planSave(
  writes: readonly ImageWrite[],
  mainBytes: number,
  limits: SaveLimits = SAVE_LIMITS,
): ImageWrite[][] {
  const parts: ImageWrite[][] = [];
  let part: ImageWrite[] = [];
  let bytes = SMALL_WRITE_BYTES;
  for (const w of writes) {
    const full = part.length + 1 >= limits.maxWrites || bytes + w.bytes > limits.maxBytes;
    if (full && part.length > 0) {
      parts.push(part);
      part = [];
      bytes = SMALL_WRITE_BYTES;
    }
    part.push(w);
    bytes += w.bytes;
  }
  // The last part writes the whole main document instead of a revision raise.
  if (part.length > 0 && bytes - SMALL_WRITE_BYTES + mainBytes > limits.maxBytes) {
    parts.push(part);
    part = [];
  }
  parts.push(part);
  return parts;
}
