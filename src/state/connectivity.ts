// Offline detection (SPEC 4.6). The app goes offline when the browser reports no network, a load
// comes from the local cache or a write fails because Firestore cannot be reached. It is online
// again only when the browser reports a network AND a read of `data/main` from the server succeeds;
// while offline that is checked every 10 s and at once on the browser's `online` event.
import type { Timers } from './startup.ts';

export const RECHECK_INTERVAL_MS = 10_000;

export interface ConnectivityDeps {
  /** A read from the server: true when it answered (Storage.checkConnection). */
  check: () => Promise<boolean>;
  /** `navigator.onLine`; always true where there is no browser. */
  isBrowserOnline: () => boolean;
  timers: Timers;
  /** Called once per way back online. */
  onOnline: () => void;
  intervalMs?: number;
}

export interface ConnectivityMonitor {
  /** The app is offline from now on; starts checking for the way back. */
  goOffline(): void;
  /** The browser reports a network again: check now. */
  browserOnline(): void;
  readonly offline: boolean;
  dispose(): void;
}

export function createConnectivityMonitor(deps: ConnectivityDeps): ConnectivityMonitor {
  const interval = deps.intervalMs ?? RECHECK_INTERVAL_MS;
  let offline = false;
  let timer: unknown = null;
  let checking = false;
  let disposed = false;

  function stopTimer() {
    if (timer !== null) deps.timers.clearTimeout(timer);
    timer = null;
  }

  function scheduleCheck() {
    stopTimer();
    if (disposed) return;
    timer = deps.timers.setTimeout(() => {
      timer = null;
      void checkNow();
    }, interval);
  }

  /** Read through a function: the state may change while a check is awaited. */
  const waiting = () => offline && !disposed;

  async function checkNow(): Promise<void> {
    if (!waiting() || checking) return;
    checking = true;
    let back = false;
    try {
      back = deps.isBrowserOnline() && (await deps.check());
    } catch (error: unknown) {
      console.warn('Connection check failed', error);
    } finally {
      checking = false;
    }
    if (!waiting()) return;
    if (back) {
      offline = false;
      stopTimer();
      deps.onOnline();
    } else {
      scheduleCheck();
    }
  }

  return {
    goOffline() {
      if (disposed) return;
      if (!offline) {
        offline = true;
        scheduleCheck();
      }
    },
    browserOnline() {
      void checkNow();
    },
    get offline() {
      return offline;
    },
    dispose() {
      disposed = true;
      stopTimer();
    },
  };
}
