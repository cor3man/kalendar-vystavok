import { useState } from 'react';
import { ru } from '../../i18n/ru.ts';
import { useCalendarStore } from '../../state/storeContext.ts';
import { SettingsDialog } from '../settings/SettingsDialog.tsx';
import styles from './Toolbar.module.css';

/**
 * Toolbar «Настройки» (SPEC 5.2, 5.10). Data of a newer app disables it (nothing is saved); offline
 * it opens with only the personal settings enabled (SPEC 4.6).
 */
export function SettingsButton() {
  const [open, setOpen] = useState(false);
  const editable = useCalendarStore((s) => s.phase.kind === 'ready' && s.readOnly === null);
  return (
    <>
      <button
        type="button"
        className={styles.button}
        disabled={!editable}
        onClick={() => {
          setOpen(true);
        }}
      >
        {ru.settings.open}
      </button>
      {open && editable && (
        <SettingsDialog
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
