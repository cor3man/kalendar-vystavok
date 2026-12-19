import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultPersonalSettings } from '../../../src/domain/settings.ts';
import type { DataFile } from '../../../src/domain/types.ts';
import {
  canRedo,
  canUndo,
  createCalendarStore,
  hasUnsavedChanges,
  type CalendarStore,
} from '../../../src/state/store.ts';
import { reassemble } from '../../../src/storage/firestoreMapping.ts';
import {
  createMemoryStorage,
  type MemoryDocuments,
  type MemoryStorage,
} from '../../../src/storage/memoryStorage.ts';
import { parseDataFile, parseDataValue, serializeDataFile } from '../../../src/storage/schema.ts';
import v1File from '../../fixtures/v1-minimal.json' with { type: 'json' };
import v2File from '../../fixtures/v2-minimal.json' with { type: 'json' };
import fixture from '../../fixtures/v3-minimal.json' with { type: 'json' };
import { olderDocs } from '../helpers/olderDocs.ts';

const base = fixture as DataFile;
const START = new Date(2027, 2, 14, 10, 0, 0).getTime();
const UID = 'user-1';

let storage: MemoryStorage;
let store: CalendarStore;
let seedRequests: unknown[];
let downloads: { fileName: string; text: string }[];
let failDownload = false;
let idCounter = 0;

interface SetupOptions {
  /** Existing data with this user's personal settings. */
  initial?: DataFile;
  documents?: MemoryDocuments;
  /** Open `initial` as data saved by a newer app version (read-only). */
  newer?: boolean;
}

function setup({ initial, documents, newer = false }: SetupOptions = {}) {
  const clock = { now: () => Date.now() };
  const data =
    initial === undefined
      ? undefined
      : newer
        ? ({ ...initial, schemaVersion: 99 } as unknown as DataFile)
        : initial;
  storage = createMemoryStorage({
    uid: UID,
    currentYear: () => new Date(Date.now()).getFullYear(),
    ...(data === undefined ? {} : { initial: data }),
    ...(documents === undefined ? {} : { documents }),
  });
  seedRequests = [];
  downloads = [];
  failDownload = false;
  idCounter = 0;
  store = createCalendarStore({
    storage,
    clock,
    appVersion: '9.9.9',
    loadSeed: (request) => {
      seedRequests.push(request);
      return Promise.resolve(structuredClone(base));
    },
    newId: () => `id-${String(++idCounter)}`,
    download: (fileName, text) => {
      if (failDownload) throw new Error('Download blocked');
      downloads.push({ fileName, text });
    },
  });
  return store.getState();
}

/** The stored data as this user would load it now. */
function onDisk(): DataFile {
  const docs = storage.documents();
  if (docs.main === null) throw new Error('No data stored');
  const reassembled = reassemble(
    {
      main: docs.main,
      countries: new Map(Object.entries(docs.countries)),
      logos: new Map(Object.entries(docs.logos)),
      personal: docs.users[UID],
    },
    defaultPersonalSettings(2000),
  );
  if (reassembled.kind === 'invalid') throw new Error(reassembled.issues.join('; '));
  const parsed = parseDataValue(reassembled.raw);
  if (parsed.kind === 'invalid') throw new Error(parsed.issues.join('; '));
  return parsed.data;
}

function storedRevision(): unknown {
  return storage.documents().main?.revision;
}

