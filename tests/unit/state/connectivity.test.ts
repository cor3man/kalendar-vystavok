// SPEC 4.6, 7.2 v2.0 (pure): offline state transitions.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createConnectivityMonitor,
  RECHECK_INTERVAL_MS,
  type ConnectivityDeps,
} from '../../../src/state/connectivity.ts';

const timers = {
  setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
  clearTimeout: (id: unknown) => {
    clearTimeout(id as ReturnType<typeof setTimeout>);
  },
};

let server: boolean;
let browser: boolean;
let onOnline: ReturnType<typeof vi.fn<() => void>>;
let check: ReturnType<typeof vi.fn<() => Promise<boolean>>>;

function monitor(overrides: Partial<ConnectivityDeps> = {}) {
  return createConnectivityMonitor({
    check,
    isBrowserOnline: () => browser,
    timers,
    onOnline,
    ...overrides,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  server = false;
  browser = true;
  onOnline = vi.fn<() => void>();
  check = vi.fn(() => Promise.resolve(server));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('connectivity monitor (SPEC 4.6)', () => {
  it('starts online and checks nothing', async () => {
    const m = monitor();
    expect(m.offline).toBe(false);
    m.browserOnline();
    await vi.advanceTimersByTimeAsync(3 * RECHECK_INTERVAL_MS);
    expect(check).not.toHaveBeenCalled();
  });

  it('checks every 10 s while offline and is back once the server answers', async () => {
    const m = monitor();
    m.goOffline();
    expect(m.offline).toBe(true);
    await vi.advanceTimersByTimeAsync(RECHECK_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(1);
    expect(m.offline).toBe(true);
    server = true;
    await vi.advanceTimersByTimeAsync(RECHECK_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(2);
    expect(m.offline).toBe(false);
    expect(onOnline).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3 * RECHECK_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('checks at once when the browser reports a network', async () => {
    const m = monitor();
    m.goOffline();
    server = true;
    m.browserOnline();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.offline).toBe(false);
    expect(onOnline).toHaveBeenCalledTimes(1);
  });

  it('stays offline while the browser reports no network, even if a read would work', async () => {
    const m = monitor();
    browser = false;
    server = true;
    m.goOffline();
    await vi.advanceTimersByTimeAsync(3 * RECHECK_INTERVAL_MS);
    expect(check).not.toHaveBeenCalled();
    expect(m.offline).toBe(true);
    browser = true;
    await vi.advanceTimersByTimeAsync(RECHECK_INTERVAL_MS);
    expect(m.offline).toBe(false);
  });

  it('keeps checking after a failed check', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    check.mockRejectedValueOnce(new Error('denied'));
    const m = monitor();
    m.goOffline();
    await vi.advanceTimersByTimeAsync(RECHECK_INTERVAL_MS);
    expect(m.offline).toBe(true);
    server = true;
    await vi.advanceTimersByTimeAsync(RECHECK_INTERVAL_MS);
    expect(m.offline).toBe(false);
  });

  it('runs one check at a time', async () => {
    let answer: (ok: boolean) => void = () => undefined;
    check.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    );
    const m = monitor();
    m.goOffline();
    m.browserOnline();
    m.browserOnline();
    expect(check).toHaveBeenCalledTimes(1);
    answer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(onOnline).toHaveBeenCalledTimes(1);
  });

  it('going offline twice keeps one timer; dispose stops everything', async () => {
    const m = monitor();
    m.goOffline();
    m.goOffline();
    expect(vi.getTimerCount()).toBe(1);
    m.dispose();
    expect(vi.getTimerCount()).toBe(0);
    m.goOffline();
    m.browserOnline();
    await vi.advanceTimersByTimeAsync(3 * RECHECK_INTERVAL_MS);
    expect(check).not.toHaveBeenCalled();
  });
});
