import { useState } from 'react';
import { ru } from '../../i18n/ru.ts';
import { useStoreApi } from '../../state/storeContext.ts';
import { ConfirmDialog } from '../common/ConfirmDialog.tsx';
import controls from '../common/controls.module.css';

/**
 * «Выйти» (SPEC 5.13): saves pending changes first; if they cannot be saved (offline, error), asks
 * «Несохранённые изменения будут потеряны. Выйти?». The store then reloads the page.
 */
export function SignOutButton({ primary = false }: { primary?: boolean }) {
  const store = useStoreApi();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  async function signOut(discard: boolean) {
    setAsking(false);
    setBusy(true);
    const result = await store.getState().signOut({ discard });
    if (result === 'unsaved') {
      setBusy(false);
      setAsking(true);
    }
  }

  return (
    <>
      <button
        type="button"
        className={primary ? [controls.button, controls.primary].join(' ') : controls.button}
        disabled={busy}
        onClick={() => void signOut(false)}
      >
        {ru.account.signOut}
      </button>
      {asking && (
        <ConfirmDialog
          title={ru.account.unsavedTitle}
          text={ru.account.unsavedText}
          confirmLabel={ru.account.signOut}
          onConfirm={() => void signOut(true)}
          onCancel={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}