/** Store with existing data, opened. */
async function openWith(data: DataFile = base, options: Omit<SetupOptions, 'initial'> = {}) {
  await setup({ ...options, initial: data }).init();
  expect(store.getState().phase.kind).toBe('ready');
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('start-up (SPEC 4.2, 4.4, 4.10)', () => {
  it('seeds an empty database once with the lazily loaded seed, then loads it', async () => {
    await setup().init();
    expect(seedRequests).toEqual([
      { currentYear: 2027, appVersion: '9.9.9', savedAt: new Date(START).toISOString() },
    ]);
    expect(storage.writes.seed).toBe(1);
    expect(store.getState().phase.kind).toBe('ready');
    expect(store.getState().data?.events).toEqual(base.events);
    // A user without personal settings opens on the current year in the year format.
    expect(store.getState()).toMatchObject({ year: 2027, format: 'year', readOnly: null });
    expect(hasUnsavedChanges(store.getState())).toBe(false);
  });

  it('loads existing data with the personal settings and never seeds it', async () => {
    await openWith();
    expect(seedRequests).toEqual([]);
    expect(store.getState()).toMatchObject({ data: base, year: 2027, format: 'h1' });
    expect(store.getState().lastSavedAt).toBe(Date.parse(base.savedAt));
  });

  it('shows the invalid-data screen and never saves over it; retry loads again', async () => {
    const valid = createMemoryStorage({ uid: UID, initial: base }).documents();
    const broken = { ...valid, main: { ...valid.main, events: 'broken' } };
    await setup({ documents: broken }).init();
    const phase = store.getState().phase;
    expect(phase.kind).toBe('invalid');
    expect(phase.kind === 'invalid' && phase.issues.join()).toContain('events');
    expect(store.getState().data).toBeNull();

    storage.setDocuments(valid);
    await store.getState().retry();
    expect(store.getState().phase.kind).toBe('ready');
  });

  it.each(['offline', 'denied', 'failed', 'tooLarge'] as const)(
    'shows the start-up error for a %s storage error, and retries',
    async (kind) => {
      setup({ initial: base });
      storage.failLoads(kind);
      await store.getState().init();
      expect(store.getState().phase).toMatchObject({
        kind: 'error',
        error: kind === 'tooLarge' ? 'failed' : kind,
      });
      await store.getState().retry();
      expect(store.getState().phase.kind).toBe('ready');
    },
  );

  it('reports nobody signed in as denied', async () => {
    storage = createMemoryStorage({ uid: null });
    store = createCalendarStore({
      storage,
      clock: { now: () => Date.now() },
      appVersion: '9.9.9',
      loadSeed: () => Promise.resolve(base),
      newId: () => 'x',
      download: () => undefined,
    });
    await store.getState().init();
    expect(store.getState().phase).toMatchObject({ kind: 'error', error: 'denied' });
  });

  it('treats an unexpected error as failed, with the details', async () => {
    setup({ initial: base });
    vi.spyOn(storage, 'load').mockRejectedValueOnce(new Error('boom'));
    await store.getState().init();
    expect(store.getState().phase).toEqual({ kind: 'error', error: 'failed', details: 'boom' });
  });

  it.each([
    ['v1', v1File],
    ['v2', v2File],
  ] as const)('migrates %s data on load and saves it back once (SPEC 4.5)', async (_, file) => {
    const docs = olderDocs(file);
    await setup({ documents: { ...docs, logos: {}, users: {} } }).init();
    expect(store.getState().phase.kind).toBe('ready');
    expect(store.getState().data?.schemaVersion).toBe(3);
    // Not an undo step, but a pending save.
    expect(canUndo(store.getState())).toBe(false);
    expect(hasUnsavedChanges(store.getState())).toBe(true);
    await vi.advanceTimersByTimeAsync(800);
    expect(storage.writes.save).toBe(1);
    expect(storage.documents().main).toMatchObject({ schemaVersion: 3, revision: 2 });
    expect(hasUnsavedChanges(store.getState())).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(storage.writes.save).toBe(1);
  });

  it('a migrated save-back that meets another save opens the conflict dialog', async () => {
    const docs = olderDocs(v2File);
    await setup({ documents: { ...docs, logos: {}, users: {} } }).init();
    storage.externalSave();
    await vi.advanceTimersByTimeAsync(800);
    expect(store.getState().saveError).toBe('conflict');
    expect(storage.writes.save).toBe(0);
  });

  it('opens data of a newer app version read-only and writes nothing', async () => {
    await openWith(base, { newer: true });
    expect(store.getState().readOnly).toBe('newerVersion');
    const before = storage.documents();
    store.getState().setYear(2031);
    store.getState().setLayers({ directionIds: [null], groupIds: [], cities: [] });
    expect(store.getState().year).toBe(2031);
    await vi.advanceTimersByTimeAsync(2000);
    expect(storage.documents()).toEqual(before);
    expect(storage.writes).toEqual({ save: 0, personal: 0, seed: 0 });
    expect(hasUnsavedChanges(store.getState())).toBe(false);
    await expect(store.getState().importData(base)).rejects.toThrow();
  });
});

describe('autosave', () => {
  it('saves a data change 800 ms after the last change, with the save time and app version', async () => {
    await openWith();
    const save = vi.spyOn(storage, 'save');
    const savePersonal = vi.spyOn(storage, 'savePersonal');
    store.getState().deleteEvent('ev-a');
    vi.advanceTimersByTime(400);
    store.getState().updatePreferences({ heldMark: 'none' });
    await vi.advanceTimersByTimeAsync(799);
    expect(save).not.toHaveBeenCalled();
    expect(hasUnsavedChanges(store.getState())).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(savePersonal).not.toHaveBeenCalled();
    expect(onDisk()).toMatchObject({
      settings: { heldMark: 'none' },
      appVersion: '9.9.9',
      savedAt: new Date(START + 1200).toISOString(),
    });
    expect(onDisk().events.some((e) => e.id === 'ev-a')).toBe(false);
    expect(storedRevision()).toBe(2);
    expect(hasUnsavedChanges(store.getState())).toBe(false);
    expect(store.getState().lastSavedAt).toBe(START + 1200);
  });

  it('saves personal settings to the user document only, without a revision (Decision 33)', async () => {
    await openWith();
    const save = vi.spyOn(storage, 'save');
    store.getState().setYear(2028);
    vi.advanceTimersByTime(400);
    store.getState().setFormat('split');
    store.getState().updatePreferences({ selectionMode: 'drag' });
    await vi.advanceTimersByTimeAsync(799);
    expect(storage.writes.personal).toBe(0);
    expect(hasUnsavedChanges(store.getState())).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(storage.writes.personal).toBe(1);
    expect(save).not.toHaveBeenCalled();
    expect(storedRevision()).toBe(1);
    expect(onDisk().settings).toMatchObject({
      lastYear: 2028,
      lastFormat: 'split',
      selectionMode: 'drag',
    });
    expect(storage.documents().main?.settings).toEqual({
      weekendTint: base.settings.weekendTint,
      heldMark: base.settings.heldMark,
    });
    expect(hasUnsavedChanges(store.getState())).toBe(false);
  });

  it('ignores a change that keeps the same value', async () => {
    await openWith();
    store.getState().setYear(2027);
    store.getState().setFormat('h1');
    store.getState().setYear(Number.NaN);
    store.getState().updatePreferences({ heldMark: base.settings.heldMark });
    await vi.advanceTimersByTimeAsync(2000);
    expect(storage.writes).toEqual({ save: 0, personal: 0, seed: 0 });
  });

  it('keeps the data after a failed save and retries on the next change', async () => {
    await openWith();
    storage.failSaves('failed');
    store.getState().deleteEvent('ev-a');
    await vi.advanceTimersByTimeAsync(800);
    expect(store.getState().saveError).toBe('failed');
    expect(store.getState().data?.events.some((e) => e.id === 'ev-a')).toBe(false);
    expect(onDisk().events.some((e) => e.id === 'ev-a')).toBe(true);

    store.getState().updatePreferences({ heldMark: 'none' });
    await vi.advanceTimersByTimeAsync(800);
    expect(store.getState().saveError).toBeNull();
    expect(onDisk().events.some((e) => e.id === 'ev-a')).toBe(false);
  });

  it('reports a main document that is too large', async () => {
    await openWith();
    storage.failSaves('tooLarge');
    store.getState().deleteEvent('ev-a');
    await vi.advanceTimersByTimeAsync(800);
    expect(store.getState().saveError).toBe('tooLarge');
    await store.getState().flushSave();
    expect(store.getState().saveError).toBeNull();
  });

  it('retries a failed personal write on the next change', async () => {
    await openWith();
    storage.failPersonal('offline');
    store.getState().setYear(2028);
    await vi.advanceTimersByTimeAsync(800);
    expect(store.getState().personalSaveFailed).toBe(true);
    expect(store.getState().saveError).toBeNull();
    expect(hasUnsavedChanges(store.getState())).toBe(true);
    store.getState().setYear(2029);
    await vi.advanceTimersByTimeAsync(800);
    expect(store.getState().personalSaveFailed).toBe(false);
    expect(onDisk().settings.lastYear).toBe(2029);
  });

  it('saves both channels at once on flush', async () => {
    await openWith();
    store.getState().setYear(2028);
    store.getState().deleteEvent('ev-a');
    await store.getState().flushSave();
    expect(onDisk().settings.lastYear).toBe(2028);
    expect(storage.writes).toMatchObject({ save: 1, personal: 1 });
  });

  it('saves changes made while a write is running', async () => {
    await openWith();
    store.getState().setYear(2028);
    store.getState().updatePreferences({ heldMark: 'none' });
    await vi.advanceTimersByTimeAsync(800);
    store.getState().setYear(2029);
    store.getState().updatePreferences({ weekendTint: 'pink' });
    const flushing = store.getState().flushSave();
    store.getState().setYear(2030);
    store.getState().updatePreferences({ weekendTint: 'grey' });
    await flushing;
    await vi.advanceTimersByTimeAsync(800);
    expect(onDisk().settings).toMatchObject({ lastYear: 2030, weekendTint: 'grey' });
    expect(hasUnsavedChanges(store.getState())).toBe(false);
  });
});

describe('concurrent saves (SPEC 4.3)', () => {
  async function conflict() {
    await openWith();
    storage.externalSave((d) => ({ ...d, appVersion: 'other' }));
    store.getState().deleteEvent('ev-a');
    await vi.advanceTimersByTimeAsync(800);
    expect(store.getState().saveError).toBe('conflict');
  }

  it('stops autosave until the user decides; personal settings still save', async () => {
    await conflict();
    store.getState().updatePreferences({ heldMark: 'none' });
    store.getState().setYear(2031);
    await vi.advanceTimersByTimeAsync(2000);
    expect(onDisk().appVersion).toBe('other');
    expect(onDisk().settings.lastYear).toBe(2031);
  });

  it('overwrites the other save with the data of this window', async () => {
    await conflict();
    await store.getState().resolveConflict('overwrite');
    expect(store.getState().saveError).toBeNull();
    expect(onDisk().appVersion).toBe('9.9.9');
    expect(onDisk().events.some((e) => e.id === 'ev-a')).toBe(false);
    expect(storedRevision()).toBe(3);
  });

  it('reloads the current data, dropping this window’s changes', async () => {
    await conflict();
    await store.getState().resolveConflict('reload');
    expect(store.getState()).toMatchObject({ saveError: null, phase: { kind: 'ready' } });
    expect(store.getState().data?.appVersion).toBe('other');
    expect(store.getState().data?.events.some((e) => e.id === 'ev-a')).toBe(true);
    expect(store.getState().history.past).toEqual([]);
    // The next change saves against the reloaded revision.
    store.getState().deleteEvent('ev-a');
    await vi.advanceTimersByTimeAsync(800);
    expect(store.getState().saveError).toBeNull();
  });

  it('ignores resolveConflict without a conflict', async () => {
    await openWith();
    const save = vi.spyOn(storage, 'save');
    await store.getState().resolveConflict('overwrite');
    await store.getState().resolveConflict('reload');
    expect(save).not.toHaveBeenCalled();
    expect(store.getState().phase.kind).toBe('ready');
  });
});

describe('import and export (SPEC 4.7)', () => {
  const imported = {
    ...base,
    events: [],
    settings: {
      ...base.settings,
      lastYear: 2035,
      lastFormat: 'year' as const,
      weekendTint: 'pink' as const,
    },
  };

  it('downloads the current data first, then replaces it in one undo step', async () => {
    await openWith();
    vi.setSystemTime(new Date(2027, 2, 14, 9, 5, 7).getTime());
    const parsed = store.getState().readImportFile(serializeDataFile(imported));
    expect(parsed.kind).toBe('ok');
    await store.getState().importData(imported);

    expect(downloads.map((d) => d.fileName)).toEqual([
      'kalendar-data_before-import_2027-03-14_09-05-07.json',
    ]);
    const before = parseDataFile(downloads[0]?.text ?? '');
    expect(before.kind === 'ok' && before.data.events).toEqual(base.events);
    expect(before.kind === 'ok' && before.data.appVersion).toBe('9.9.9');

    expect(store.getState()).toMatchObject({ year: 2035, format: 'year' });
    expect(store.getState().data?.events).toEqual([]);
    expect(store.getState().history.past).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(800);
    // The shared part goes to the main document, the personal part to the user's document.
    expect(storage.documents().main?.settings).toMatchObject({ weekendTint: 'pink' });
    expect(onDisk().settings).toMatchObject({ lastYear: 2035, weekendTint: 'pink' });
    expect(onDisk().events).toEqual([]);

    store.getState().undo();
    expect(store.getState().data?.events).toEqual(base.events);
  });

  it('replaces nothing when the download fails', async () => {
    await openWith();
    failDownload = true;
    await expect(store.getState().importData(imported)).rejects.toThrow('Download blocked');
    expect(store.getState().data).toEqual(base);
    expect(canUndo(store.getState())).toBe(false);
    expect(hasUnsavedChanges(store.getState())).toBe(false);
  });

  it('imports a 1.x file of schema version 1', async () => {
    const v1 = await import('../../fixtures/v1-minimal.json', { with: { type: 'json' } });
    await openWith();
    const parsed = store.getState().readImportFile(JSON.stringify(v1.default));
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    await store.getState().importData(parsed.data);
    await store.getState().flushSave();
    expect(onDisk().schemaVersion).toBe(3);
    expect(onDisk().events).toEqual(parsed.data.events);
  });

  it('exports the current data as a valid file named by today', async () => {
    setup();
    expect(store.getState().exportSnapshot()).toBeNull();
    await openWith();
    const snapshot = store.getState().exportSnapshot();
    expect(snapshot?.fileName).toBe('kalendar-data_2027-03-14.json');
    const parsed = parseDataFile(snapshot?.text ?? '');
    expect(parsed.kind === 'ok' && parsed.data.appVersion).toBe('9.9.9');
  });
});

describe('editing and undo', () => {
  const draft = {
    exhibitionId: 'ex-a',
    start: '2027-06-03',
    end: '2027-06-01',
    city: 'Минск',
    countryId: null,
    color: '#CDE8C8',
    held: false,
    note: '',
  };

  it('adds an event with a new id and saves it', async () => {
    await openWith();
    const outcome = store.getState().saveEvent({ id: null, draft });
    expect(outcome).toEqual({ ok: true, id: 'id-1' });
    expect(store.getState().data?.events.find((e) => e.id === 'id-1')).toMatchObject({
      start: '2027-06-01',
      end: '2027-06-03',
    });
    expect(canUndo(store.getState())).toBe(true);
    await vi.advanceTimersByTimeAsync(800);
    expect(onDisk().events).toHaveLength(2);
  });

  it('creates the exhibition and the event in one undo step', async () => {
    await openWith();
    const outcome = store.getState().saveEvent({ id: null, draft, newExhibitionName: 'Новая' });
    expect(outcome.ok).toBe(true);
    const d = store.getState().data;
    const created = d?.exhibitions.find((x) => x.name === 'Новая');
    expect(created).toMatchObject({
      shortName: 'Новая',
      defaultCity: 'Минск',
      defaultColor: '#CDE8C8',
    });
    expect(d?.events.find((e) => e.exhibitionId === created?.id)).toBeDefined();
    store.getState().undo();
    expect(store.getState().data?.exhibitions).toEqual(base.exhibitions);
    expect(store.getState().data?.events).toEqual(base.events);
  });

  it('refuses a duplicate new exhibition name without changing anything', async () => {
    await openWith();
    const outcome = store.getState().saveEvent({ id: null, draft, newExhibitionName: 'test expo' });
    expect(outcome).toEqual({ ok: false, error: 'nameTaken' });
    expect(canUndo(store.getState())).toBe(false);
    expect(store.getState().revision).toBe(0);
  });

  it('undoes and redoes edits of every entity, keeping the year and format', async () => {
    await openWith();
    const s = () => store.getState();
    const exhibition = {
      name: 'B',
      shortName: 'B',
      logo: null,
      defaultCity: '',
      defaultCountryId: null,
      defaultColor: '#D2D2D2',
      directionId: null,
      groupIds: [],
    };
    expect(s().saveExhibition(null, exhibition).ok).toBe(true);
    expect(s().saveCountry(null, { name: 'Казахстан', flag: null }).ok).toBe(true);
    expect(s().saveHoliday(null, { date: '2027-05-01', label: '' })).toBeNull();
    expect(s().fillHolidays(2027)).toBeGreaterThan(0);
    expect(s().fillHolidays(2027)).toBe(0);
    expect(s().deleteEvent('ev-a').ok).toBe(true);
    expect(s().deleteHoliday('2027-05-01')).toBeNull();
    expect(s().history.past).toHaveLength(6);
    s().setYear(2030);
    s().setFormat('split');
    const edited = s().data;
    for (let i = 0; i < 6; i++) s().undo();
    expect(s().data).toEqual({
      ...base,
      // Settings are not undo steps: the year, format and recent colours stay.
      settings: {
        ...base.settings,
        lastYear: 2030,
        lastFormat: 'split',
        recentColors: ['#D2D2D2'],
      },
    });
    expect(canUndo(s())).toBe(false);
    s().undo();
    for (let i = 0; i < 6; i++) s().redo();
    expect(s().data).toEqual(edited);
    expect(canRedo(s())).toBe(false);
    s().redo();
    expect(s().year).toBe(2030);
  });

  it('reports refused edits', async () => {
    await openWith();
    expect(store.getState().deleteExhibition('ex-a')).toEqual({ ok: false, error: 'inUse' });
    expect(store.getState().deleteCountry('ru')).toEqual({ ok: false, error: 'inUse' });
    expect(store.getState().saveHoliday(null, { date: '2027-01-01', label: '' })).toBe('dateTaken');
    expect(store.getState().deleteHoliday('2030-01-01')).toBe('notFound');
    expect(store.getState().deleteEvent('ev-a').ok).toBe(true);
    expect(store.getState().deleteExhibition('ex-a').ok).toBe(true);
    expect(store.getState().deleteCountry('ru').ok).toBe(true);
  });

  it('counts edits, undo and redo, but not year changes', async () => {
    await openWith();
    store.getState().deleteEvent('ev-a');
    store.getState().setYear(2031);
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().editCount).toBe(3);
  });

  it('makes import undoable', async () => {
    await openWith();
    await store.getState().importData({ ...base, events: [] });
    expect(store.getState().data?.events).toEqual([]);
    store.getState().undo();
    expect(store.getState().data?.events).toEqual(base.events);
  });

  it('skips ids already in use', async () => {
    await openWith({ ...base, events: base.events.map((e) => ({ ...e, id: 'id-1' })) });
    expect(store.getState().saveEvent({ id: null, draft })).toEqual({ ok: true, id: 'id-2' });
  });

  it('refuses edits and undo when read-only', async () => {
    await openWith(base, { newer: true });
    expect(() => store.getState().deleteEvent('ev-a')).toThrow();
    store.getState().undo();
    expect(canUndo(store.getState())).toBe(false);
  });
});

