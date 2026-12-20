// SPEC 5.13, 4.6: sign-in error mapping, connectivity events, the memory session.
import { describe, expect, it, vi } from 'vitest';
import type { DataFile } from '../../../src/domain/types.ts';
import { createMemorySession, MEMORY_USER } from '../../../src/firebase/memorySession.ts';
import {
  browserConnectivity,
  SignInError,
  toSignInError,
  type ConnectivityTarget,
} from '../../../src/firebase/session.ts';
import { createMemoryStorage } from '../../../src/storage/memoryStorage.ts';
import fixture from '../../fixtures/v3-minimal.json' with { type: 'json' };

const base = fixture as DataFile;

describe('toSignInError (SPEC 5.13)', () => {
  it.each([
    ['auth/popup-closed-by-user', 'popupClosed'],
    ['auth/cancelled-popup-request', 'popupClosed'],
    ['auth/user-cancelled', 'popupClosed'],
    ['auth/popup-blocked', 'popupBlocked'],
    ['auth/network-request-failed', 'offline'],
    ['auth/internal-error', 'failed'],
    ['auth/unauthorized-domain', 'failed'],
  ])('maps %s to %s', (code, kind) => {
    const error = Object.assign(new Error(`Firebase: Error (${code}).`), { code });
    const mapped = toSignInError(error);
    expect(mapped).toBeInstanceOf(SignInError);
    expect(mapped.kind).toBe(kind);
    expect(mapped.details).toBe(`Firebase: Error (${code}).`);
  });

  it('keeps a SignInError and maps anything else to failed', () => {
    const own = new SignInError('popupBlocked');
    expect(toSignInError(own)).toBe(own);
    expect(toSignInError('weird')).toMatchObject({ kind: 'failed', details: 'weird' });
  });
});

describe('browserConnectivity (SPEC 4.6)', () => {
  it('reports the online and offline events until removed', () => {
    const listeners = new Map<string, () => void>();
    const target: ConnectivityTarget = {
      addEventListener: (type, listener) => listeners.set(type, listener),
      removeEventListener: (type) => listeners.delete(type),
    };
    const seen: boolean[] = [];
    const remove = browserConnectivity(target, (online) => seen.push(online));
    listeners.get('offline')?.();
    listeners.get('online')?.();
    expect(seen).toEqual([false, true]);
    remove();
    expect(listeners.size).toBe(0);
  });
});

describe('memory session', () => {
  it('signs in and out, driving the storage; signing out clears the cache', async () => {
    const storage = createMemoryStorage({ initial: base });
    const session = createMemorySession({ storage, user: null });
    expect(await session.restore()).toBeNull();
    await expect(storage.load()).rejects.toMatchObject({ kind: 'denied' });
    expect(await session.signIn()).toEqual(MEMORY_USER);
    expect(await session.restore()).toEqual(MEMORY_USER);
    await storage.load();
    expect(await session.signOut()).toEqual({ cacheCleared: true });
    expect(session.signOuts).toBe(1);
    expect(await session.restore()).toBeNull();
    await session.signIn();
    storage.setOnline(false);
    await expect(storage.load()).rejects.toMatchObject({ kind: 'offline' });
  });

  it('keeps the local cache when another tab holds it (SPEC 4.6)', async () => {
    const storage = createMemoryStorage({ initial: base });
    const session = createMemorySession({ storage, cacheBusy: true });
    await storage.load();
    expect(await session.signOut()).toEqual({ cacheCleared: false });
    expect(await session.restore()).toBeNull();
    // Signed out, but the cached data is still readable offline.
    await session.signIn();
    storage.setOnline(false);
    expect((await storage.load()).fromCache).toBe(true);
  });

  it('reports a sign-out in another tab to its listeners', () => {
    const storage = createMemoryStorage({ initial: base });
    const session = createMemorySession({ storage });
    const listener = vi.fn();
    const removed = vi.fn();
    session.onSignedOut(listener);
    session.onSignedOut(removed)();
    session.signOutElsewhere();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(removed).not.toHaveBeenCalled();
  });

  it('simulates failed sign-ins and accounts that are not allowed', async () => {
    const storage = createMemoryStorage({ initial: base });
    const session = createMemorySession({ storage, user: null, notMember: true });
    session.failSignIn('popupBlocked');
    await expect(session.signIn()).rejects.toMatchObject({ kind: 'popupBlocked' });
    await session.signIn();
    await expect(storage.load()).rejects.toMatchObject({ kind: 'denied' });
  });

  it('remembers the signed-in user through its persistence', async () => {
    let text: string | null = null;
    const persistence = {
      read: () => text,
      write: (t: string | null) => {
        text = t;
      },
    };
    const storage = createMemoryStorage({ initial: base });
    await createMemorySession({ storage, user: null, persistence }).signIn();
    expect(await createMemorySession({ storage, user: null, persistence }).restore()).toEqual(
      MEMORY_USER,
    );
    await createMemorySession({ storage, persistence }).signOut();
    expect(await createMemorySession({ storage, persistence }).restore()).toBeNull();
  });

  it('reports no connectivity without a window', () => {
    const session = createMemorySession({ storage: createMemoryStorage() });
    const listener = vi.fn();
    session.onConnectivity(listener)();
    expect(listener).not.toHaveBeenCalled();
  });
});
