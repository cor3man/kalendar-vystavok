// Backup script on the emulator (SPEC 4.9, 7.2): exports data, countries, logos and users, never
// allowlist, and writes a DataFile that the app's schema accepts.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BackupDataError, backupFirestore } from '../../scripts/backupFirestore.ts';
import { defaultPersonalSettings, splitSettings } from '../../src/domain/settings.ts';
import type { DataFile, ImageData } from '../../src/domain/types.ts';
import { exportFileName } from '../../src/state/fileNames.ts';
import { toDocs, toPersonalDoc } from '../../src/storage/firestoreMapping.ts';
import { parseDataFile } from '../../src/storage/schema.ts';
import fixture from '../fixtures/v3-minimal.json' with { type: 'json' };
import { assertEmulatorEnv, TEST_PROJECT_ID } from './emulatorEnv.ts';

const base = fixture as DataFile;
const LOGO: ImageData = { dataUrl: 'data:image/png;base64,AAAA', width: 60, height: 30 };
const NOW = Date.UTC(2031, 5, 2, 3, 0, 0);
const ALLOWED = 'secret.member@example.com';

let app: App;
let db: Firestore;
let outDir: string;

beforeAll(() => {
  // The Admin SDK talks to the emulator through FIRESTORE_EMULATOR_HOST, which the guard checks.
  assertEmulatorEnv();
  app = initializeApp({ projectId: TEST_PROJECT_ID }, 'backup-test');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

async function clearAll() {
  for (const name of ['data', 'countries', 'logos', 'users', 'allowlist']) {
    const snapshot = await db.collection(name).get();
    await Promise.all(snapshot.docs.map((doc) => doc.ref.delete()));
  }
}

/** Writes `data` as the app does, with a revision, a personal document and the allowlist. */
async function store(data: DataFile) {
  const docs = toDocs(data);
  await db.doc('data/main').set({ ...docs.main, revision: 7 });
  for (const [id, doc] of docs.countries) await db.doc(`countries/${id}`).set(doc);
  for (const [id, doc] of docs.logos) await db.doc(`logos/${id}`).set(doc);
  await db.doc('users/uid-1').set(toPersonalDoc(splitSettings(data.settings).personal));
  await db.doc(`allowlist/${ALLOWED}`).set({});
}

beforeEach(async () => {
  await clearAll();
  outDir = mkdtempSync(join(tmpdir(), 'kalendar-backup-'));
});

afterEach(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function read(file: string): unknown {
  return JSON.parse(readFileSync(join(outDir, file), 'utf8'));
}

describe('backup script (SPEC 4.9)', () => {
  it('writes every collection but the allowlist, and an importable data file', async () => {
    const withLogo: DataFile = {
      ...base,
      exhibitions: base.exhibitions.map((x, i) => (i === 0 ? { ...x, logo: LOGO } : x)),
    };
    await store(withLogo);

    const files = await backupFirestore({ db, outDir, nowMs: NOW });
    const dataFile = exportFileName(NOW);
    expect(files).toEqual(['data.json', 'countries.json', 'logos.json', 'users.json', dataFile]);
    expect(readdirSync(outDir).sort()).toEqual([...files].sort());

    expect(read('data.json')).toMatchObject({ main: { revision: 7 } });
    expect(Object.keys(read('countries.json') as object)).toEqual(
      base.countries.map((c) => c.id).sort(),
    );
    expect(read('logos.json')).toEqual({ [withLogo.exhibitions[0]?.id ?? '']: { logo: LOGO } });
    expect(read('users.json')).toEqual({
      'uid-1': toPersonalDoc(splitSettings(base.settings).personal),
    });
    for (const file of files) {
      expect(readFileSync(join(outDir, file), 'utf8')).not.toContain(ALLOWED);
    }

    const parsed = parseDataFile(readFileSync(join(outDir, dataFile), 'utf8'));
    expect(parsed.kind).toBe('ok');
    if (parsed.kind !== 'ok') return;
    // The shared data as stored; the personal settings are the defaults (nobody's own).
    expect(parsed.data).toEqual({
      ...withLogo,
      settings: {
        ...defaultPersonalSettings(2031),
        ...splitSettings(base.settings).shared,
      },
    });
  });

  it('keeps the collection files and fails when the data is invalid', async () => {
    await store(base);
    await db.doc(`countries/${base.countries[0]?.id ?? ''}`).delete();

    await expect(backupFirestore({ db, outDir, nowMs: NOW })).rejects.toBeInstanceOf(
      BackupDataError,
    );
    expect(readdirSync(outDir).sort()).toEqual([
      'countries.json',
      'data.json',
      'logos.json',
      'users.json',
    ]);
  });

  it('fails on an empty database', async () => {
    await expect(backupFirestore({ db, outDir, nowMs: NOW })).rejects.toThrow('data/main');
  });
});
