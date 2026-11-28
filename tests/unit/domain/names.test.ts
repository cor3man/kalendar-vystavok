import { describe, expect, it } from 'vitest';
import { foldName } from '../../../src/domain/names.ts';

describe('foldName', () => {
  it('trims, collapses whitespace and lower-cases in Russian', () => {
    expect(foldName('  ТрансРоссия \t  Экспо ')).toBe('трансроссия экспо');
    expect(foldName('CeMAT\u00A0Asia')).toBe('cemat asia');
  });

  it('treats ё and е as equal', () => {
    expect(foldName('Ёлка')).toBe(foldName('елка'));
    expect(foldName('Пётр')).toBe('петр');
  });

  it('composes decomposed letters (NFC), as macOS writes them', () => {
    const decomposedI = 'и\u0306'; // й as и + combining breve
    const decomposedYo = 'е\u0308'; // ё as е + combining diaeresis
    expect(foldName(`Мо${decomposedI}`)).toBe(foldName('Мой'));
    expect(foldName(`${decomposedYo}лка`)).toBe(foldName('Елка'));
  });
});
