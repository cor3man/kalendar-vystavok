import { describe, expect, it } from 'vitest';
import { ELLIPSIS, fitSubtitle, SUBTITLE } from '../../../src/layout/subtitle.ts';
import { createFontkitMeasurer } from '../helpers/fontkitMeasurer.ts';

const m = createFontkitMeasurer();
const TEXT = 'Направления: Транспорт, Еда · Город: Минск';
const widthAt = (size: number) => m.width(TEXT, size, false);

describe('fitSubtitle (SPEC 3.2)', () => {
  it('keeps the start size when the text fits', () => {
    expect(fitSubtitle(TEXT, 400, 3, m)).toEqual({ text: TEXT, size: 3 });
  });

  it('shrinks in 0.1 steps to the largest size that fits', () => {
    const r = fitSubtitle(TEXT, widthAt(2.5), 3, m);
    expect(r).toEqual({ text: TEXT, size: 2.5 });
  });

  it('stops at 2, then cuts the text with "…"', () => {
    const max = widthAt(SUBTITLE.min) * 0.6;
    const r = fitSubtitle(TEXT, max, 2.6, m);
    expect(r.size).toBe(SUBTITLE.min);
    expect(r.text.endsWith(ELLIPSIS)).toBe(true);
    expect(TEXT.startsWith(r.text.slice(0, -1).trimEnd())).toBe(true);
    expect(m.width(r.text, r.size, false)).toBeLessThanOrEqual(max);
    // As long as possible: one more character would not fit.
    const longer = `${TEXT.slice(0, r.text.length)}${ELLIPSIS}`;
    expect(m.width(longer, r.size, false)).toBeGreaterThan(max);
  });

  it('never cuts before a space', () => {
    for (let w = 5; w < widthAt(2); w += 1.7) {
      const r = fitSubtitle(TEXT, w, 3, m);
      expect(r.text).not.toMatch(/\s…$/u);
    }
  });

  it('gives only "…" when nothing else fits', () => {
    expect(fitSubtitle(TEXT, 0.1, 3, m)).toEqual({ text: ELLIPSIS, size: SUBTITLE.min });
  });
});
