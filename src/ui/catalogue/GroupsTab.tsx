import { useState } from 'react';
import { sortedGroups } from '../../domain/layers.ts';
import type { DataFile, Group } from '../../domain/types.ts';
import { exhibitionsUsingGroup } from '../../domain/validation.ts';
import { ru } from '../../i18n/ru.ts';
import type { EditOutcome } from '../../state/store.ts';
import { useStoreApi } from '../../state/storeContext.ts';
import { ConfirmDialog } from '../common/ConfirmDialog.tsx';
import controls from '../common/controls.module.css';
import { editErrorText } from '../common/editErrorText.ts';
import form from '../common/form.module.css';
import styles from './catalogue.module.css';
import { NameForm } from './NameForm.tsx';

type Editing = { kind: 'new' } | { kind: 'edit'; group: Group } | null;

/** SPEC 5.5 groups tab: sorted by name, with the number of exhibitions; add, rename, delete. */
export function GroupsTab({ data }: { data: DataFile }) {
  const store = useStoreApi();
  const [editing, setEditing] = useState<Editing>(null);
  const [confirming, setConfirming] = useState<Group | null>(null);
  const [error, setError] = useState<string | null>(null);
  const groups = sortedGroups(data.groups);

  function report(outcome: EditOutcome) {
    setError(outcome.ok ? null : editErrorText(outcome.error));
  }

  function onDelete(group: Group) {
    if (exhibitionsUsingGroup(data, group.id).length > 0) setConfirming(group);
    else report(store.getState().deleteGroup(group.id));
  }

  return (
    <>
      {error !== null && (
        <p className={styles.message} role="alert">
          {error}
        </p>
      )}
      {groups.length === 0 ? (
        <p className={controls.hint}>{ru.catalogue.noGroups}</p>
      ) : (
        <div className={styles.list}>
          <table className={styles.table} data-testid="group-table">
            <thead>
              <tr>
                <th scope="col">{ru.catalogue.name}</th>
                <th scope="col">{ru.catalogue.exhibitionsCount}</th>
                <th scope="col">
                  <span className={form.visuallyHidden}>{ru.common.edit}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.id}>
                  <td>{g.name}</td>
                  <td>{exhibitionsUsingGroup(data, g.id).length}</td>
                  <td className={styles.actions}>
                    <button
                      type="button"
                      className={controls.link}
                      aria-label={`${ru.catalogue.rename}: ${g.name}`}
                      onClick={() => {
                        setEditing({ kind: 'edit', group: g });
                      }}
                    >
                      {ru.catalogue.rename}
                    </button>
                    <button
                      type="button"
                      className={controls.link}
                      aria-label={`${ru.common.delete}: ${g.name}`}
                      onClick={() => {
                        onDelete(g);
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
          {ru.catalogue.addGroup}
        </button>
      </div>
      {editing !== null && (
        <NameForm
          title={editing.kind === 'new' ? ru.catalogue.newGroup : ru.catalogue.editGroup}
          initialName={editing.kind === 'edit' ? editing.group.name : ''}
          testId="group-form"
          onSave={(name) =>
            store.getState().saveGroup(editing.kind === 'edit' ? editing.group.id : null, name)
          }
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
      {confirming !== null && (
        <ConfirmDialog
          title={ru.catalogue.deleteGroupTitle}
          text={ru.catalogue.deleteGroupText(
            confirming.name,
            exhibitionsUsingGroup(data, confirming.id).length,
          )}
          confirmLabel={ru.common.delete}
          onConfirm={() => {
            report(store.getState().deleteGroup(confirming.id));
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
