// Filter subtitle under the title (SPEC 3.2, M7). Pure; the text comes from domain/layers.ts.
import type { TextMeasurer } from './measure.ts';
import { sizeSteps } from './textFit.ts';

export const SUBTITLE = {
  /** Start size on A3 and A4 pages. */
  sizeA3: 3,
  sizeA4: 2.6,
  /** Smallest size before the text is cut with "…". */
  min: 2,
  /** Baseline distance below the title's baseline, × the subtitle size. */
  baselineFactor: 1.4,
  /** `split`: free space kept before the small "Y+1" label (approved M7). */
  splitLabelGap: 2,
} as const;

export const ELLIPSIS = '…';

export interface FittedSubtitle {
  text: string;
  size: number;
}

/**
 * Largest size from `maxSize` down to SUBTITLE.min (0.1 steps) at which the text fits in
 * `maxWidth`; if none, the text at the minimum size cut at the end with "…".
 */
export function fitSubtitle(
  text: string,
  maxWidth: number,
  maxSize: number,
  m: TextMeasurer,
): FittedSubtitle {
  const fits = (value: string, size: number) => m.width(value, size, false) <= maxWidth + 1e-9;
  for (const size of sizeSteps(maxSize, SUBTITLE.min)) if (fits(text, size)) return { text, size };
  // Names are typed text (Cyrillic and Latin), so UTF-16 slicing is safe here.
  const cut = (n: number) => `${text.slice(0, n).trimEnd()}${ELLIPSIS}`;
  // A shorter cut is a prefix of a longer one, so "fits" is monotonic: binary search for the
  // longest cut that fits (a linear scan re-measures a long text once per character).
  let lo = 0;
  let hi = text.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(cut(mid), SUBTITLE.min)) lo = mid;
    else hi = mid - 1;
  }
  return { text: lo === 0 ? ELLIPSIS : cut(lo), size: SUBTITLE.min };
}
