// Typed storage errors; the UI maps `kind` to a Russian message (src/i18n/ru.ts).

/** The data changed since this window last read or wrote it (SPEC 4.3). */
export class ExternalChangeError extends Error {
  override readonly name = 'ExternalChangeError';
  constructor() {
    super('The data was changed by another window or user');
  }
}

export type DataFileErrorKind =
  /** No data: no `data/main` document. */
  | 'notFound'
  /** Not valid data (bad JSON, wrong shape, failed migration). */
  | 'invalid'
  /** Written by a newer app version and cannot be used for this action. */
  | 'newer';

export class DataFileError extends Error {
  override readonly name = 'DataFileError';
  constructor(
    readonly kind: DataFileErrorKind,
    /** Technical details (English), shown collapsed on the error screen. */
    readonly issues: readonly string[] = [],
    /** 'invalid' from a load: the stored documents as read, for the download of SPEC 4.4. */
    readonly raw?: unknown,
  ) {
    super(`Data file error: ${kind}${issues.length > 0 ? ` (${issues.join('; ')})` : ''}`);
  }
}

export type StorageErrorKind =
  /** Firestore cannot be reached (SPEC 4.6). */
  | 'offline'
  /** Signed out, or not allowed by the security rules (SPEC 4.8). */
  | 'denied'
  /** The main document would exceed the size limit (SPEC 4.2). */
  | 'tooLarge'
  | 'failed';

/** A load or save that failed for a reason other than the data itself (SPEC 4.3, 4.10). */
export class StorageError extends Error {
  override readonly name = 'StorageError';
  constructor(
    readonly kind: StorageErrorKind,
    /** Technical details (English), shown collapsed. */
    readonly details = '',
    options?: { cause?: unknown },
  ) {
    super(`Storage error: ${kind}${details === '' ? '' : ` (${details})`}`, options);
  }
}
