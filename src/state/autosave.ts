// Autosave (SPEC 4.3), two channels with the same 800 ms debounce:
// - data: the shared data (`data/main` and the images), a revision-checked save. A failed save
//   keeps the data in memory and is retried on the next change; a conflict stops it until the
//   user decides.
// - personal: the signed-in user's view settings (`users/{uid}`), a plain write that never
//   conflicts (Decision 33).
import { splitSettings } from '../domain/settings.ts';
import type { DataFile } from '../domain/types.ts';
import { ExternalChangeError, StorageError } from '../storage/errors.ts';
import type { Storage } from '../storage/Storage.ts';
import type { Clock } from './clock.ts';

export const AUTOSAVE_DELAY_MS = 800;

export type SaveError = 'failed' | 'tooLarge' | 'conflict';

/** The part of the store autosave reads and writes. */
export interface AutosaveState {
  data: DataFile | null;
  /** Saving is allowed only in this state. */
  canSave: boolean;
  /** Incremented on every change of the shared data (edits, undo, shared settings). */
  revision: number;
  /** `revision` last written. */
  savedRevision: number;
  /** Incremented on every change of the personal settings. */
  personalRevision: number;
  /** `personalRevision` last written. */
  savedPersonalRevision: number;
  saving: boolean;
  saveError: SaveError | null;
  /** The last personal-settings write failed; retried on the next change. */
  personalSaveFailed: boolean;
  lastSavedAt: number | null;
}

export interface AutosaveDeps {
  get: () => AutosaveState;
  set: (patch: Partial<AutosaveState>) => void;
  storage: Storage;
  clock: Clock;
  appVersion: string;
  delayMs?: number;
  /**
   * A write failed because Firestore cannot be reached (SPEC 4.6): the change stays pending, no
   * save error is shown, and the app goes offline until the connection is back.
   */
  onOffline?: () => void;
}

export interface Autosave {
  /** Restarts the debounce timer of the shared data. */
  schedule(): void;
  /** Restarts the debounce timer of the personal settings. */
  schedulePersonal(): void;
  /** Saves pending changes of both channels now and waits for the writes. */
  flush(): Promise<void>;
  /** Writes this window's data over another client's save (conflict: «Перезаписать»). */
  overwrite(): Promise<void>;
  dispose(): void;
}

/** Stamps the save time and the app version (SPEC 4.1). */
export function stampForSave(data: DataFile, nowMs: number, appVersion: string): DataFile {
  return { ...data, savedAt: new Date(nowMs).toISOString(), appVersion };
}

function isOffline(error: unknown): boolean {
  return error instanceof StorageError && error.kind === 'offline';
}

function saveErrorOf(error: unknown): SaveError {
  if (error instanceof ExternalChangeError) return 'conflict';
  if (error instanceof StorageError && error.kind === 'tooLarge') return 'tooLarge';
  return 'failed';
}

interface Channel {
  schedule: () => void;
  run: (force: boolean) => Promise<void>;
  dispose: () => void;
}

/** One debounced writer: at most one write at a time; changes made meanwhile get their own. */
function createChannel(
  delay: number,
  pending: (force: boolean) => { from: number } | null,
  write: (force: boolean, revision: number) => Promise<boolean>,
  current: () => number,
): Channel {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<boolean> | null = null;

  function clearTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function schedule() {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void run(false);
    }, delay);
  }

  async function run(force: boolean): Promise<void> {
    clearTimer();
    while (inFlight !== null) await inFlight;
    const p = pending(force);
    if (p === null) return;
    inFlight = write(force, p.from);
    let ok: boolean;
    try {
      ok = await inFlight;
    } finally {
      inFlight = null;
    }
    if (ok && current() !== p.from) schedule();
  }

  return { schedule, run, dispose: clearTimer };
}

export function createAutosave(deps: AutosaveDeps): Autosave {
  const { get, set, storage, clock, appVersion } = deps;
  const delay = deps.delayMs ?? AUTOSAVE_DELAY_MS;
  let writing = 0;

  function begin() {
    writing++;
    set({ saving: true });
  }

  function end() {
    writing--;
    if (writing === 0) set({ saving: false });
  }

  const data = createChannel(
    delay,
    (force) => {
      const s = get();
      if (!s.canSave || s.data === null) return null;
      if (!force && (s.saveError === 'conflict' || s.revision === s.savedRevision)) return null;
      return { from: s.revision };
    },
    async (force, revision) => {
      const s = get();
      if (s.data === null) return false;
      begin();
      try {
        await storage.save(stampForSave(s.data, clock.now(), appVersion), { force });
        set({ savedRevision: revision, saveError: null, lastSavedAt: storage.info().lastSavedAt });
        return true;
      } catch (error: unknown) {
        if (isOffline(error)) {
          deps.onOffline?.();
          return false;
        }
        const saveError = saveErrorOf(error);
        if (saveError !== 'conflict') console.error('Autosave failed', error);
        set({ saveError });
        return false;
      } finally {
        end();
      }
    },
    () => get().revision,
  );

  const personal = createChannel(
    delay,
    () => {
      const s = get();
      if (!s.canSave || s.data === null) return null;
      if (s.personalRevision === s.savedPersonalRevision) return null;
      return { from: s.personalRevision };
    },
    async (_force, revision) => {
      const s = get();
      if (s.data === null) return false;
      begin();
      try {
        await storage.savePersonal(splitSettings(s.data.settings).personal);
        set({ savedPersonalRevision: revision, personalSaveFailed: false });
        return true;
      } catch (error: unknown) {
        if (isOffline(error)) {
          deps.onOffline?.();
          return false;
        }
        console.error('Saving the personal settings failed', error);
        set({ personalSaveFailed: true });
        return false;
      } finally {
        end();
      }
    },
    () => get().personalRevision,
  );

  return {
    schedule: data.schedule,
    schedulePersonal: personal.schedule,
    flush: async () => {
      await Promise.all([data.run(false), personal.run(false)]);
    },
    overwrite: () => data.run(true),
    dispose: () => {
      data.dispose();
      personal.dispose();
    },
  };
}
