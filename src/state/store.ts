// Zustand store (SPEC 6.1): the start-up phases, the data, autosave state and the selected year
// and format. The UI reaches data only here; this store reaches stored data only through the
// Storage interface (CLAUDE.md). Data edits go through pure functions of domain/editing.ts
// and are recorded in the undo history (SPEC 5.6).
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  deleteCountry,
  deleteDirection,
  deleteEvent,
  deleteExhibition,
  deleteGroup,
  deleteHoliday,
  fillBelarusHolidays,
  moveDirection,
  saveCountry,
  saveDirection,
  saveEvent,
  saveExhibition,
  saveGroup,
  saveHoliday,
  type CountryDraft,
  type EditError,
  type EditResult,
  type EventDraft,
  type ExhibitionDraft,
} from '../domain/editing.ts';
import { pruneLayers } from '../domain/layers.ts';
import { applyLogos } from '../domain/logoImport.ts';
import {
  pushRecentColor,
  startView,
  type Preferences,
  type SharedSettings,
} from '../domain/settings.ts';
import type {
  DataFile,
  FormatId,
  Holiday,
  Id,
  ImageData,
  ISODate,
  Layers,
} from '../domain/types.ts';
import { DataFileError, StorageError } from '../storage/errors.ts';
import { parseDataFile, serializeDataFile, type ParseResult } from '../storage/schema.ts';
import type { Storage } from '../storage/Storage.ts';
import { createAutosave, stampForSave, type AutosaveState, type SaveError } from './autosave.ts';
import { todayISO, type Clock } from './clock.ts';
import { beforeImportFileName, exportFileName } from './fileNames.ts';
import {
  EMPTY_HISTORY,
  record,
  redoStep,
  snapshotOf,
  undoStep,
  type History,
  type Step,
} from './history.ts';

/** Years the toolbar accepts. Orthodox Easter (holidays) is defined for 1900–2099. */
export const MIN_YEAR = 2000;
export const MAX_YEAR = 2098;

export function clampYear(year: number): number {
  return Math.min(MAX_YEAR, Math.max(MIN_YEAR, Math.round(year)));
}

/** Why the start-up stopped (SPEC 4.10); the full error screen comes in M11. */
export type StartupErrorKind = 'offline' | 'denied' | 'failed';

export type Phase =
  | { kind: 'loading' }
  /** The stored data failed validation (SPEC 4.4); it is never overwritten. */
  | { kind: 'invalid'; issues: readonly string[] }
  /** `details`: technical English text, shown collapsed. */
  | { kind: 'error'; error: StartupErrorKind; details: string }
  | { kind: 'ready' };

export type ReadOnlyReason = 'newerVersion';

/** Result of an editing action: the id of the saved item, or why it was refused. */
export type EditOutcome = { ok: true; id: Id } | { ok: false; error: EditError };

export interface SaveEventInput {
  /** null: a new event. */
  id: Id | null;
  draft: EventDraft;
  /**
   * "Создать выставку «…»" (SPEC 5.4): the exhibition is created from the event's values in the
   * same undo step; `draft.exhibitionId` is ignored.
   */
  newExhibitionName?: string;
}

export interface CalendarState {
  phase: Phase;
  /** Non-null in the `ready` phase. */
  data: DataFile | null;
  year: number;
  format: FormatId;
  readOnly: ReadOnlyReason | null;
  lastSavedAt: number | null;
  /** Shared data changes (edits, undo, shared settings); saved with a revision check. */
  revision: number;
  savedRevision: number;
  /** Personal settings changes (Decision 33); saved to the user's own document. */
  personalRevision: number;
  savedPersonalRevision: number;
  saving: boolean;
  saveError: SaveError | null;
  personalSaveFailed: boolean;
  history: History;
  /** Incremented on every data edit, undo and redo (not on year / format changes). */
  editCount: number;

