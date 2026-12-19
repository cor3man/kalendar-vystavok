// SPEC 4.2–4.4, 7.2 v2.0 (pure): DataFile <-> documents, save diff, chunking, orphans, size guard.
import { describe, expect, it } from 'vitest';
import { defaultPersonalSettings, splitSettings } from '../../../src/domain/settings.ts';
import type { DataFile, ImageData } from '../../../src/domain/types.ts';
import {
  applyWrites,
  diffImages,
  docBytes,
  imageStateOf,
  MAX_MAIN_BYTES,
  planSave,
  reassemble,
  revisionOf,
  SMALL_WRITE_BYTES,
  stableStringify,
  toDocs,
  toPersonalDoc,
  type DataDocs,
  type ImageWrite,
  type StoredDocs,
} from '../../../src/storage/firestoreMapping.ts';
import {
  parseDataFile,
  parseDataValue,
  parsePersonalSettings,
} from '../../../src/storage/schema.ts';
import { buildSeed } from '../../../src/storage/seed.ts';
import { DataFileError, ExternalChangeError, StorageError } from '../../../src/storage/errors.ts';
import { toStorageError } from '../../../src/storage/firestoreStorage.ts';
import v1Fixture from '../../fixtures/v1-minimal.json' with { type: 'json' };

const LOGO: ImageData = { dataUrl: 'data:image/png;base64,AAAA', width: 60, height: 30 };
const DEFAULTS = defaultPersonalSettings(2030);

/** The seed with a logo on its first exhibition and personal settings that differ from defaults. */
function sample(): DataFile {
  const seed = buildSeed({
    currentYear: 2027,
    appVersion: '2.0.0',
    savedAt: '2027-01-02T03:04:05.000Z',
  });
  const [first, ...rest] = seed.exhibitions;
  if (first === undefined) throw new Error('seed has no exhibitions');
  return {
    ...seed,
    exhibitions: [{ ...first, logo: LOGO }, ...rest],
    settings: {
      ...seed.settings,
      lastYear: 2028,
      lastFormat: 'h2',
      weekendTint: 'pink',
      recentColors: ['#ABCDEF'],
    },
  };
}

/** Documents as Firestore would return them after a save of `data`. */
function stored(data: DataFile, revision = 4): StoredDocs {
  const docs = toDocs(data);
  return {
    main: JSON.parse(JSON.stringify({ ...docs.main, revision })) as Record<string, unknown>,
    countries: new Map(docs.countries),
    logos: new Map(docs.logos),
    personal: toPersonalDoc(splitSettings(data.settings).personal),
  };
}

function roundTrip(s: StoredDocs): DataFile {
  const r = reassemble(s, DEFAULTS);
  if (r.kind !== 'ok') throw new Error(r.issues.join('; '));
  const parsed = parseDataValue(r.raw);
  if (parsed.kind !== 'ok') throw new Error(JSON.stringify(parsed));
  return parsed.data;
}

describe('toDocs (SPEC 4.2)', () => {
  it('keeps images out of the main document and records the country order', () => {
    const data = sample();
    const docs = toDocs(data);
    expect(docs.main.exhibitions.every((x) => x.logo === null)).toBe(true);
    expect(docs.main.countryOrder).toEqual(data.countries.map((c) => c.id));
    expect(docs.main).not.toHaveProperty('countries');
    expect(docs.main.settings).toEqual({ weekendTint: 'pink', heldMark: 'show' });
    expect(docs.countries.size).toBe(data.countries.length);
    expect(docs.logos.size).toBe(1);
    expect([...docs.logos.values()][0]).toEqual({ logo: LOGO });
  });

  it('writes no field Firestore rejects: no undefined, no array directly inside an array', () => {
    const check = (value: unknown, inArray: boolean): void => {
      expect(value).not.toBeUndefined();
      if (Array.isArray(value)) {
        expect(inArray).toBe(false);
        value.forEach((v) => {
          check(v, true);
        });
      } else if (typeof value === 'object' && value !== null) {
        Object.values(value).forEach((v) => {
          check(v, false);
        });
      }
    };
    const docs = toDocs(sample());
    check(docs.main, false);
    for (const d of [...docs.countries.values(), ...docs.logos.values()]) check(d, false);
    check(toPersonalDoc(splitSettings(sample().settings).personal), false);
  });
});

