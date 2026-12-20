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
  splitSettings,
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
import { SignInError, type Session, type SignedInUser } from '../firebase/session.ts';
import { parseDataFile, serializeDataFile, type ParseResult } from '../storage/schema.ts';
import type { LoadResult, Storage } from '../storage/Storage.ts';
import { createAutosave, stampForSave, type AutosaveState, type SaveError } from './autosave.ts';
import { todayISO, type Clock } from './clock.ts';
import { createConnectivityMonitor } from './connectivity.ts';
import { beforeImportFileName, exportFileName, invalidFileName } from './fileNames.ts';
import { runStartup, type StartupErrorReason, type Timers } from './startup.ts';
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

export type Phase =
  | { kind: 'loading' }
  /** Nobody is signed in (SPEC 5.13). `error`: the last sign-in attempt failed. */
  | { kind: 'login'; signingIn: boolean; error: SignInError | null }
  /** Signed in (`user`) but not allowed by the security rules (SPEC 4.10, 5.13). */
  | { kind: 'noAccess' }
  /**
   * The stored data failed validation (SPEC 4.4); it is never overwritten by autosave. `raw`: the
   * documents as read, downloaded before a file replaces them.
   */
  | { kind: 'invalid'; issues: readonly string[]; raw: unknown }
  /**
   * A start-up step failed or timed out (SPEC 4.10). `details`: technical English text, shown
   * collapsed. `reload`: «Повторить» reloads the page (the app's own code did not load).
   */
  | { kind: 'error'; error: StartupErrorReason; details: string; reload: boolean }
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
  /** The signed-in account; null on the login screen and before the session is restored. */
  user: SignedInUser | null;
  /**
   * Why the login screen shows a notice, until the next sign-in: the last «Выйти» could not
   * clear the local cache (SPEC 4.6), or this tab followed «Выйти» in another tab (5.13).
   */
  loginNotice: LoginNotice | null;
  /**
   * No connection to Firestore (SPEC 4.6): the data is read-only, personal settings still work and
   * are written when the connection is back.
   */
  offline: boolean;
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

  /**
   * Start-up (SPEC 4.10): loads the app, restores the session, seeds an empty database once (4.2),
   * then loads the data (4.4); every step with a timeout.
   */
  init: () => Promise<void>;
  /**
   * «Повторить» on the error and invalid-data screens: runs the start-up again, or reloads the
   * page when the app's own code did not load.
   */
  retry: () => Promise<void>;
  /** «Войти через Google» (SPEC 5.13): the popup, then the start-up. */
  signIn: () => Promise<void>;
  /**
   * «Выйти» (SPEC 5.13): saves pending changes first; when they cannot be saved it changes nothing
   * and returns 'unsaved', so the UI can ask. `discard: true` signs out anyway. Signing out clears
   * the local cache (4.6) and reloads the page, which shows the login screen.
   */
  signOut: (options?: { discard?: boolean }) => Promise<'unsaved' | 'signedOut'>;
  /**
   * «Загрузить из файла» on the invalid-data screen (SPEC 4.4): downloads the stored documents,
   * then writes `data` over them. Nothing changes when the download fails; a failed write throws.
   */
  replaceInvalidData: (data: DataFile) => Promise<void>;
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

/** A notice on the login screen after a sign-out (SPEC 4.6, 5.13). */
export type LoginNotice = 'cacheKept' | 'otherTab';

/** A stored notice, or null for anything else. */
export function toLoginNotice(value: string | null): LoginNotice | null {
  return value === 'cacheKept' || value === 'otherTab' ? value : null;
}

