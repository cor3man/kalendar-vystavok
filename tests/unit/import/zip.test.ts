import { describe, expect, it } from 'vitest';
import {
  crc32,
  decodeEntryName,
  listEntries,
  ZipError,
  ZipReader,
  type ZipEntry,
} from '../../../src/import/zip.ts';
import { buildZip, cp866 } from '../helpers/zipBuilder.ts';

const text = (s: string) => new TextEncoder().encode(s);
const MiB = 1024 * 1024;

function at(reader: ZipReader, i: number): ZipEntry {
  const e = reader.entries[i];
  if (e === undefined) throw new Error(`missing entry ${String(i)}`);
  return e;
}

describe('decodeEntryName (SPEC 5.12)', () => {
  it('uses UTF-8 when the flag is set', () => {
    expect(decodeEntryName(text('ТрансРоссия.png'), 0x800)).toBe('ТрансРоссия.png');
  });

  it('uses UTF-8 without the flag when the bytes are valid UTF-8', () => {
    expect(decodeEntryName(text('ЛогистикаЭкспо.svg'), 0)).toBe('ЛогистикаЭкспо.svg');
    expect(decodeEntryName(text('CeMAT Asia.png'), 0)).toBe('CeMAT Asia.png');
  });

  it('falls back to CP866, as Windows Explorer writes Russian names', () => {
    expect(decodeEntryName(cp866('ТрансРоссия.png'), 0)).toBe('ТрансРоссия.png');
    expect(decodeEntryName(cp866('Ёлка ёж.png'), 0)).toBe('Ёлка ёж.png');
  });
});

describe('listEntries', () => {
  it('lists names, methods and sizes', () => {
    const zip = buildZip([
      { name: 'a/Мюнхен.png', data: text('png!'), flags: 0x800 },
      { name: cp866('Москва.svg'), data: text('<svg/>'), method: 0 },
      { name: 'dir/', data: new Uint8Array(0), method: 0 },
    ]);
    expect(listEntries(zip).map((e) => [e.name, e.method, e.uncompressedSize])).toEqual([
      ['a/Мюнхен.png', 8, 4],
      ['Москва.svg', 0, 6],
      ['dir/', 0, 0],
    ]);
  });

  it('refuses something that is not a ZIP, or a truncated one', () => {
    expect(() => listEntries(text('not a zip at all, sorry'))).toThrow(ZipError);
    expect(() => listEntries(new Uint8Array(3))).toThrow(ZipError);
    const zip = buildZip([{ name: 'a.png', data: text('x') }]);
    expect(() => listEntries(zip.subarray(0, zip.length - 5))).toThrow(ZipError);
    expect(() => listEntries(zip.subarray(10))).toThrow(ZipError);
  });

  it('refuses ZIP64 markers', () => {
    const zip = buildZip([{ name: 'a.png', data: text('x'), statedSize: 0xffffffff }]);
    expect(() => listEntries(zip)).toThrow(ZipError);
  });
});

describe('ZipReader', () => {
  it('reads stored and deflated entries', () => {
    const big = new Uint8Array(100_000).map((_, i) => i % 251);
    const zip = buildZip([
      { name: 's.png', data: text('stored'), method: 0 },
      { name: 'd.png', data: big, method: 8 },
      { name: 'empty.png', data: new Uint8Array(0), method: 8 },
    ]);
    const reader = new ZipReader(zip);
    expect(reader.read(at(reader, 0))).toEqual({ ok: true, bytes: text('stored') });
    expect(reader.read(at(reader, 1))).toEqual({ ok: true, bytes: big });
    expect(reader.read(at(reader, 2))).toEqual({ ok: true, bytes: new Uint8Array(0) });
  });

  it('marks encrypted, unknown-method and corrupt entries unreadable', () => {
    const zip = buildZip([
      { name: 'enc.png', data: text('x'), flags: 0x1 },
      { name: 'ok.png', data: text('fine') },
    ]);
    const reader = new ZipReader(zip);
    const unreadable = { ok: false, error: 'unreadable' };
    expect(reader.read(at(reader, 0))).toEqual(unreadable);
    const entry = at(reader, 1);
    expect(reader.read({ ...entry, method: 12 })).toEqual(unreadable);
    expect(reader.read({ ...entry, crc: entry.crc ^ 1 })).toEqual(unreadable);
    expect(reader.read({ ...entry, localOffset: 3 })).toEqual(unreadable);
    expect(reader.read({ ...entry, compressedSize: 1_000_000 })).toEqual(unreadable);
    // Stored bytes that are not deflate data.
    const broken = new ZipReader(buildZip([{ name: 'b.png', data: text('abc'), method: 0 }]));
    expect(broken.read({ ...at(broken, 0), method: 8 })).toEqual(unreadable);
  });

  it('does not read an entry that states more than 20 MB', () => {
    const reader = new ZipReader(
      buildZip([{ name: 'a.png', data: text('x'), statedSize: 20 * MiB + 1 }]),
    );
    expect(reader.read(at(reader, 0))).toEqual({ ok: false, error: 'tooLarge' });
  });

  it('stops an entry whose actual output passes 20 MB even if it states less', () => {
    const data = new Uint8Array(21 * MiB);
    const deflated = new ZipReader(buildZip([{ name: 'bomb.png', data, statedSize: 100 }]));
    expect(deflated.read(at(deflated, 0))).toEqual({ ok: false, error: 'tooLarge' });
    const stored = new ZipReader(buildZip([{ name: 's.png', data, method: 0, statedSize: 100 }]));
    expect(stored.read(at(stored, 0))).toEqual({ ok: false, error: 'tooLarge' });
  });

  it('refuses the whole archive past the total limit', () => {
    const data = new Uint8Array(400).fill(7);
    const zip = buildZip(Array.from({ length: 3 }, (_, i) => ({ name: `${String(i)}.png`, data })));
    const reader = new ZipReader(zip, { maxEntryBytes: 1000, maxTotalBytes: 1000 });
    expect(reader.read(at(reader, 0)).ok).toBe(true);
    expect(reader.read(at(reader, 1)).ok).toBe(true);
    expect(() => reader.read(at(reader, 2))).toThrow(ZipError);
  });
});

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
  });
});