describe('settings (SPEC 5.10)', () => {
  const draft = {
    exhibitionId: 'ex-a',
    start: '2027-06-01',
    end: '2027-06-03',
    city: '',
    countryId: null,
    color: '#cde8c8',
    held: false,
    note: '',
  };

  it("'last' opens the remembered year and format", async () => {
    await openWith();
    expect(store.getState()).toMatchObject({ year: 2027, format: 'h1' });
  });

  it("'current' opens the clock's year in the year format and keeps the remembered values", async () => {
    // START is in 2027; move the clock to 2031.
    vi.setSystemTime(new Date(2031, 5, 1, 12).getTime());
    await openWith({ ...base, settings: { ...base.settings, startup: 'current' } });
    expect(store.getState()).toMatchObject({ year: 2031, format: 'year' });
    expect(store.getState().data?.settings).toMatchObject({ lastYear: 2027, lastFormat: 'h1' });
  });

  it('saves a preference without an undo step', async () => {
    await openWith();
    store.getState().updatePreferences({ weekendTint: 'grey', selectionMode: 'drag' });
    expect(store.getState().data?.settings).toMatchObject({
      weekendTint: 'grey',
      selectionMode: 'drag',
    });
    expect(canUndo(store.getState())).toBe(false);
    expect(store.getState().editCount).toBe(0);
    await vi.advanceTimersByTimeAsync(800);
    expect(onDisk().settings).toMatchObject({ weekendTint: 'grey', selectionMode: 'drag' });
  });

  it('keeps preferences through undo and redo', async () => {
    await openWith();
    store.getState().deleteEvent('ev-a');
    store.getState().updatePreferences({ heldMark: 'none' });
    store.getState().undo();
    expect(store.getState().data?.settings.heldMark).toBe('none');
    store.getState().redo();
    expect(store.getState().data?.settings.heldMark).toBe('none');
  });

  it('ignores preferences when read-only', async () => {
    await openWith(base, { newer: true });
    store.getState().updatePreferences({ heldMark: 'none' });
    expect(store.getState().data?.settings.heldMark).toBe('show');
  });

  it('remembers the colours of saved events and exhibitions, newest first', async () => {
    await openWith();
    store.getState().saveEvent({ id: null, draft });
    const exhibition = base.exhibitions[0];
    if (exhibition === undefined) throw new Error('fixture has an exhibition');
    store.getState().saveExhibition(exhibition.id, { ...exhibition, defaultColor: '#F7E8A4' });
    expect(store.getState().data?.settings.recentColors).toEqual(['#F7E8A4', '#CDE8C8']);
    // Not part of the undo step: undoing the exhibition edit keeps the list.
    store.getState().undo();
    expect(store.getState().data?.settings.recentColors).toEqual(['#F7E8A4', '#CDE8C8']);
  });

  it('remembers a colour on request, not on every preference change', async () => {
    await openWith();
    store.getState().updatePreferences({ weekendTint: '#E4DFF6' });
    store.getState().updatePreferences({ weekendTint: '#E5C8EB' });
    expect(store.getState().data?.settings.recentColors).toEqual([]);
    store.getState().rememberColor('#e5c8eb');
    expect(store.getState().data?.settings.recentColors).toEqual(['#E5C8EB']);
    expect(canUndo(store.getState())).toBe(false);
  });

  it('does not remember the colour of a refused edit', async () => {
    await openWith();
    store.getState().saveEvent({ id: null, draft: { ...draft, exhibitionId: 'nope' } });
    expect(store.getState().data?.settings.recentColors).toEqual([]);
  });
});

