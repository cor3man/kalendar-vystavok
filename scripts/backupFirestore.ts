// Off-site backup of the Firestore data (SPEC 4.9). Run by the weekly workflow of the private
// backup repo (template: docs/backup-workflow.yml):
//
//   FIREBASE_SERVICE_ACCOUNT='<key JSON>' node scripts/backupFirestore.ts <output folder>
//
// It reads `data`, `countries`, `logos` and `users` (never `allowlist`) with the Firebase Admin SDK
// and writes one JSON file per collection plus `kalendar-data_YYYY-MM-DD.json`: the reassembled
// DataFile, importable in the app (4.7). The collection files are written first, so even data the
// app would reject is kept; the script then fails, which fails the workflow and notifies Aleks.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { defaultPersonalSettings } from '../src/domain/settings.ts';
import { exportFileName } from '../src/state/fileNames.ts';
import { reassemble } from '../src/storage/firestoreMapping.ts';
import { parseDataValue, serializeDataFile } from '../src/storage/schema.ts';

/** The collections that are backed up; `allowlist` is never read (SPEC 4.9). */
export const BACKUP_COLLECTIONS = ['data', 'countries', 'logos', 'users'] as const;

export type CollectionDump = Record<string, unknown>;

export interface BackupOptions {
  db: Firestore;
  outDir: string;
  /** Epoch ms of the run: the date in the data file's name. */
  nowMs: number;
}

/** The backup failed after the collection files were written (invalid or missing data). */
export class BackupDataError extends Error {
  override readonly name = 'BackupDataError';
}

async function dumpCollection(db: Firestore, name: string): Promise<CollectionDump> {
  const snapshot = await db.collection(name).get();
  const docs = [...snapshot.docs].sort((a, b) => a.id.localeCompare(b.id));
  return Object.fromEntries(docs.map((doc) => [doc.id, doc.data()]));
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

/**
 * Writes `<collection>.json` for every backed-up collection, then the reassembled data file.
 * Returns the written file names. Throws `BackupDataError` when the data cannot be reassembled
 * into a valid DataFile; the collection files are written by then.
 */
export async function backupFirestore({ db, outDir, nowMs }: BackupOptions): Promise<string[]> {
  mkdirSync(outDir, { recursive: true });
  const dumps = new Map<string, CollectionDump>();
  for (const name of BACKUP_COLLECTIONS) dumps.set(name, await dumpCollection(db, name));

  const files: string[] = [];
  for (const [name, dump] of dumps) {
    const file = `${name}.json`;
    writeJson(join(outDir, file), dump);
    files.push(file);
  }

  const main = dumps.get('data')?.main;
  if (typeof main !== 'object' || main === null) {
    throw new BackupDataError('No document data/main: nothing to reassemble');
  }
  const currentYear = Number(new Date(nowMs).toISOString().slice(0, 4));
  const reassembled = reassemble(
    {
      main: main as Record<string, unknown>,
      countries: new Map(Object.entries(dumps.get('countries') ?? {})),
      logos: new Map(Object.entries(dumps.get('logos') ?? {})),
      // The file holds no one's personal settings: an import gives the importing user the
      // defaults of SPEC 5.10 for them.
      personal: undefined,
    },
    defaultPersonalSettings(currentYear),
  );
  if (reassembled.kind === 'invalid') {
    throw new BackupDataError(`Invalid documents: ${reassembled.issues.join('; ')}`);
  }
  const parsed = parseDataValue(reassembled.raw);
  if (parsed.kind === 'invalid') {
    throw new BackupDataError(`Invalid data: ${parsed.issues.join('; ')}`);
  }
  const file = exportFileName(nowMs);
  writeFileSync(join(outDir, file), serializeDataFile(parsed.data), 'utf8');
  files.push(file);
  return files;
}

/** The service-account key from the environment; its content is never printed. */
function credentialsFromEnv(env: NodeJS.ProcessEnv): { projectId: string; key: ServiceAccount } {
  const text = env.FIREBASE_SERVICE_ACCOUNT;
  if (text === undefined || text.trim() === '') {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  }
  let key: unknown;
  try {
    key = JSON.parse(text);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON');
  }
  if (
    typeof key !== 'object' ||
    key === null ||
    !('project_id' in key) ||
    typeof key.project_id !== 'string'
  ) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT has no project_id');
  }
  // `cert` reads the key file's own snake_case fields (project_id, client_email, private_key).
  return { projectId: key.project_id, key: key as ServiceAccount };
}

async function main(argv: readonly string[]): Promise<void> {
  const outArg = argv[2];
  if (outArg === undefined)
    throw new Error('Usage: node scripts/backupFirestore.ts <output folder>');
  const { projectId, key } = credentialsFromEnv(process.env);
  const app = initializeApp({ credential: cert(key), projectId });
  const files = await backupFirestore({
    db: getFirestore(app),
    outDir: resolve(outArg),
    nowMs: Date.now(),
  });
  console.log(`Backup of ${projectId}: ${files.join(', ')}`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv).catch((error: unknown) => {
    // Only the message: never the environment or the key.
    console.error(`Backup failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
