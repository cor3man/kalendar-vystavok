// Minimal ZIP reader for the logo import (SPEC 5.12). Pure TS, no DOM.
// It parses the central directory itself because the entry name must be decoded by the rules
// of 5.12 (UTF-8 flag, else valid UTF-8, else CP866 as written by Windows Explorer), which needs
// the raw name bytes and the flag. Deflate is inflated with fflate's streaming Inflate, so the
// unpacked size can be counted and stopped (zip-bomb guard).
import { Inflate } from 'fflate';

const MiB = 1024 * 1024;

export interface ZipLimits {
  /** An entry that states, or actually unpacks to, more than this is not read. */
  maxEntryBytes: number;
  /** All entries together; more than this refuses the whole archive. */
  maxTotalBytes: number;
}

export const ZIP_LIMITS: ZipLimits = { maxEntryBytes: 20 * MiB, maxTotalBytes: 200 * MiB };

/** The archive as a whole cannot be read (broken, ZIP64, multi-disk, too much unpacked data). */
export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

export interface ZipEntry {
  name: string;
  /** General purpose flag (bit 0: encrypted, bit 11: UTF-8 name). */
  flags: number;
  method: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

export type EntryData =
  { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; error: 'tooLarge' | 'unreadable' };

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const FLAG_ENCRYPTED = 0x1;
const FLAG_UTF8 = 0x800;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const PUSH_CHUNK = 4096;

const utf8 = new TextDecoder('utf-8', { fatal: true });
const cp866 = new TextDecoder('ibm866');

/**
 * SPEC 5.12 entry name: UTF-8 when the flag says so; else UTF-8 if the bytes are valid UTF-8
 * (plain ASCII included); else CP866, the code page Windows Explorer uses for Russian names.
 */
export function decodeEntryName(bytes: Uint8Array, flags: number): string {
  if ((flags & FLAG_UTF8) !== 0) return new TextDecoder('utf-8').decode(bytes);
  try {
    return utf8.decode(bytes);
  } catch {
    return cp866.decode(bytes);
  }
}

let crcTable: Uint32Array | null = null;

export function crc32(bytes: Uint8Array): number {
  if (crcTable === null) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = (crcTable[(crc ^ b) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function findEocd(view: DataView): number {
  const min = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let i = view.byteLength - 22; i >= min; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) return i;
  }
  throw new ZipError('No end of central directory');
}

/** The entries of the central directory; throws ZipError if the archive structure is broken. */
export function listEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 22) throw new ZipError('Too short');
  const eocd = findEocd(view);
  const disk = view.getUint16(eocd + 4, true);
  const cdDisk = view.getUint16(eocd + 6, true);
  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (disk !== 0 || cdDisk !== 0) throw new ZipError('Multi-disk archive');
  if (count === 0xffff || cdOffset === 0xffffffff) throw new ZipError('ZIP64 is not supported');
  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > eocd || view.getUint32(p, true) !== SIG_CENTRAL) {
      throw new ZipError('Broken central directory');
    }
    const flags = view.getUint16(p + 8, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    if (p + 46 + nameLength > eocd) throw new ZipError('Broken central directory');
    const entry: ZipEntry = {
      name: decodeEntryName(bytes.subarray(p + 46, p + 46 + nameLength), flags),
      flags,
      method: view.getUint16(p + 10, true),
      crc: view.getUint32(p + 16, true),
      compressedSize: view.getUint32(p + 20, true),
      uncompressedSize: view.getUint32(p + 24, true),
      localOffset: view.getUint32(p + 42, true),
    };
    if (
      entry.compressedSize === 0xffffffff ||
      entry.uncompressedSize === 0xffffffff ||
      entry.localOffset === 0xffffffff
    ) {
      throw new ZipError('ZIP64 is not supported');
    }
    entries.push(entry);
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Reads entries one at a time and keeps the archive-wide count of unpacked bytes. */
export class ZipReader {
  readonly entries: readonly ZipEntry[];
  private total = 0;

  constructor(
    private readonly bytes: Uint8Array,
    private readonly limits: ZipLimits = ZIP_LIMITS,
  ) {
    this.entries = listEntries(bytes);
  }

  /** The entry's content, or why it cannot be used; throws ZipError past the total limit. */
  read(entry: ZipEntry): EntryData {
    if ((entry.flags & FLAG_ENCRYPTED) !== 0) return { ok: false, error: 'unreadable' };
    if (entry.uncompressedSize > this.limits.maxEntryBytes) return { ok: false, error: 'tooLarge' };
    const data = this.compressedData(entry);
    if (data === null) return { ok: false, error: 'unreadable' };
    let result: EntryData;
    if (entry.method === METHOD_STORED) result = this.stored(data);
    else if (entry.method === METHOD_DEFLATE) result = this.inflate(data);
    else return { ok: false, error: 'unreadable' };
    if (!result.ok) return result;
    if (result.bytes.length !== entry.uncompressedSize || crc32(result.bytes) !== entry.crc) {
      return { ok: false, error: 'unreadable' };
    }
    return result;
  }

  private compressedData(entry: ZipEntry): Uint8Array | null {
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    const p = entry.localOffset;
    if (p + 30 > view.byteLength || view.getUint32(p, true) !== SIG_LOCAL) return null;
    const start = p + 30 + view.getUint16(p + 26, true) + view.getUint16(p + 28, true);
    const end = start + entry.compressedSize;
    return end > view.byteLength ? null : this.bytes.subarray(start, end);
  }

  private count(n: number): boolean {
    this.total += n;
    if (this.total > this.limits.maxTotalBytes) throw new ZipError('Too much unpacked data');
    return true;
  }

  private stored(data: Uint8Array): EntryData {
    if (data.length > this.limits.maxEntryBytes) return { ok: false, error: 'tooLarge' };
    this.count(data.length);
    return { ok: true, bytes: data.slice() };
  }

  private inflate(data: Uint8Array): EntryData {
    const chunks: Uint8Array[] = [];
    // Changed inside the Inflate callback, so kept in an object (no stale narrowing).
    const state = { size: 0, tooLarge: false, done: false };
    const inflater = new Inflate((chunk, final) => {
      if (state.tooLarge) return;
      state.size += chunk.length;
      if (state.size > this.limits.maxEntryBytes) {
        state.tooLarge = true;
        return;
      }
      this.count(chunk.length);
      chunks.push(chunk.slice());
      if (final) state.done = true;
    });
    try {
      for (let i = 0; i < data.length && !state.tooLarge; i += PUSH_CHUNK) {
        const end = Math.min(i + PUSH_CHUNK, data.length);
        inflater.push(data.subarray(i, end), end === data.length);
      }
      if (data.length === 0) inflater.push(new Uint8Array(0), true);
    } catch (e) {
      if (e instanceof ZipError) throw e;
      return { ok: false, error: 'unreadable' };
    }
    if (state.tooLarge) return { ok: false, error: 'tooLarge' };
    if (!state.done) return { ok: false, error: 'unreadable' };
    const bytes = new Uint8Array(state.size);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.length;
    }
    return { ok: true, bytes };
  }
}