function exhibitionDraftFor(name: string) {
  return {
    name,
    shortName: name,
    logo: null,
    defaultCity: '',
    defaultCountryId: null,
    defaultColor: '#D2D2D2',
    directionId: null,
    groupIds: [],
  };
}

describe('directions, groups and layers (SPEC 4.1, 5.5, 5.11)', () => {
  const s = () => store.getState();
  const layers = () => s().data?.settings.layers;

  /** Opens the fixture, adds directions T, F and group A, and puts the exhibition in T and A. */
  async function openWithLayers() {
    await openWith();
    expect(s().saveDirection(null, 'Транспорт')).toEqual({ ok: true, id: 'id-1' });
    expect(s().saveDirection(null, 'Еда')).toEqual({ ok: true, id: 'id-2' });
    expect(s().saveGroup(null, 'Главные')).toEqual({ ok: true, id: 'id-3' });
    const x = s().data?.exhibitions[0];
    if (x === undefined) throw new Error('fixture has an exhibition');
    expect(s().saveExhibition(x.id, { ...x, directionId: 'id-1', groupIds: ['id-3'] }).ok).toBe(
      true,
    );
  }

  it('adds, renames, moves and deletes, each as one undo step', async () => {
    await openWithLayers();
    expect(s().history.past).toHaveLength(4);
    expect(s().moveDirection('id-2', -1).ok).toBe(true);
    expect(s().data?.directions.find((d) => d.id === 'id-2')?.order).toBe(0);
    expect(s().saveGroup('id-3', 'Важные').ok).toBe(true);
    expect(s().history.past).toHaveLength(6);
    s().undo();
    s().undo();
    expect(s().data?.groups[0]?.name).toBe('Главные');
    expect(s().data?.directions.find((d) => d.id === 'id-1')?.order).toBe(0);
    s().redo();
    expect(s().data?.directions.find((d) => d.id === 'id-2')?.order).toBe(0);
  });

  it('does not record a move at the end of the list', async () => {
    await openWithLayers();
    expect(s().moveDirection('id-2', 1).ok).toBe(true);
    expect(s().history.past).toHaveLength(4);
  });

  it('refuses a duplicate name', async () => {
    await openWithLayers();
    expect(s().saveDirection(null, 'еда')).toEqual({ ok: false, error: 'nameTaken' });
    expect(s().saveGroup(null, ' главные ')).toEqual({ ok: false, error: 'nameTaken' });
  });

  it('deleting a direction or group in use clears the references in one undo step', async () => {
    await openWithLayers();
    expect(s().deleteDirection('id-1').ok).toBe(true);
    expect(s().deleteGroup('id-3').ok).toBe(true);
    expect(s().data?.exhibitions[0]).toMatchObject({ directionId: null, groupIds: [] });
    s().undo();
    expect(s().data?.exhibitions[0]).toMatchObject({ directionId: null, groupIds: ['id-3'] });
    s().undo();
    expect(s().data?.exhibitions[0]).toMatchObject({ directionId: 'id-1', groupIds: ['id-3'] });
  });

  it('skips ids already used by directions and groups', async () => {
    await openWith();
    expect(s().saveGroup(null, 'A')).toEqual({ ok: true, id: 'id-1' });
    // Restart the generator: id-1 is taken by the group, so the direction gets id-2.
    idCounter = 0;
    expect(s().saveDirection(null, 'B')).toEqual({ ok: true, id: 'id-2' });
    idCounter = 0;
    expect(s().saveExhibition(null, { ...exhibitionDraftFor('C') })).toEqual({
      ok: true,
      id: 'id-3',
    });
  });

  it('saves the layer filter without an undo step, in panel order', async () => {
    await openWithLayers();
    const before = s().history.past.length;
    s().setLayers({ directionIds: [null, 'id-1'], groupIds: [], cities: ['москва'] });
    expect(layers()).toEqual({ directionIds: ['id-1', null], groupIds: [], cities: ['Москва'] });
    expect(s().history.past).toHaveLength(before);
    await vi.advanceTimersByTimeAsync(800);
    expect(onDisk().settings.layers).toEqual(layers());
  });

  it('drops filter entries that no longer exist, also through undo', async () => {
    await openWithLayers();
    s().setLayers({ directionIds: ['id-1', 'id-2'], groupIds: ['id-3'], cities: ['Москва'] });
    s().deleteDirection('id-1');
    s().deleteEvent('ev-a');
    expect(layers()).toEqual({ directionIds: ['id-2'], groupIds: ['id-3'], cities: [] });
    s().undo();
    s().undo();
    // Settings are not undone (SPEC 4.3): the direction is back, its checkbox is not.
    expect(s().data?.directions.some((d) => d.id === 'id-1')).toBe(true);
    expect(layers()).toEqual({ directionIds: ['id-2'], groupIds: ['id-3'], cities: [] });
  });

  it('drops stale entries of a loaded file', async () => {
    await openWith({
      ...base,
      settings: {
        ...base.settings,
        layers: { directionIds: ['gone', null], groupIds: ['gone'], cities: ['Нигде', 'Москва'] },
      },
    });
    expect(layers()).toEqual({ directionIds: [null], groupIds: [], cities: ['Москва'] });
  });

  it('applies the filter read-only without writing it', async () => {
    await openWith(base, { newer: true });
    s().setLayers({ directionIds: [null], groupIds: [], cities: [] });
    expect(layers()?.directionIds).toEqual([null]);
    await vi.advanceTimersByTimeAsync(800);
    expect(onDisk().settings.layers.directionIds).toEqual([]);
    expect(hasUnsavedChanges(s())).toBe(false);
  });
});