  /** Start-up (SPEC 4.10): seeds an empty database once (4.2), then loads the data (4.4). */
  init: () => Promise<void>;
  /** «Повторить» on the error and invalid-data screens: runs the start-up again. */
  retry: () => Promise<void>;
  setYear: (year: number) => void;
  setFormat: (format: FormatId) => void;
  /**
   * Settings dialog (SPEC 5.10): saved, never an undo step. The shared settings are ignored while
   * read-only; the personal ones still apply.
   */
  updatePreferences: (patch: Partial<Preferences>) => void;
  /**
   * Puts a colour first in «Последние цвета» (SPEC 5.4); not an undo step. Saving an event or an
   * exhibition does this itself; the settings dialog calls it for a custom weekend tint on close.
   */
  rememberColor: (hex: string) => void;
  /**
   * «Слои» (SPEC 5.11): a personal setting, never an undo step. Works read-only too, like the
   * year and format: the filter then applies to this window only and is not written.
   */
  setLayers: (layers: Layers) => void;
  /** Parses a file picked for import (SPEC 4.7); nothing changes until `importData`. */
  readImportFile: (text: string) => ParseResult;
  /**
   * Replaces the data in one undo step (SPEC 4.7), after downloading the current data. Nothing
   * changes when that download fails.
   */
  importData: (data: DataFile) => Promise<void>;
  resolveConflict: (choice: 'reload' | 'overwrite') => Promise<void>;
  /** Saves pending changes now (save error "retry", before leaving the page). */
  flushSave: () => Promise<void>;
  /** JSON backup download of the current data (SPEC 4.3, 4.7). */
  exportSnapshot(): { fileName: string; text: string } | null;

  saveEvent: (input: SaveEventInput) => EditOutcome;
  deleteEvent: (id: Id) => EditOutcome;
  saveExhibition: (id: Id | null, draft: ExhibitionDraft) => EditOutcome;
  deleteExhibition: (id: Id) => EditOutcome;
  saveCountry: (id: Id | null, draft: CountryDraft) => EditOutcome;
  deleteCountry: (id: Id) => EditOutcome;
  /** null id adds a direction at the end of the list (SPEC 5.5). */
  saveDirection: (id: Id | null, name: string) => EditOutcome;
  moveDirection: (id: Id, delta: -1 | 1) => EditOutcome;
  /** Clears the direction on its exhibitions in the same undo step (SPEC 4.1). */
  deleteDirection: (id: Id) => EditOutcome;
  saveGroup: (id: Id | null, name: string) => EditOutcome;
  /** Removes the group from its exhibitions in the same undo step (SPEC 4.1). */
  deleteGroup: (id: Id) => EditOutcome;
  /** `previousDate` null adds a holiday; otherwise the holiday at that date is changed. */
  saveHoliday: (previousDate: ISODate | null, holiday: Holiday) => EditError | null;
  deleteHoliday: (date: ISODate) => EditError | null;
  /** Adds the default Belarus holidays of a year; returns how many were added (SPEC 5.8). */
  fillHolidays: (year: number) => number;
  /** «Импорт логотипов (ZIP)» «Применить» (SPEC 5.12): sets all the logos in one undo step. */
  applyLogos: (logos: ReadonlyMap<Id, ImageData>) => void;
  undo: () => void;
  redo: () => void;
}

export type CalendarStore = StoreApi<CalendarState>;

export interface SeedRequest {
  currentYear: number;
  appVersion: string;
  savedAt: string;
}

export interface StoreDeps {
  storage: Storage;
  clock: Clock;
  appVersion: string;
  /** Seed data, loaded lazily so it stays out of the main bundle (SPEC 4.2). */
  loadSeed: (request: SeedRequest) => Promise<DataFile>;
  /** Random id generator for new items (SPEC 4.1). */
  newId: () => Id;
  /** Starts a JSON file download (the automatic download before an import, SPEC 4.7). */
  download: (fileName: string, text: string) => void;
  autosaveDelayMs?: number;
}

/** The settings that change the printout and are shared by all users (Decision 33). */
const SHARED_KEYS: readonly (keyof SharedSettings)[] = ['weekendTint', 'heldMark'];

/** True when the state allows data edits. */
export function isWritable(s: CalendarState): boolean {
  return s.phase.kind === 'ready' && s.readOnly === null && s.data !== null;
}

export function canUndo(s: CalendarState): boolean {
  return isWritable(s) && s.history.past.length > 0;
}

export function canRedo(s: CalendarState): boolean {
  return isWritable(s) && s.history.future.length > 0;
}

export function hasUnsavedChanges(s: CalendarState): boolean {
  return (
    s.phase.kind === 'ready' &&
    s.readOnly === null &&
    (s.revision !== s.savedRevision || s.personalRevision !== s.savedPersonalRevision)
  );
}

