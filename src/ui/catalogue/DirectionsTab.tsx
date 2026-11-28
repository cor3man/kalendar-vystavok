import { useEffect, useId, useState } from 'react';
import { sortedDirections } from '../../domain/editing.ts';
import type { DataFile, Direction } from '../../domain/types.ts';
import { exhibitionsUsingDirection } from '../../domain/validation.ts';
import { ru } from '../../i18n/ru.ts';
import type { EditOutcome } from '../../state/store.ts';
import { useStoreApi } from '../../state/storeContext.ts';
import { ConfirmDialog } from '../common/ConfirmDialog.tsx';
import controls from '../common/controls.module.css';
import { editErrorText } from '../common/editErrorText.ts';
import form from '../common/form.module.css';
import styles from './catalogue.module.css';
import { NameForm } from './NameForm.tsx';

type Editing = { kind: 'new' } | { kind: 'edit'; direction: Direction } | null;

/** DOM id of a row's ↑ (−1) or ↓ (+1) button. */
function moveButtonId(prefix: string, directionId: string, delta: -1 | 1): string {
  return `${prefix}-${directionId}-${delta < 0 ? 'up' : 'down'}`;
}

/** SPEC 5.5 directions tab: in order, with the number of exhibitions; add, rename, move, delete. */
export function DirectionsTab({ data }: { data: DataFile }) {
  const store = useStoreApi();
  const id = useId();
  const [editing, setEditing] = useState<Editing>(null);
  const [confirming, setConfirming] = useState<Direction | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Keeps the keyboard focus on the moved row (its button may become disabled at an end). */
  const [moved, setMoved] = useState<{ id: string; delta: -1 | 1 } | null>(null);
  const directions = sortedDirections(data.directions);
  const buttonId = (directionId: string, delta: -1 | 1) => moveButtonId(id, directionId, delta);

  useEffect(() => {
    if (moved === null) return;
    const same = document.getElementById(moveButtonId(id, moved.id, moved.delta));
    const other = document.getElementById(moveButtonId(id, moved.id, moved.delta < 0 ? 1 : -1));
    const target = same instanceof HTMLButtonElement && !same.disabled ? same : other;
    target?.focus();
  }, [id, moved]);

  function report(outcome: EditOutcome) {
    setError(outcome.ok ? null : editErrorText(outcome.error));
  }

  function onDelete(direction: Direction) {
    if (exhibitionsUsingDirection(data, direction.id).length > 0) setConfirming(direction);
    else report(store.getState().deleteDirection(direction.id));
  }

  function onMove(direction: Direction, delta: -1 | 1) {
    report(store.getState().moveDirection(direction.id, delta));
    setMoved({ id: direction.id, delta });
  }

  return (
    <>
      {error !== null && (
        <p className={styles.message} role="alert">
          {error}
        </p>
      )}
      {directions.length === 0 ? (
        <p className={controls.hint}>{ru.catalogue.noDirections}</p>
      ) : (
        <div className={styles.list}>
          <table className={styles.table} data-testid="direction-table">
            <thead>
              <tr>
                <th scope="col">{ru.catalogue.order}</th>
                <th scope="col">{ru.catalogue.name}</th>
                <th scope="col">{ru.catalogue.exhibitionsCount}</th>
                <th scope="col">
                  <span className={form.visuallyHidden}>{ru.common.edit}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {directions.map((d, i) => (
                <tr key={d.id}>
                  <td className={styles.actions}>
                    <button
                      id={buttonId(d.id, -1)}
                      type="button"
                      className={[controls.link, styles.move].join(' ')}
                      aria-label={ru.catalogue.moveUp(d.name)}
                      disabled={i === 0}
                      onClick={() => {
                        onMove(d, -1);
                      }}
                    >
                      ↑
                    </button>
                    <button
                      id={buttonId(d.id, 1)}
                      type="button"
                      className={[controls.link, styles.move].join(' ')}
                      aria-label={ru.catalogue.moveDown(d.name)}
                      disabled={i === directions.length - 1}
                      onClick={() => {
                        onMove(d, 1);
                      }}
                    >
                      ↓
                    </button>
                  </td>
                  <td>{d.name}</td>
                  <td>{exhibitionsUsingDirection(data, d.id).length}</td>
                  <td className={styles.actions}>
                    <button
                      type="button"
                      className={controls.link}
                      aria-label={`${ru.catalogue.rename}: ${d.name}`}
                      onClick={() => {
                        setEditing({ kind: 'edit', direction: d });
                      }}
                    >
                      {ru.catalogue.rename}
                    </button>
                    <button
                      type="button"
                      className={controls.link}
                      aria-label={`${ru.common.delete}: ${d.name}`}
                      onClick={() => {
                        onDelete(d);
                      }}
                    >
                      {ru.common.delete}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={styles.toolbar}>
        <button
          type="button"
          className={controls.button}
          onClick={() => {
            setEditing({ kind: 'new' });
          }}
        >
          {ru.catalogue.addDirection}
        </button>
      </div>
      {editing !== null && (
        <NameForm
          title={editing.kind === 'new' ? ru.catalogue.newDirection : ru.catalogue.editDirection}
          initialName={editing.kind === 'edit' ? editing.direction.name : ''}
          testId="direction-form"
          onSave={(name) =>
            store
              .getState()
              .saveDirection(editing.kind === 'edit' ? editing.direction.id : null, name)
          }
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
      {confirming !== null && (
        <ConfirmDialog
          title={ru.catalogue.deleteDirectionTitle}
          text={ru.catalogue.deleteDirectionText(
            confirming.name,
            exhibitionsUsingDirection(data, confirming.id).length,
          )}
          confirmLabel={ru.common.delete}
          onConfirm={() => {
            report(store.getState().deleteDirection(confirming.id));
            setConfirming(null);
          }}
          onCancel={() => {
            setConfirming(null);
          }}
        />
      )}
    </>
  );
}
