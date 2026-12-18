// Security rules (SPEC 4.8, 7.2), run on the Firestore emulator by `npm run test:firebase`.
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { setLogLevel } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertEmulatorEnv, TEST_PROJECT_ID } from './emulatorEnv.ts';

const MEMBER_EMAIL = 'member@example.com';

let env: RulesTestEnvironment;

beforeAll(async () => {
  // Denied requests are expected here; the SDK would log each one as an error.
  setLogLevel('silent');
  const { host, port } = assertEmulatorEnv();
  env = await initializeTestEnvironment({
    projectId: TEST_PROJECT_ID,
    firestore: { host, port, rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`allowlist/${MEMBER_EMAIL}`).set({});
    await db.doc('data/main').set({ revision: 1 });
    await db.doc('countries/c1').set({ name: 'Беларусь', flag: null });
    await db
      .doc('logos/e1')
      .set({ logo: { dataUrl: 'data:image/png;base64,AA', width: 1, height: 1 } });
    await db.doc('users/member').set({ settings: {} });
    await db.doc('users/other').set({ settings: {} });
    await db.doc('connectivity/x').set({ createdAt: 1 });
  });
});

function google(email: string, emailVerified = true): TokenOptions {
  return { email, email_verified: emailVerified, firebase: { sign_in_provider: 'google.com' } };
}

/** Firestore of a signed-in user with the given token. */
function dbAs(uid: string, token: TokenOptions) {
  return env.authenticatedContext(uid, token).firestore();
}

const member = () => dbAs('member', google(MEMBER_EMAIL));

/** Every client path the app uses, plus the ones it must never reach. */
const SHARED_DOCS = ['data/main', 'countries/c1', 'logos/e1'] as const;
const CLOSED_DOCS = ['allowlist/member@example.com', 'connectivity/x', 'other/doc'] as const;

describe('firestore.rules', () => {
  it('refuses a project id that is not a demo one', () => {
    expect(() => assertEmulatorEnv('some-real-project')).toThrow(/demo-/);
  });

  it('denies signed-out users everywhere', async () => {
    const db = env.unauthenticatedContext().firestore();
    for (const path of [...SHARED_DOCS, ...CLOSED_DOCS, 'users/member']) {
      await assertFails(db.doc(path).get());
      await assertFails(db.doc(path).set({ x: 1 }));
    }
  });

  it('denies a password account even when its e-mail is on the allowlist', async () => {
    const db = dbAs('member', {
      email: MEMBER_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: 'password' },
    });
    for (const path of [...SHARED_DOCS, 'users/member']) {
      await assertFails(db.doc(path).get());
      await assertFails(db.doc(path).set({ x: 1 }));
    }
  });

  it('denies a Google account with an unverified e-mail', async () => {
    const db = dbAs('member', google(MEMBER_EMAIL, false));
    for (const path of SHARED_DOCS) {
      await assertFails(db.doc(path).get());
      await assertFails(db.doc(path).set({ x: 1 }));
    }
  });

  it('denies a Google account that is not on the allowlist', async () => {
    const db = dbAs('stranger', google('stranger@example.com'));
    for (const path of [...SHARED_DOCS, 'users/stranger']) {
      await assertFails(db.doc(path).get());
      await assertFails(db.doc(path).set({ x: 1 }));
    }
  });

  it('matches the allowlist in lower case', async () => {
    const db = dbAs('member', google('Member@Example.COM'));
    await assertSucceeds(db.doc('data/main').get());
  });

  it('lets a member read and write the shared data, images included', async () => {
    const db = member();
    for (const path of SHARED_DOCS) {
      await assertSucceeds(db.doc(path).get());
      await assertSucceeds(db.doc(path).set({ x: 1 }));
    }
    // Consistency is the app's job: no revision rule, deletes and new image documents allowed.
    await assertSucceeds(db.doc('countries/c2').set({ name: 'Литва', flag: null }));
    await assertSucceeds(db.doc('logos/e1').delete());
    await assertSucceeds(db.collection('countries').get());
    await assertSucceeds(db.collection('logos').get());
  });

  it('lets a member use only their own personal settings', async () => {
    const db = member();
    await assertSucceeds(db.doc('users/member').get());
    await assertSucceeds(db.doc('users/member').set({ settings: { lastYear: 2027 } }));
    await assertFails(db.doc('users/other').get());
    await assertFails(db.doc('users/other').set({ settings: {} }));
    await assertFails(db.collection('users').get());
  });

  it('never lets a client read or write the allowlist', async () => {
    const db = member();
    await assertFails(db.doc(`allowlist/${MEMBER_EMAIL}`).get());
    await assertFails(db.doc('allowlist/someone@example.com').set({}));
    await assertFails(db.doc(`allowlist/${MEMBER_EMAIL}`).delete());
    await assertFails(db.collection('allowlist').get());
  });

  it('denies the old connectivity collection and unknown paths to members', async () => {
    const db = member();
    for (const path of ['connectivity/x', 'other/doc', 'data/other']) {
      await assertFails(db.doc(path).get());
      await assertFails(db.doc(path).set({ x: 1 }));
    }
  });
});
