import { expect, type Locator, type Page } from '@playwright/test';
import type { FormatId } from '../../src/domain/types.ts';
import { ru } from '../../src/i18n/ru.ts';
import { pageGeometry } from '../../src/layout/pageSpec.ts';

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

export interface MemoryFlags {
  /** A data file (JSON text) to start from instead of an empty database. */
  initialData?: string;
  /** Raw documents to start from, e.g. invalid data. */
  documents?: unknown;
  /** Nobody signed in: the login screen. */
  signedOut?: boolean;
  /** The signed-in account is not on the allowlist: «Нет доступа». */
  notMember?: boolean;
  /** The memory storage starts offline (nothing cached unless an earlier page load cached it). */
  offline?: boolean;
  /** Every sign-in fails with this reason. */
  failSignIn?: 'popupClosed' | 'popupBlocked' | 'offline' | 'failed';
  /** The first `count` loads (and seed checks) fail. */
  failLoads?: { kind: 'offline' | 'denied' | 'failed'; count?: number };
  /** The first call of this start-up step never finishes. */
  stall?: 'app' | 'session' | 'seed' | 'load';
  /** Loading the app's code fails. */
  failApp?: boolean;
  /** Another tab holds the local cache: «Выйти» cannot clear it. */
  signOutCacheBusy?: boolean;
}

/**
 * Injects the memory storage and session through the test flag (SPEC 7.2). Its documents and the
 * signed-in user live in sessionStorage, so a reload keeps them; the storage itself is
 * `window.__KALENDAR_TEST__.memory`, the session `window.__KALENDAR_TEST__.session`.
 */
export async function useMemoryStorage(page: Page, flags: MemoryFlags = {}): Promise<void> {
  await page.addInitScript((f) => {
    (window as unknown as { __KALENDAR_TEST__: unknown }).__KALENDAR_TEST__ = {
      storage: 'memory',
      ...f,
    };
  }, flags);
}

/** The seed's events are in 2027; a new user opens on the current year (SPEC 4.2). */
export const SEED_YEAR = 2027;

/** Shows a year through the toolbar input. */
export async function showYear(page: Page, year: number): Promise<void> {
  await page.getByRole('spinbutton').fill(String(year));
  await expect(page.getByRole('spinbutton')).toHaveValue(String(year));
}

/** Memory storage on an empty database: the app seeds it and shows the seed's year. */
export async function openWithSeed(page: Page): Promise<void> {
  await useMemoryStorage(page);
  await page.goto('./');
  await expect(page.getByTestId('calendar-preview')).toBeVisible();
  await showYear(page, SEED_YEAR);
}

/** Page point (viewport px) at the middle of a day cell's event area on the preview. */
export async function dayPoint(
  page: Page,
  iso: string,
  format: FormatId = 'year',
): Promise<{ x: number; y: number }> {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const layer = page.getByTestId('selection-layer');
  const box = await layer.boundingBox();
  if (box === null) throw new Error('Preview is not visible');
  // The page's first year: for `split` January belongs to the next year.
  const pageYear = format === 'split' && month <= 6 ? year - 1 : year;
  const g = pageGeometry(format, pageYear);
  const column = g.months.findIndex((m) => m.year === year && m.month === month);
  if (column === -1) throw new Error(`${iso} is not on the ${format} page`);
  const scale = box.width / g.spec.w;
  return {
    x: box.x + (g.grid.x + (column + 0.6) * g.colW) * scale,
    y: box.y + (g.grid.y + (day - 0.5) * g.rowH) * scale,
  };
}

/** Scrolls the preview to the top of the viewport, so the whole grid can be reached. */
export async function showPreview(page: Page): Promise<void> {
  await page.getByTestId('calendar-preview').evaluate((el) => {
    el.scrollIntoView({ block: 'start' });
  });
}

/** Press on one day, move to another, release (SPEC 5.3). */
export async function dragDays(
  page: Page,
  from: string,
  to: string,
  format: FormatId = 'year',
): Promise<void> {
  await showPreview(page);
  const a = await dayPoint(page, from, format);
  const b = await dayPoint(page, to, format);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}

export async function clickDay(page: Page, iso: string, format: FormatId = 'year'): Promise<void> {
  await showPreview(page);
  const p = await dayPoint(page, iso, format);
  await page.mouse.click(p.x, p.y);
}

/** Click on the first day, Shift+click on the last (SPEC 5.3, the default mode). */
export async function selectDays(
  page: Page,
  from: string,
  to: string,
  format: FormatId = 'year',
): Promise<void> {
  await showPreview(page);
  const a = await dayPoint(page, from, format);
  const b = await dayPoint(page, to, format);
  await page.mouse.click(a.x, a.y);
  await shiftClick(page, b);
}

export async function shiftClick(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.up('Shift');
}

/** Opens «Настройки» (SPEC 5.10), runs `change` inside the dialog and closes it. */
export async function changeSettings(
  page: Page,
  change: (dialog: Locator) => Promise<void>,
): Promise<void> {
  await page.getByRole('button', { name: ru.settings.open }).click();
  const dialog = page.getByTestId('settings-dialog');
  await expect(dialog).toBeVisible();
  await change(dialog);
  await dialog.getByRole('button', { name: ru.common.close }).click();
  await expect(dialog).toBeHidden();
}

export async function setSelectionMode(page: Page, mode: 'drag' | 'click-shift'): Promise<void> {
  const label = mode === 'drag' ? ru.settings.selectionDrag : ru.settings.selectionClickShift;
  await changeSettings(page, (dialog) => dialog.getByRole('radio', { name: label }).check());
}
