// The only way the app reaches stored data (CLAUDE.md, SPEC 6.3).
import type { PersonalSettings } from '../domain/settings.ts';
import type { DataFile } from '../domain/types.ts';

/**
 * v2.0 storage contract (SPEC 6.3), implemented by the Firestore adapter (firestoreStorage.ts)
 * and by memoryStorage (tests and demos).
 */
export interface Storage {
  /**
   * Reads and reassembles the data (SPEC 4.4) with the signed-in user's personal settings. When
   * the server cannot be reached, reads the local cache instead (`fromCache`, SPEC 4.6).
   * Throws `DataFileError` ('notFound' | 'invalid', with the raw documents) or `StorageError`
   * ('offline' when neither the server nor the cache has the data | 'denied' | 'failed').
   */
  load(): Promise<LoadResult>;
  /**
   * Revision-checked transaction(s) (SPEC 4.3). Writes the shared data only; personal settings go
   * through `savePersonal`. Throws `ExternalChangeError` when another client saved since the last
   * load or save, unless `force`; `StorageError` otherwise. A forced save also works before a
   * successful load: writing an imported file over invalid data (SPEC 4.4).
   */
  save(data: DataFile, options?: { force?: boolean }): Promise<void>;
  /** Reads `data/main` from the server: true when it answers, false when unreachable (SPEC 4.6). */
  checkConnection(): Promise<boolean>;
  /** Writes the seed once on an empty database (SPEC 4.2); `build` runs only when it is needed. */
  seedIfEmpty(build: () => Promise<DataFile>): Promise<'seeded' | 'exists'>;
  /** The signed-in user's personal settings, a plain write with no revision (SPEC 4.3). */
  savePersonal(settings: PersonalSettings): Promise<void>;
  info(): StorageInfo;
}

export interface StorageInfo {
  /** Epoch ms of the last save, or of the loaded data's `savedAt`; null when unknown. */
  lastSavedAt: number | null;
  /** Revision of `data/main` last loaded or saved by this window; null before the first load. */
  revision: number | null;
}

export interface LoadResult {
  data: DataFile;
  /** `newerVersion`: written by a newer app; it must not be saved over (SPEC 4.4). */
  readOnly: 'newerVersion' | null;
  /** The file's schema version when migrations ran on load, else null. */
  migratedFrom: number | null;
  /** Read from the local cache because the server could not be reached (SPEC 4.6). */
  fromCache: boolean;
}