describe('reassemble (SPEC 4.2, 4.4)', () => {
  it('round-trips a DataFile with flags, logos and the settings split', () => {
    const data = sample();
    expect(roundTrip(stored(data))).toEqual(data);
  });

  it('returns the revision; storage fields stay out of the data', () => {
    const r = reassemble(stored(sample(), 7), DEFAULTS);
    expect(r.kind === 'ok' && r.revision).toBe(7);
    if (r.kind === 'ok') {
      expect(r.raw).not.toHaveProperty('revision');
      expect(r.raw).not.toHaveProperty('countryOrder');
    }
  });

  it('keeps the country order of countryOrder, not of the documents', () => {
    const data = sample();
    const s = stored(data);
    const reversed: StoredDocs = { ...s, countries: new Map([...s.countries].reverse()) };
    expect(roundTrip(reversed).countries.map((c) => c.id)).toEqual(data.countries.map((c) => c.id));
  });

  it('ignores orphan country and logo documents', () => {
    const data = sample();
    const s = stored(data);
    const orphans: StoredDocs = {
      ...s,
      countries: new Map([...s.countries, ['gone', { name: 'Старая', flag: null }]]),
      logos: new Map([...s.logos, ['no-such-exhibition', { logo: LOGO }]]),
    };
    expect(roundTrip(orphans)).toEqual(data);
  });

  it('is invalid when a listed country has no document', () => {
    const s = stored(sample());
    const countries = new Map(s.countries);
    countries.delete('by');
    const r = reassemble({ ...s, countries }, DEFAULTS);
    expect(r.kind).toBe('invalid');
    expect(r.kind === 'invalid' && r.issues.join()).toMatch(/countries\/by/);
  });

  it.each([
    ['missing', undefined],
    ['zero', 0],
    ['fractional', 1.5],
    ['a string', '3'],
  ])('is invalid with a %s revision', (_label, revision) => {
    const s = stored(sample());
    expect(reassemble({ ...s, main: { ...s.main, revision } }, DEFAULTS).kind).toBe('invalid');
  });

  it('is invalid without a countryOrder list', () => {
    const s = stored(sample());
    const r = reassemble({ ...s, main: { ...s.main, countryOrder: 'ru' } }, DEFAULTS);
    expect(r.kind === 'invalid' && r.issues).toEqual(['countryOrder: Expected a list of ids']);
  });

  it.each([
    ['no document', undefined],
    ['no settings field', {}],
    ['a settings field that is not an object', { settings: ['h1'] }],
    ['every field invalid', { settings: { lastYear: 'soon', lastFormat: 'quarter' } }],
  ])('uses the default personal settings with %s, and the data stays valid', (_l, personal) => {
    const data = sample();
    const loaded = roundTrip({ ...stored(data, 2), personal });
    expect(splitSettings(loaded.settings).personal).toEqual(DEFAULTS);
    expect(splitSettings(loaded.settings).shared).toEqual(splitSettings(data.settings).shared);
  });

  it('keeps the valid personal fields of a document with an invalid one (SPEC 4.4)', () => {
    const data = sample();
    const personal = { settings: { ...splitSettings(data.settings).personal, lastYear: 'soon' } };
    const loaded = roundTrip({ ...stored(data, 2), personal });
    expect(splitSettings(loaded.settings).personal).toEqual({
      ...splitSettings(data.settings).personal,
      lastYear: DEFAULTS.lastYear,
    });
  });

  it('adds no shared settings an older document lacks, so its migration can add them', () => {
    const s = stored(sample());
    const main: Record<string, unknown> = { ...s.main, schemaVersion: 1 };
    delete main.settings;
    const r = reassemble({ ...s, main }, DEFAULTS);
    expect(r.kind === 'ok' && Object.keys(r.raw.settings as object)).not.toContain('weekendTint');
    expect(r.kind === 'ok' && Object.keys(r.raw.settings as object)).not.toContain('heldMark');
    const parsed = parseDataValue(r.kind === 'ok' ? r.raw : null);
    expect(parsed.kind === 'ok' && parsed.data.settings.weekendTint).toBe('pink');
    expect(parsed.kind === 'ok' && parsed.migratedFrom).toBe(1);
  });

  it('leaves invalid shared data for the schema to report', () => {
    const s = stored(sample());
    const r = reassemble(
      { ...s, main: { ...s.main, settings: { weekendTint: 'blue' } } },
      DEFAULTS,
    );
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(parseDataValue(r.raw).kind).toBe('invalid');
  });
});

describe('revisionOf', () => {
  it('reads an integer revision ≥ 1 only', () => {
    expect(revisionOf({ revision: 3 })).toBe(3);
    expect(revisionOf({ revision: 0 })).toBeNull();
    expect(revisionOf(null)).toBeNull();
  });
});