export interface StoreDeps {
  storage: Storage;
  session: Session;
  /** Loads the code behind the session and storage (start-up step "load the app", SPEC 4.10). */
  prepare?: () => Promise<void>;
  /** Reloads the page: after signing out, and «Повторить» when the app's code did not load. */
  reload?: () => void;
  /**
   * Keeps the login screen's notice across the sign-out reload (SPEC 4.6, 5.13): `save` before
   * the reload, `take` once at start (returns and forgets it).
   */
  loginNotice?: { save: (notice: LoginNotice) => void; take: () => LoginNotice | null };
  /** Timers for the start-up timeouts and the connection checks; default the global ones. */
  timers?: Timers;
  /** `navigator.onLine`; default always true. */
  isBrowserOnline?: () => boolean;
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

/** True when the state allows data edits: not read-only, not offline (SPEC 4.4, 4.6). */
export function isWritable(s: CalendarState): boolean {
  return s.phase.kind === 'ready' && s.readOnly === null && !s.offline && s.data !== null;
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

const GLOBAL_TIMERS: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (id) => {
    clearTimeout(id as ReturnType<typeof setTimeout>);
  },
};

export function createCalendarStore(deps: StoreDeps): CalendarStore {
  const { storage, session, clock, appVersion } = deps;
  const timers = deps.timers ?? GLOBAL_TIMERS;
  const reload =
    deps.reload ??
    (() => {
      throw new Error('No page reload in this environment');
    });
  /** Set inside the store: a save that failed for lack of a connection makes the app offline. */
  let reportOffline: () => void = () => undefined;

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

    /** Counts start-up runs: the outcome of an older run (e.g. timed out) is ignored. */
    let attempts = 0;

    /** SPEC 4.10: start-up steps with timeouts, each ending on a screen with a way out. */
    async function start(): Promise<void> {
      const attempt = ++attempts;
      connectivity.dispose();
      connectivity = newConnectivity();
      // Counters reset, so a migrated load's save-back is always seen as a change (enterReady).
      set({
        phase: { kind: 'loading' },
        data: null,
        offline: false,
        revision: 0,
        savedRevision: 0,
        personalRevision: 0,
        savedPersonalRevision: 0,
        saveError: null,
        personalSaveFailed: false,
      });
      const outcome = await runStartup({
        prepare: deps.prepare ?? (() => Promise.resolve()),
        session,
        storage,
        buildSeed: () => {
          const now = clock.now();
          return deps.loadSeed({
            currentYear: currentYear(),
            appVersion,
            savedAt: new Date(now).toISOString(),
          });
        },
        timers,
      });
      if (attempt !== attempts) return;
      switch (outcome.kind) {
        case 'ready':
          set({ user: outcome.user });
          enterLoaded(outcome.result);
          return;
        case 'login':
          set({ user: null, phase: { kind: 'login', signingIn: false, error: null } });
          return;
        case 'noAccess':
          set({ user: outcome.user, phase: { kind: 'noAccess' } });
          return;
        case 'invalid':
          set({
            user: outcome.user,
            phase: { kind: 'invalid', issues: outcome.issues, raw: outcome.raw },
          });
          return;
        case 'error':
          set({
            user: outcome.user,
            phase: {
              kind: 'error',
              error: outcome.reason,
              details: outcome.details,
              reload: outcome.reload,
            },
          });
      }
    }

    /** A load result becomes the open data; data from the local cache opens offline (4.6). */
    function enterLoaded(result: LoadResult) {
      enterReady(result.data, result.readOnly, result.migratedFrom !== null);
      if (result.fromCache) goOffline();
    }

    /** SPEC 4.6: read-only until the connection is back; checks for it start now. */
    function goOffline() {
      if (get().phase.kind !== 'ready') return;
      set({ offline: true });
      connectivity.goOffline();
    }

    /**
     * Back online (SPEC 4.6): pending changes are saved (with the revision check, so the conflict
     * dialog may follow); without any, the data is read again from the server.
     */
    async function backOnline() {
      set({ offline: false });
      if (hasUnsavedChanges(get())) {
        await autosave.flush();
        return;
      }
      try {
        const result = await storage.load();
        const s = get();
        if (s.phase.kind !== 'ready' || hasUnsavedChanges(s)) return;
        const data = withPrunedLayers(result.data);
        // The year and format on screen stay; undo steps would bring back older data.
        set({
          data,
          readOnly: result.readOnly,
          lastSavedAt: storage.info().lastSavedAt,
          history: EMPTY_HISTORY,
          editCount: s.editCount + 1,
        });
        if (result.fromCache) goOffline();
      } catch (error: unknown) {
        console.error('Reading the data again failed', error);
      }
    }

    function newConnectivity() {
      return createConnectivityMonitor({
        check: () => storage.checkConnection(),
        isBrowserOnline: deps.isBrowserOnline ?? (() => true),
        timers,
        onOnline: () => void backOnline(),
      });
    }
    let connectivity = newConnectivity();
    reportOffline = goOffline;

    session.onConnectivity((online) => {
      if (online) connectivity.browserOnline();
      else goOffline();
    });

    /** True from this window's own «Выйти» until the reload. */
    let signingOut = false;

    /** Stops autosave, the connection checks and a running start-up. */
    function stop() {
      attempts++;
      autosave.dispose();
      connectivity.dispose();
    }

    /** Reloads the page, which shows the login screen. */
    function reloadToLogin() {
      // Off the main screen: discarded changes no longer count, so the reload is not held up by
      // the page's "unsaved changes" warning.
      set({ phase: { kind: 'loading' }, data: null });
      reload();
    }

    // «Выйти» in another tab ends this tab's session too (SPEC 5.13): this tab follows to the
    // login screen; its unsaved changes are lost, as when signing out offline (4.6).
    session.onSignedOut(() => {
      if (signingOut || get().user === null || get().phase.kind === 'login') return;
      signingOut = true;
      stop();
      deps.loginNotice?.save('otherTab');
      reloadToLogin();
    });

    /** «Выйти» (SPEC 5.13). */
    async function signOut(discard: boolean): Promise<'unsaved' | 'signedOut'> {
      if (!discard && get().phase.kind === 'ready') {
        await autosave.flush();
        if (hasUnsavedChanges(get())) return 'unsaved';
      }
      signingOut = true;
      stop();
      try {
        const { cacheCleared } = await session.signOut();
        if (!cacheCleared) deps.loginNotice?.save('cacheKept');
      } catch (error: unknown) {
        console.error('Signing out failed', error);
      }
      reloadToLogin();
      return 'signedOut';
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
      user: null,
      // Taken once, at start: a later reload no longer shows it.
      loginNotice: deps.loginNotice?.take() ?? null,
      offline: false,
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

      async retry() {
        const { phase } = get();
        if (phase.kind === 'error' && phase.reload) {
          reload();
          return;
        }
        await start();
      },

      async signIn() {
        const { phase } = get();
        if (phase.kind !== 'login' || phase.signingIn) return;
        set({ phase: { kind: 'login', signingIn: true, error: null } });
        try {
          await session.signIn();
        } catch (error: unknown) {
          const signInError =
            error instanceof SignInError ? error : new SignInError('failed', String(error));
          if (signInError.kind === 'failed') console.error(error);
          set({ phase: { kind: 'login', signingIn: false, error: signInError } });
          return;
        }
        set({ loginNotice: null });
        await start();
      },

      signOut: (options) => signOut(options?.discard === true),

      async replaceInvalidData(data) {
        const { phase } = get();
        if (phase.kind !== 'invalid') return;
        const now = clock.now();
        // SPEC 4.4: the stored documents are downloaded first; if that fails, nothing changes.
        deps.download(invalidFileName(now), `${JSON.stringify(phase.raw ?? null, null, 2)}\n`);
        const stamped = stampForSave(data, now, appVersion);
        await storage.save(stamped, { force: true });
        enterReady(stamped, null);
        try {
          await storage.savePersonal(splitSettings(stamped.settings).personal);
        } catch (error: unknown) {
          // Written by the next personal-settings save instead.
          console.error('Saving the personal settings failed', error);
          set({ personalRevision: get().personalRevision + 1, personalSaveFailed: true });
        }
      },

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
      return { ...s, canSave: s.phase.kind === 'ready' && s.readOnly === null && !s.offline };
    },
    set: (patch) => {
      store.setState(patch);
    },
    storage,
    clock,
    appVersion,
    ...(deps.autosaveDelayMs === undefined ? {} : { delayMs: deps.autosaveDelayMs }),
    onOffline: () => {
      reportOffline();
    },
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