describe('logo import (SPEC 5.12)', () => {
  const LOGO = { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', width: 60, height: 30 };
  const s = () => store.getState();
  const logoOf = (id: string) => s().data?.exhibitions.find((x) => x.id === id)?.logo ?? null;

  it('sets every logo in one undo step and saves it', async () => {
    const first = base.exhibitions[0];
    if (first === undefined) throw new Error('fixture has no exhibition');
    const two = { ...base, exhibitions: [first, { ...first, id: 'ex-b', name: 'Вторая' }] };
    await openWith(two);
    const ids = two.exhibitions.map((x) => x.id);
    const before = ids.map(logoOf);
    s().applyLogos(new Map(ids.map((id) => [id, LOGO])));
    expect(ids.map(logoOf)).toEqual(ids.map(() => LOGO));
    await vi.advanceTimersByTimeAsync(800);
    expect(onDisk().exhibitions.map((x) => x.logo)).toEqual(ids.map(() => LOGO));
    s().undo();
    expect(ids.map(logoOf)).toEqual(before);
    expect(canUndo(s())).toBe(false);
    s().redo();
    expect(ids.map(logoOf)).toEqual(ids.map(() => LOGO));
  });

  it('records nothing for an empty map', async () => {
    await openWith();
    s().applyLogos(new Map());
    expect(canUndo(s())).toBe(false);
    expect(hasUnsavedChanges(s())).toBe(false);
  });

  it('is refused while read-only', async () => {
    await openWith(base, { newer: true });
    expect(s().readOnly).toBe('newerVersion');
    expect(() => {
      s().applyLogos(new Map([[base.exhibitions[0]?.id ?? '', LOGO]]));
    }).toThrow();
  });
});