describe('parsePersonalSettings (lenient, field by field, SPEC 4.4) and parseDataValue', () => {
  const personal = {
    lastYear: 2029,
    lastFormat: 'h2',
    selectionMode: 'drag',
    startup: 'current',
    recentColors: ['#ABCDEF', '#123456'],
    layers: { directionIds: [null, 'd1'], groupIds: ['g1'], cities: ['Москва'] },
  } as const;

  it('accepts valid personal settings without the shared fields', () => {
    expect(parsePersonalSettings(personal, DEFAULTS)).toEqual(personal);
  });

  it.each([
    ['lastYear', 2029.5],
    ['lastFormat', 'quarter'],
    ['selectionMode', 'tap'],
    ['startup', 'never'],
    ['recentColors', ['#ABCDEF', 'red']],
    ['recentColors', ['#ABCDEF', '#abcdef']],
    ['recentColors', Array.from({ length: 9 }, (_, i) => `#00000${String(i)}`)],
    ['layers', 'all'],
  ] as const)('defaults only an invalid %s and keeps every other field', (key, value) => {
    const parsed = parsePersonalSettings({ ...personal, [key]: value }, DEFAULTS);
    expect(parsed).toEqual({ ...personal, [key]: DEFAULTS[key] });
  });

  it.each([
    'lastYear',
    'lastFormat',
    'selectionMode',
    'startup',
    'recentColors',
    'layers',
  ] as const)('defaults a missing %s and keeps every other field', (key) => {
    const raw = Object.fromEntries(Object.entries(personal).filter(([k]) => k !== key));
    expect(parsePersonalSettings(raw, DEFAULTS)).toEqual({ ...personal, [key]: DEFAULTS[key] });
  });

  it.each([
    ['directionIds', [1]],
    ['groupIds', [null]],
    ['cities', 'Москва'],
  ] as const)('defaults only an invalid layers.%s and keeps the other lists', (key, value) => {
    const layers = { ...personal.layers, [key]: value };
    const parsed = parsePersonalSettings({ ...personal, layers }, DEFAULTS);
    expect(parsed.layers).toEqual({ ...personal.layers, [key]: [] });
  });

  it('defaults a missing layers list and keeps the other lists', () => {
    const parsed = parsePersonalSettings({ ...personal, layers: { groupIds: ['g1'] } }, DEFAULTS);
    expect(parsed.layers).toEqual({ directionIds: [], groupIds: ['g1'], cities: [] });
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a list', ['h1']],
    ['a string', 'h1'],
  ])('gives all the defaults for %s', (_l, raw) => {
    expect(parsePersonalSettings(raw, DEFAULTS)).toEqual(DEFAULTS);
  });

  it('drops unknown and shared fields', () => {
    const parsed = parsePersonalSettings(
      { ...personal, weekendTint: 'pink', heldMark: 'none', colour: 'red' },
      DEFAULTS,
    );
    expect(parsed).toEqual(personal);
  });

  it('never returns parts of the defaults object, so callers cannot change it', () => {
    const parsed = parsePersonalSettings(undefined, DEFAULTS);
    expect(parsed.layers).not.toBe(DEFAULTS.layers);
    expect(parsed.recentColors).not.toBe(DEFAULTS.recentColors);
  });

  it('migrates a 1.x data file given as an object (import of a 1.x export, SPEC 4.7)', () => {
    const fromText = parseDataFile(JSON.stringify(v1Fixture));
    const fromValue = parseDataValue(v1Fixture);
    expect(fromValue.kind).toBe('ok');
    expect(fromValue).toEqual(fromText);
  });
});

