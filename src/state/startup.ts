// Start-up steps (SPEC 4.10): load the app → restore the session → seed an empty database (4.2) and
// load the data (4.4). Every step has error handling and a timeout, so start-up always ends in an
// outcome with a way out and never stays on «Загрузка…» (issue #19). Pure apart from the injected
// timers.
import type { DataFile } from '../domain/types.ts';
import type { Session, SignedInUser } from '../firebase/session.ts';
import { DataFileError, StorageError } from '../storage/errors.ts';
import type { LoadResult, Storage } from '../storage/Storage.ts';
import { AppLoadError } from './lazyBackend.ts';

/** SPEC 4.10: the longest any start-up step may take. */
export const STEP_TIMEOUT_MS = 15_000;

export type StartupStep = 'app' | 'session' | 'data';

export class StepTimeoutError extends Error {
  override readonly name = 'StepTimeoutError';
  constructor(readonly step: StartupStep) {
    super(`Start-up step "${step}" took longer than ${String(STEP_TIMEOUT_MS / 1000)} s`);
  }
}

export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

/** Rejects with `StepTimeoutError` when `promise` takes longer than `ms`. */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  step: StartupStep,
  timers: Timers,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = timers.setTimeout(() => {
      reject(new StepTimeoutError(step));
    }, ms);
    promise.then(
      (value) => {
        timers.clearTimeout(id);
        resolve(value);
      },
      (error: unknown) => {
        timers.clearTimeout(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** Why the start-up error screen is shown (SPEC 4.10). */
export type StartupErrorReason = 'offline' | 'denied' | 'timeout' | 'failed';

export type StartupOutcome =
  | { kind: 'ready'; user: SignedInUser; result: LoadResult }
  /** Nobody is signed in (SPEC 5.13). */
  | { kind: 'login' }
  /** Signed in, but the rules deny the account (SPEC 4.10, 5.13). */
  | { kind: 'noAccess'; user: SignedInUser }
  /** The stored data fails validation (SPEC 4.4). */
  | { kind: 'invalid'; user: SignedInUser; issues: readonly string[]; raw: unknown }
  /**
   * `details`: technical English text, shown collapsed. `reload`: the app's own code failed to
   * load, so «Повторить» reloads the page. `user`: when the session was restored already, so
   * «Выйти» can be offered.
   */
  | {
      kind: 'error';
      reason: StartupErrorReason;
      details: string;
      reload: boolean;
      user: SignedInUser | null;
    };

export interface StartupDeps {
  /** Loads the app's code for the session and storage (the Firebase chunk). */
  prepare: () => Promise<void>;
  session: Session;
  storage: Storage;
  /** Builds the seed; called only when the database is empty (SPEC 4.2). */
  buildSeed: () => Promise<DataFile>;
  timers: Timers;
  timeoutMs?: number;
}

function detailsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorOutcome(error: unknown, user: SignedInUser | null): StartupOutcome {
  const details = detailsOf(error);
  const outcome = { kind: 'error', details, user, reload: false } as const;
  if (error instanceof StepTimeoutError) {
    return { ...outcome, reason: 'timeout', reload: error.step === 'app' };
  }
  if (error instanceof AppLoadError) return { ...outcome, reason: 'failed', reload: true };
  if (error instanceof StorageError && (error.kind === 'offline' || error.kind === 'denied')) {
    return { ...outcome, reason: error.kind };
  }
  return { ...outcome, reason: 'failed' };
}

/** Seeds an empty database, then loads; offline the seed check is skipped for the cache. */
async function loadData(deps: StartupDeps): Promise<LoadResult> {
  try {
    await deps.storage.seedIfEmpty(deps.buildSeed);
  } catch (error: unknown) {
    // SPEC 4.6: without a connection the load may still find the data in the local cache.
    if (!(error instanceof StorageError && error.kind === 'offline')) throw error;
  }
  return deps.storage.load();
}

export async function runStartup(deps: StartupDeps): Promise<StartupOutcome> {
  const ms = deps.timeoutMs ?? STEP_TIMEOUT_MS;
  const step = <T>(promise: Promise<T>, name: StartupStep) =>
    withTimeout(promise, ms, name, deps.timers);

  let user: SignedInUser | null;
  try {
    await step(deps.prepare(), 'app');
    user = await step(deps.session.restore(), 'session');
  } catch (error: unknown) {
    console.error(error);
    return errorOutcome(error, null);
  }
  if (user === null) return { kind: 'login' };

  try {
    const result = await step(loadData(deps), 'data');
    return { kind: 'ready', user, result };
  } catch (error: unknown) {
    if (error instanceof DataFileError && error.kind === 'invalid') {
      return { kind: 'invalid', user, issues: error.issues, raw: error.raw };
    }
    if (error instanceof StorageError && error.kind === 'denied') return { kind: 'noAccess', user };
    console.error(error);
    return errorOutcome(error, user);
  }
}