/**
 * The data with its layer filter cleaned of entries that no longer exist (SPEC 5.11); the same
 * object when nothing is stale. Applied whenever the data changes, so the stored filter always
 * equals the one in effect. Settings are not part of undo (4.3), so an undone delete does not
 * bring a dropped filter entry back.
 */
export function withPrunedLayers(data: DataFile): DataFile {
  const layers = pruneLayers(data);
  return layers === data.settings.layers
    ? data
    : { ...data, settings: { ...data.settings, layers } };
}

export function createCalendarStore(deps: StoreDeps): CalendarStore {
  const { storage, clock, appVersion } = deps;

  const store = createStore<CalendarState>()((set, get) => {
    /** The calendar year of the injected clock; domain code gets it passed in (CLAUDE.md). */
    function currentYear(): number {
      return Number(todayISO(new Date(clock.now())).slice(0, 4));
    }

    /**
     * `migrated`: the data was upgraded from an older schema version on load; it is saved back
     * once by autosave, with the revision check (SPEC 4.5). Not an undo step.
     */
    function enterReady(loaded: DataFile, readOnly: ReadOnlyReason | null, migrated = false) {
      const data = withPrunedLayers(loaded);
      const view = startView(data.settings, currentYear());
      set({
        phase: { kind: 'ready' },
        data,
        year: clampYear(view.year),
        format: view.format,
        readOnly,
        lastSavedAt: storage.info().lastSavedAt,
        revision: migrated && readOnly === null ? 1 : 0,
        savedRevision: 0,
        personalRevision: 0,
        savedPersonalRevision: 0,
        saving: false,
        saveError: null,
        personalSaveFailed: false,
        history: EMPTY_HISTORY,
      });
    }

    function startupError(error: unknown): Phase {
      if (error instanceof DataFileError && error.kind === 'invalid') {
        return { kind: 'invalid', issues: error.issues };
      }
      console.error(error);
      const details = error instanceof Error ? error.message : String(error);
      if (error instanceof StorageError && (error.kind === 'offline' || error.kind === 'denied')) {
        return { kind: 'error', error: error.kind, details };
      }
      return { kind: 'error', error: 'failed', details };
    }

    /** SPEC 4.10: seed an empty database once (4.2), then load (4.4). */
    async function start(): Promise<void> {
      // Counters reset, so a migrated load's save-back is always seen as a change (enterReady).
      set({
        phase: { kind: 'loading' },
        data: null,
        revision: 0,
        savedRevision: 0,
        personalRevision: 0,
        savedPersonalRevision: 0,
        saveError: null,
        personalSaveFailed: false,
      });
      try {
        await storage.seedIfEmpty(() => {
          const now = clock.now();
          return deps.loadSeed({
            currentYear: currentYear(),
            appVersion,
            savedAt: new Date(now).toISOString(),
          });
        });
        const result = await storage.load();
        enterReady(result.data, result.readOnly, result.migratedFrom !== null);
      } catch (error: unknown) {
        set({ phase: startupError(error), data: null });
      }
    }

    /**
     * Applies a settings patch; only real changes count. Shared keys raise the data revision
     * (a revision-checked save), personal keys the personal revision (Decision 33).
     */
    function updateSettings(patch: Partial<DataFile['settings']>) {
      const s = get();
      if (s.data === null) return;
      const current = s.data.settings;
      const keys = (Object.keys(patch) as (keyof DataFile['settings'])[]).filter(
        (key) =>
          patch[key] !== undefined && JSON.stringify(patch[key]) !== JSON.stringify(current[key]),
      );
      if (keys.length === 0) return;
      const shared = keys.some((key) => (SHARED_KEYS as readonly string[]).includes(key));
      const personal = keys.some((key) => !(SHARED_KEYS as readonly string[]).includes(key));
      set({
        data: { ...s.data, settings: { ...current, ...patch } },
        revision: s.revision + (shared ? 1 : 0),
        personalRevision: s.personalRevision + (personal ? 1 : 0),
      });
    }

    /** Puts a colour first in the recent row (SPEC 5.4); not an undo step. */
    function rememberColor(hex: string) {
      const recent = get().data?.settings.recentColors;
      if (recent === undefined) return;
      const next = pushRecentColor(recent, hex);
      if (next.join() !== recent.join()) updateSettings({ recentColors: next });
    }

    /** Import replaces the data in one undoable step (SPEC 5.6), personal settings included. */
    function replaceData(loaded: DataFile) {
      const data = withPrunedLayers(loaded);
      const s = get();
      set({
        data,
        year: clampYear(data.settings.lastYear),
        format: data.settings.lastFormat,
        revision: s.revision + 1,
        personalRevision: s.personalRevision + 1,
        history: s.data === null ? s.history : record(s.history, snapshotOf(s.data)),
        editCount: s.editCount + 1,
      });
    }

    function requireWritable(): DataFile {
      const s = get();
      if (!isWritable(s) || s.data === null) {
        throw new Error('Data cannot be changed in this state');
      }
      return s.data;
    }

    /** Applies an edit as one undo step; an edit that changes nothing is not recorded. */
    function commit(before: DataFile, after: DataFile) {
      if (after === before) return;
      const s = get();
      set({
        data: withPrunedLayers({ ...after, settings: s.data?.settings ?? after.settings }),
        revision: s.revision + 1,
        history: record(s.history, snapshotOf(before)),
        editCount: s.editCount + 1,
      });
    }

    function applyStep(step: Step | null) {
      const s = get();
      if (step === null || s.data === null) return;
      set({
        data: withPrunedLayers({ ...s.data, ...step.snapshot }),
        history: step.history,
        revision: s.revision + 1,
        editCount: s.editCount + 1,
      });
    }

    /** A random id not used by any country, exhibition or event. */
    function uniqueId(data: DataFile): Id {
      const used = new Set<Id>([
        ...data.countries.map((c) => c.id),
        ...data.exhibitions.map((x) => x.id),
        ...data.events.map((e) => e.id),
        ...data.directions.map((d) => d.id),
        ...data.groups.map((g) => g.id),
      ]);
      let id = deps.newId();
      while (used.has(id)) id = deps.newId();
      return id;
    }

    function run(edit: (data: DataFile) => EditResult, id: Id): EditOutcome {
      const before = requireWritable();
      const result = edit(before);
      if (!result.ok) return result;
      commit(before, result.data);
      return { ok: true, id };
    }

    return {
      phase: { kind: 'loading' },
      data: null,
      year: MIN_YEAR,
      format: 'year',
      readOnly: null,
      lastSavedAt: null,
      revision: 0,
      savedRevision: 0,
      personalRevision: 0,
      savedPersonalRevision: 0,
      saving: false,
      saveError: null,
      personalSaveFailed: false,
      history: EMPTY_HISTORY,
      editCount: 0,

      init: start,
      retry: start,

      setYear(year) {
        if (!Number.isFinite(year)) return;
        const lastYear = clampYear(year);
        set({ year: lastYear });
        if (get().data?.settings.lastYear !== lastYear) updateSettings({ lastYear });
      },

      setFormat(format) {
        set({ format });
        if (get().data?.settings.lastFormat !== format) updateSettings({ lastFormat: format });
      },

      updatePreferences(patch) {
        const s = get();
        if (s.phase.kind !== 'ready' || s.data === null) return;
        // The shared settings change the stored data: not while read-only.
        const allowed = isWritable(s)
          ? patch
          : (Object.fromEntries(
              Object.entries(patch).filter(
                ([key]) => !(SHARED_KEYS as readonly string[]).includes(key),
              ),
            ) as Partial<Preferences>);
        updateSettings(allowed);
      },

      rememberColor(hex) {
        if (get().phase.kind === 'ready') rememberColor(hex);
      },

      setLayers(layers) {
        const { data } = get();
        if (data === null) return;
        const next = pruneLayers({ ...data, settings: { ...data.settings, layers } });
        updateSettings({ layers: next });
      },

      readImportFile: (text) => parseDataFile(text),

      async importData(data) {
        const current = requireWritable();
        const now = clock.now();
        // SPEC 4.7: the current data is downloaded first; if that fails, nothing is replaced.
        deps.download(
          beforeImportFileName(now),
          serializeDataFile(stampForSave(current, now, appVersion)),
        );
        replaceData(data);
        return Promise.resolve();
      },

      async resolveConflict(choice) {
        if (get().saveError !== 'conflict') return;
        if (choice === 'overwrite') {
          await autosave.overwrite();
          return;
        }
        // «Загрузить заново»: this window's unsaved changes are lost (SPEC 4.3).
        await start();
      },

      flushSave: () => autosave.flush(),

      exportSnapshot() {
        const { data } = get();
        if (data === null) return null;
        const now = clock.now();
        return {
          fileName: exportFileName(now),
          text: serializeDataFile(stampForSave(data, now, appVersion)),
        };
      },

      saveEvent({ id, draft, newExhibitionName }) {
        const before = requireWritable();
        let data = before;
        let eventDraft = draft;
        if (newExhibitionName !== undefined) {
          const exhibitionId = uniqueId(data);
          const created = saveExhibition(data, exhibitionId, {
            name: newExhibitionName,
            shortName: newExhibitionName,
            logo: null,
            defaultCity: draft.city,
            defaultCountryId: draft.countryId,
            defaultColor: draft.color,
            // SPEC 5.5: created from the event dialog with no direction and no groups.
            directionId: null,
            groupIds: [],
          });
          if (!created.ok) return created;
          data = created.data;
          eventDraft = { ...draft, exhibitionId };
        }
        const eventId = id ?? uniqueId(data);
        const result = saveEvent(data, eventId, eventDraft);
        if (!result.ok) return result;
        commit(before, result.data);
        rememberColor(eventDraft.color);
        return { ok: true, id: eventId };
      },

      deleteEvent: (id) => run((d) => deleteEvent(d, id), id),

      saveExhibition(id, draft) {
        const itemId = id ?? uniqueId(requireWritable());
        const outcome = run((d) => saveExhibition(d, itemId, draft), itemId);
        if (outcome.ok) rememberColor(draft.defaultColor);
        return outcome;
      },

      deleteExhibition: (id) => run((d) => deleteExhibition(d, id), id),

      saveCountry(id, draft) {
        const itemId = id ?? uniqueId(requireWritable());
        return run((d) => saveCountry(d, itemId, draft), itemId);
      },

      deleteCountry: (id) => run((d) => deleteCountry(d, id), id),

      saveDirection(id, name) {
        const itemId = id ?? uniqueId(requireWritable());
        return run((d) => saveDirection(d, itemId, name), itemId);
      },

      moveDirection: (id, delta) => run((d) => moveDirection(d, id, delta), id),

      deleteDirection: (id) => run((d) => deleteDirection(d, id), id),

      saveGroup(id, name) {
        const itemId = id ?? uniqueId(requireWritable());
        return run((d) => saveGroup(d, itemId, name), itemId);
      },

      deleteGroup: (id) => run((d) => deleteGroup(d, id), id),

      saveHoliday(previousDate, holiday) {
        const outcome = run((d) => saveHoliday(d, previousDate, holiday), holiday.date);
        return outcome.ok ? null : outcome.error;
      },

      deleteHoliday(date) {
        const outcome = run((d) => deleteHoliday(d, date), date);
        return outcome.ok ? null : outcome.error;
      },

      fillHolidays(year) {
        const before = requireWritable();
        const after = fillBelarusHolidays(before, year);
        commit(before, after);
        return after.holidays.length - before.holidays.length;
      },

      applyLogos(logos) {
        const before = requireWritable();
        commit(before, applyLogos(before, logos));
      },

      undo() {
        const s = get();
        if (!canUndo(s) || s.data === null) return;
        applyStep(undoStep(s.history, snapshotOf(s.data)));
      },

      redo() {
        const s = get();
        if (!canRedo(s) || s.data === null) return;
        applyStep(redoStep(s.history, snapshotOf(s.data)));
      },
    };
  });

  const autosave = createAutosave({
    get: (): AutosaveState => {
      const s = store.getState();
      return { ...s, canSave: s.phase.kind === 'ready' && s.readOnly === null };
    },
    set: (patch) => {
      store.setState(patch);
    },
    storage,
    clock,
    appVersion,
    ...(deps.autosaveDelayMs === undefined ? {} : { delayMs: deps.autosaveDelayMs }),
  });

  store.subscribe((s, prev) => {
    if (s.revision !== prev.revision && s.revision !== s.savedRevision) autosave.schedule();
    if (
      s.personalRevision !== prev.personalRevision &&
      s.personalRevision !== s.savedPersonalRevision
    ) {
      autosave.schedulePersonal();
    }
  });

  return store;
}
