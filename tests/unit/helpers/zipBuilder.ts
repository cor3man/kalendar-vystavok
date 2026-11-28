// Builds ZIP archives byte by byte for tests: raw name bytes, chosen flags, method and stated
// sizes, so archives as written by Windows Explorer (CP866 names, no UTF-8 flag) can be made.
import { crc32, deflateRawSync } from 'node:zlib';

export interface TestZipEntry {
  /** Raw name bytes; a string is written as UTF-8. */
  name: string | Uint8Array;
  data: Uint8Array;
  method?: 0 | 8;
  flags?: number;
  /** Overrides the uncompressed size written in the headers. */
  statedSize?: number;
}

const CP866_HIGH_A = 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмноп';
const CP866_HIGH_B = 'рстуфхцчшщъыьэюя';

/** CP866 bytes of a name (ASCII, А–я, Ё 0xF0, ё 0xF1). */
export function cp866(text: string): Uint8Array {
  return Uint8Array.from(Array.from(text), (ch) => {
    const code = ch.charCodeAt(0);
    if (code < 0x80) return code;
    const a = CP866_HIGH_A.indexOf(ch);
    if (a !== -1) return 0x80 + a;
    const b = CP866_HIGH_B.indexOf(ch);
    if (b !== -1) return 0xe0 + b;
    if (ch === 'Ё') return 0xf0;
    if (ch === 'ё') return 0xf1;
    throw new Error(`No CP866 byte for ${ch}`);
  });
}

export function buildZip(entries: readonly TestZipEntry[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = typeof e.name === 'string' ? Buffer.from(e.name, 'utf8') : Buffer.from(e.name);
    const method = e.method ?? 8;
    const body = method === 8 ? deflateRawSync(e.data) : Buffer.from(e.data);
    const crc = crc32(e.data);
    const size = e.statedSize ?? e.data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(e.flags ?? 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(e.flags ?? 0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}
