import { useRef, useState } from 'react';
import type { DataFile } from '../../domain/types.ts';
import { ru } from '../../i18n/ru.ts';
import { useCalendarStore, useStoreApi } from '../../state/storeContext.ts';
import controls from '../common/controls.module.css';
import { ImportDialog } from '../data/ImportDialog.tsx';
import { SignOutButton } from '../login/SignOutButton.tsx';
import styles from './screens.module.css';

/**
 * SPEC 4.4: the stored data fails validation and is never overwritten by autosave. «Загрузить из
 * файла» replaces it with a JSON file after confirmation, once the stored documents are downloaded.
 */
export function InvalidDataScreen({ issues }: { issues: readonly string[] }) {
  const store = useStoreApi();
  const retry = useCalendarStore((s) => s.retry);
  const fileInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState<DataFile | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function onFile(file: File) {
    setMessage(null);
    const result = store.getState().readImportFile(await file.text());
    if (result.kind === 'ok') setImporting(result.data);
    else setMessage(result.kind === 'newer' ? ru.data.importNewer : ru.data.importInvalid);
  }

  async function replace(data: DataFile) {
    setImporting(null);
    try {
      await store.getState().replaceInvalidData(data);
    } catch (error: unknown) {
      console.error(error);
      setMessage(ru.invalid.loadFailed);
    }
  }

  return (
    <section className={styles.screen} data-testid="invalid-screen">
      <h2 className={styles.title}>{ru.invalid.title}</h2>
      <p role="alert">{ru.invalid.text}</p>
      <div className={styles.actions}>
        <button
          type="button"
          className={[controls.button, controls.primary].join(' ')}
          onClick={() => void retry()}
        >
          {ru.invalid.retry}
        </button>
        <button
          type="button"
          className={controls.button}
          onClick={() => fileInput.current?.click()}
        >
          {ru.invalid.loadFromFile}
        </button>
        <SignOutButton />
        <input
          ref={fileInput}
          hidden
          type="file"
          accept=".json,application/json"
          data-testid="invalid-import-file"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file !== undefined) void onFile(file);
          }}
        />
      </div>
      <p className={controls.hint}>{ru.invalid.loadFromFileHint}</p>
      {message !== null && <p role="alert">{message}</p>}
      <details className={styles.details}>
        <summary>{ru.invalid.details}</summary>
        <pre>{issues.join('\n')}</pre>
      </details>
      {importing !== null && (
        <ImportDialog
          data={importing}
          onConfirm={() => void replace(importing)}
          onCancel={() => {
            setImporting(null);
          }}
        />
      )}
    </section>
  );
}
