import { useRef, useState } from 'react';
import { reportLogos, type LogoReport } from '../../domain/logoImport.ts';
import type { DataFile, Event, Exhibition, Id } from '../../domain/types.ts';
import { eventsUsingExhibition } from '../../domain/validation.ts';
import { ru } from '../../i18n/ru.ts';
import { isWritable } from '../../state/store.ts';
import { useCalendarStore, useStoreApi } from '../../state/storeContext.ts';
import controls from '../common/controls.module.css';
import { editErrorText } from '../common/editErrorText.ts';
import form from '../common/form.module.css';
import styles from './catalogue.module.css';
import { ExhibitionForm } from './ExhibitionForm.tsx';
import { InUseMessage } from './InUseMessage.tsx';
import { LogoImportDialog } from './LogoImportDialog.tsx';
import { readLogoZip } from './logoZipImport.ts';

type Editing = { kind: 'new' } | { kind: 'edit'; exhibition: Exhibition } | null;
type Problem = { kind: 'inUse'; events: Event[] } | { kind: 'text'; text: string } | null;
type LogoImport = { kind: 'reading' } | { kind: 'report'; report: LogoReport } | null;

/** SPEC 5.5 exhibitions tab: logo, name, short name, defaults, number of events. */
export function ExhibitionsTab({ data }: { data: DataFile }) {
  const store = useStoreApi();
  const [editing, setEditing] = useState<Editing>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [logoImport, setLogoImport] = useState<LogoImport>(null);
  const editable = useCalendarStore(isWritable);
  const zipInput = useRef<HTMLInputElement>(null);
  const countries = new Map(data.countries.map((c) => [c.id, c.name]));
  const directions = new Map(data.directions.map((d) => [d.id, d.name]));
  const groups = new Map(data.groups.map((g) => [g.id, g.name]));
  const groupNames = (ids: readonly string[]) =>
    ids
      .map((g) => groups.get(g) ?? '')
      .sort((a, b) => a.localeCompare(b, 'ru'))
      .join(', ');
  const sorted = [...data.exhibitions].sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  function onDelete(id: Id) {
    const outcome = store.getState().deleteExhibition(id);
    if (outcome.ok) setProblem(null);
    else if (outcome.error === 'inUse')
      setProblem({ kind: 'inUse', events: eventsUsingExhibition(data, id) });
    else setProblem({ kind: 'text', text: editErrorText(outcome.error) });
  }

  /** SPEC 5.12: read the archive into a report; nothing changes until «Применить». */
  async function onZip(file: File) {
    setProblem(null);
    setLogoImport({ kind: 'reading' });
    try {
      const result = await readLogoZip(file, data.exhibitions);
      if (result.ok) {
        setLogoImport({ kind: 'report', report: result.report });
        return;
      }
      setProblem({ kind: 'text', text: ru.logoImport[result.error] });
    } catch (e) {
      console.error(e);
      setProblem({ kind: 'text', text: ru.logoImport.archiveUnreadable });
    }
    setLogoImport(null);
  }

  return (
    <>
      {problem?.kind === 'inUse' && <InUseMessage data={data} events={problem.events} />}
      {problem?.kind === 'text' && (
        <p className={styles.message} role="alert">
          {problem.text}
        </p>
      )}
      <div className={styles.list}>
        <table className={styles.table} data-testid="exhibition-table">
          <thead>
            <tr>
              <th scope="col">{ru.catalogue.logo}</th>
              <th scope="col">{ru.catalogue.name}</th>
              <th scope="col">{ru.catalogue.shortName}</th>
              <th scope="col">{ru.catalogue.defaultCity}</th>
              <th scope="col">{ru.catalogue.defaultCountry}</th>
              <th scope="col">{ru.catalogue.defaultColor}</th>
              <th scope="col">{ru.catalogue.direction}</th>
              <th scope="col">{ru.catalogue.groups}</th>
              <th scope="col">{ru.catalogue.events}</th>
              <th scope="col">
                <span className={form.visuallyHidden}>{ru.common.edit}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((x) => (
              <tr key={x.id}>
                <td>
                  {x.logo === null ? (
                    ''
                  ) : (
                    <img className={form.thumb} src={x.logo.dataUrl} alt={ru.catalogue.logo} />
                  )}
                </td>
                <td>{x.name}</td>
                <td className={styles.shortName}>{x.shortName}</td>
                <td>{x.defaultCity}</td>
                <td>
                  {x.defaultCountryId === null ? '' : (countries.get(x.defaultCountryId) ?? '')}
                </td>
                <td>
                  <span className={form.swatch} style={{ background: x.defaultColor }} />
                </td>
                <td>
                  {x.directionId === null
                    ? ru.catalogue.noDirection
                    : (directions.get(x.directionId) ?? '')}
                </td>
                <td>{groupNames(x.groupIds)}</td>
                <td>{eventsUsingExhibition(data, x.id).length}</td>
                <td className={styles.actions}>
                  <button
                    type="button"
                    className={controls.link}
                    aria-label={`${ru.common.edit}: ${x.name}`}
                    onClick={() => {
                      setEditing({ kind: 'edit', exhibition: x });
                    }}
                  >
                    {ru.common.edit}
                  </button>
                  <button
                    type="button"
                    className={controls.link}
                    aria-label={`${ru.common.delete}: ${x.name}`}
                    onClick={() => {
                      onDelete(x.id);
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
      <div className={styles.toolbar}>
        {logoImport?.kind === 'reading' && (
          <span className={styles.importStatus} role="status">
            {ru.logoImport.reading}
          </span>
        )}
        <button
          type="button"
          className={controls.button}
          title={ru.logoImport.hint}
          // Not `disabled` while reading: a disabled button loses the focus, and the report
          // dialog must return it here (SPEC 5.9).
          disabled={!editable}
          aria-disabled={logoImport !== null}
          onClick={() => {
            if (logoImport === null) zipInput.current?.click();
          }}
        >
          {ru.logoImport.open}
        </button>
        <input
          ref={zipInput}
          className={form.fileInput}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          data-testid="logo-zip-input"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file !== undefined) void onZip(file);
          }}
        />
        <button
          type="button"
          className={controls.button}
          onClick={() => {
            setEditing({ kind: 'new' });
          }}
        >
          {ru.catalogue.addExhibition}
        </button>
      </div>
      {editing !== null && (
        <ExhibitionForm
          data={data}
          exhibition={editing.kind === 'edit' ? editing.exhibition : null}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
      {logoImport?.kind === 'report' && (
        <LogoImportDialog
          report={logoImport.report}
          onApply={() => {
            store.getState().applyLogos(reportLogos(logoImport.report));
            setLogoImport(null);
          }}
          onClose={() => {
            setLogoImport(null);
          }}
        />
      )}
    </>
  );
}