describe('stableStringify', () => {
  it('ignores key order', () => {
    expect(stableStringify({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(
      stableStringify({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }),
    );
  });
});

describe('diffImages (SPEC 4.3)', () => {
  const data = sample();
  const docs = toDocs(data);
  const saved = imageStateOf(docs);

  it('writes nothing when the images did not change, whatever the key order', () => {
    const reordered = imageStateOf({
      countries: new Map(
        [...docs.countries].map(([id, d]) => [id, { flag: d.flag, name: d.name }]),
      ),
      logos: docs.logos,
    });
    expect(diffImages(reordered, docs)).toEqual([]);
  });

  it('sets added and changed documents and deletes removed ones and orphans', () => {
    const [ex0, ex1] = data.exhibitions;
    if (ex0 === undefined || ex1 === undefined) throw new Error('seed too small');
    const next: DataFile = {
      ...data,
      countries: data.countries
        .filter((c) => c.id !== 'cn')
        .map((c) => (c.id === 'ru' ? { ...c, name: 'Россия (РФ)' } : c)),
      exhibitions: [{ ...ex0, logo: null }, { ...ex1, logo: LOGO }, ...data.exhibitions.slice(2)],
      events: data.events.filter((e) => e.countryId !== 'cn'),
    };
    const stale = { ...saved, logos: new Map([...saved.logos, ['orphan', 'x']]) };
    const writes = diffImages(stale, toDocs(next));
    const summary = writes.map((w) => `${w.kind} ${w.collection}/${w.id}`).sort();
    expect(summary).toEqual(
      [
        'set countries/ru',
        `set logos/${ex1.id}`,
        'delete countries/cn',
        `delete logos/${ex0.id}`,
        'delete logos/orphan',
      ].sort(),
    );
    expect(applyWrites(stale, writes)).toEqual(imageStateOf(toDocs(next)));
  });

  it('writes every image the first time (nothing stored)', () => {
    const writes = diffImages(imageStateOf({ countries: new Map(), logos: new Map() }), docs);
    expect(writes).toHaveLength(docs.countries.size + docs.logos.size);
    expect(writes.every((w) => w.kind === 'set' && w.bytes === docBytes(w.doc))).toBe(true);
  });
});

describe('planSave (SPEC 4.3)', () => {
  const write = (id: string, bytes: number): ImageWrite => ({
    kind: 'set',
    collection: 'logos',
    id,
    doc: { logo: LOGO },
    bytes,
  });
  const writes = (n: number, bytes = 100) =>
    Array.from({ length: n }, (_, i) => write(`l${String(i)}`, bytes));
  const limits = { maxWrites: 5, maxBytes: 10_000 };

  it('makes one part for a small save, and one empty part when no image changed', () => {
    expect(planSave(writes(3), 1000, limits)).toHaveLength(1);
    expect(planSave([], 1000, limits)).toEqual([[]]);
  });

  it('keeps one write per part for data/main', () => {
    const parts = planSave(writes(9), 100, limits);
    expect(parts.map((p) => p.length)).toEqual([4, 4, 1]);
    expect(parts.flat()).toEqual(writes(9));
  });

  it('keeps each part under the byte limit, the main document counted in the last part', () => {
    const parts = planSave(writes(4, 3000), 4000, limits);
    for (const [i, p] of parts.entries()) {
      const main = i === parts.length - 1 ? 4000 : SMALL_WRITE_BYTES;
      expect(p.reduce((sum, w) => sum + w.bytes, main)).toBeLessThanOrEqual(limits.maxBytes);
    }
    expect(parts.flat()).toHaveLength(4);
  });

  it('adds a part of its own for the main document when it does not fit with the images', () => {
    const parts = planSave(writes(3, 3000), 5000, limits);
    expect(parts.at(-1)).toEqual([]);
    expect(parts.flat()).toHaveLength(3);
  });

  it('uses the SPEC limits by default: 400 writes per transaction', () => {
    const parts = planSave(writes(1000, 10), 1000);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(399);
    expect(parts.flat()).toHaveLength(1000);
  });
});

describe('size guard (SPEC 4.2)', () => {
  it('a 10-year main document stays far below the limit', () => {
    const data = sample();
    const events = Array.from({ length: 2000 }, (_, i) => ({
      ...data.events[0],
      id: `ev${String(i)}`,
      note: 'Заметка о выставке',
    })) as DataFile['events'];
    const docs: DataDocs = toDocs({ ...data, events });
    expect(docBytes(docs.main)).toBeLessThan(MAX_MAIN_BYTES);
  });
});

describe('toStorageError (SPEC 4.6, 4.10)', () => {
  it.each([
    ['unavailable', 'offline'],
    ['permission-denied', 'denied'],
    ['unauthenticated', 'denied'],
    ['aborted', 'failed'],
  ])('maps the Firestore code %s to %s', (code, kind) => {
    const firestoreError = Object.assign(new Error('x'), { code });
    expect(toStorageError(firestoreError)).toMatchObject({ name: 'StorageError', kind });
  });

  it('passes the adapter’s own errors through', () => {
    const errors = [
      new ExternalChangeError(),
      new DataFileError('invalid'),
      new StorageError('tooLarge'),
    ];
    for (const e of errors) expect(toStorageError(e)).toBe(e);
  });
});
