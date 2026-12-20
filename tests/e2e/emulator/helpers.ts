// Helpers for the e2e specs against the Firebase Emulator Suite (SPEC 7.2). They run only inside
// `firebase emulators:exec` with the demo project (npm run test:e2e), never against a real project.
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { ru } from '../../../src/i18n/ru.ts';
import { assertEmulatorEnv, TEST_PROJECT_ID } from '../../firebase/emulatorEnv.ts';

export const ALICE = 'alice@example.com';
export const BOB = 'bob@example.com';
export const EVE = 'eve@example.com';

let env: RulesTestEnvironment | null = null;

/** Admin access to the emulator, bypassing the security rules. */
async function testEnv(): Promise<RulesTestEnvironment> {
  if (env === null) {
    const { host, port } = assertEmulatorEnv(TEST_PROJECT_ID);
    env = await initializeTestEnvironment({
      projectId: TEST_PROJECT_ID,
      firestore: { host, port },
    });
  }
  return env;
}

function authEmulatorUrl(): string {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (host === undefined) throw new Error('Run the emulator e2e specs with `npm run test:e2e`');
  return `http://${host}`;
}

/**
 * An empty database and no accounts; `members` are put on the allowlist (SPEC 4.8).
 */
export async function resetEmulators(members: readonly string[] = [ALICE, BOB]): Promise<void> {
  const e = await testEnv();
  await e.clearFirestore();
  const response = await fetch(
    `${authEmulatorUrl()}/emulator/v1/projects/${TEST_PROJECT_ID}/accounts`,
    { method: 'DELETE' },
  );
  expect(response.ok).toBe(true);
  for (const email of members) await allow(email);
}

export async function allow(email: string): Promise<void> {
  const e = await testEnv();
  await e.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`allowlist/${email}`).set({});
  });
}

/** Reads a document as stored, bypassing the rules. */
export async function readDoc(path: string): Promise<Record<string, unknown> | undefined> {
  const e = await testEnv();
  let data: Record<string, unknown> | undefined;
  await e.withSecurityRulesDisabled(async (ctx) => {
    data = (await ctx.firestore().doc(path).get()).data();
  });
  return data;
}

/** Writes a document, bypassing the rules (e.g. invalid data). */
export async function writeDoc(path: string, value: Record<string, unknown>): Promise<void> {
  const e = await testEnv();
  await e.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(path).set(value);
  });
}

/** The account the next sign-in of this page uses, through the emulator test hook. */
export async function useAccount(page: Page, email: string): Promise<void> {
  await page.addInitScript((e) => {
    (window as unknown as { __KALENDAR_TEST__: unknown }).__KALENDAR_TEST__ = {
      emulatorUser: { email: e },
    };
  }, email);
}

/** Opens the app as `email`: the login screen, «Войти через Google», then the main screen. */
export async function signInAs(page: Page, email: string): Promise<void> {
  await useAccount(page, email);
  await page.goto('./');
  await page.getByTestId('login-screen').getByRole('button', { name: ru.login.signIn }).click();
  await expect(page.getByTestId('calendar-preview')).toBeVisible({ timeout: 20_000 });
}

/** A second browser profile, e.g. another user on another PC. */
export async function newUser(
  browser: Browser,
  baseURL: string | undefined,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext(baseURL === undefined ? {} : { baseURL });
  return { context, page: await context.newPage() };
}

/** The save status settles on «Сохранено». */
export async function expectSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved', {
    timeout: 15_000,
  });
}

export async function openData(page: Page) {
  await page.getByRole('button', { name: ru.data.open, exact: true }).click();
  const dialog = page.getByTestId('data-dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}
