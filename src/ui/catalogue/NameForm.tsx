import { useId, useState, type SyntheticEvent } from 'react';
import type { EditOutcome } from '../../state/store.ts';
import { ru } from '../../i18n/ru.ts';
import controls from '../common/controls.module.css';
import { Dialog } from '../common/Dialog.tsx';
import { editErrorText } from '../common/editErrorText.ts';
import form from '../common/form.module.css';

interface NameFormProps {
  title: string;
  initialName: string;
  testId: string;
  /** Saves the name; the form closes on success and shows the reason otherwise. */
  onSave: (name: string) => EditOutcome;
  onClose: () => void;
}

/** Add / rename a direction or a group: one name field (SPEC 5.5). */
export function NameForm({ title, initialName, testId, onSave, onClose }: NameFormProps) {
  const formId = useId();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: SyntheticEvent) {
    e.preventDefault();
    const outcome = onSave(name);
    if (outcome.ok) onClose();
    else setError(editErrorText(outcome.error));
  }

  return (
    <Dialog
      title={title}
      testId={testId}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={controls.button} onClick={onClose}>
            {ru.common.cancel}
          </button>
          <button
            type="submit"
            form={formId}
            className={[controls.button, controls.primary].join(' ')}
          >
            {ru.common.save}
          </button>
        </>
      }
    >
      <form id={formId} className={form.form} onSubmit={onSubmit} noValidate>
        <label className={form.field}>
          <span className={form.label}>{ru.catalogue.name}</span>
          <input
            className={form.input}
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value);
              setError(null);
            }}
          />
        </label>
        {error !== null && (
          <p className={form.error} role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
