import { useEffect, useRef } from 'react';
import { sortedDirections } from '../../domain/editing.ts';
import { cityKey, EMPTY_LAYERS, layerCities, sortedGroups } from '../../domain/layers.ts';
import type { DataFile, Id, Layers } from '../../domain/types.ts';
import { ru } from '../../i18n/ru.ts';
import { useStoreApi } from '../../state/storeContext.ts';
import controls from '../common/controls.module.css';
import styles from './layers.module.css';

interface LayersPanelProps {
  id: string;
  data: DataFile;
}

interface Entry<T> {
  key: string;
  value: T;
  label: string;
}

/** Toggles a value in a list, keeping the others. */
function toggle<T>(list: readonly T[], value: T, on: boolean): T[] {
  const rest = list.filter((x) => x !== value);
  return on ? [...rest, value] : rest;
}

/** The three checkbox sections of SPEC 5.11 and «Показать все». */
export function LayersPanel({ id, data }: LayersPanelProps) {
  const store = useStoreApi();
  const ref = useRef<HTMLDivElement>(null);
  const layers = data.settings.layers;

  // Focus the first checkbox when the panel opens, so it can be used from the keyboard at once.
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, []);

  function set(next: Layers) {
    store.getState().setLayers(next);
  }

  const directions: Entry<Id | null>[] = [
    ...sortedDirections(data.directions).map((d) => ({ key: d.id, value: d.id, label: d.name })),
    { key: '', value: null, label: ru.layers.noDirection },
  ];
  const groups: Entry<Id>[] = sortedGroups(data.groups).map((g) => ({
    key: g.id,
    value: g.id,
    label: g.name,
  }));
  const checkedCities = new Set(layers.cities.map(cityKey));
  const cities = layerCities(data.events);
  const s = ru.layers.sections;

  return (
    <div
      ref={ref}
      id={id}
      className={styles.panel}
      role="group"
      aria-labelledby={`${id}-title`}
      data-testid="layers-panel"
    >
      <h2 id={`${id}-title`} className={styles.title}>
        {ru.layers.panelTitle}
      </h2>
      <fieldset className={styles.section}>
        <legend>{s.directions.plural}</legend>
        {directions.map((d) => (
          <label key={d.key}>
            <input
              type="checkbox"
              checked={layers.directionIds.includes(d.value)}
              onChange={(e) => {
                const directionIds = toggle(layers.directionIds, d.value, e.currentTarget.checked);
                set({ ...layers, directionIds });
              }}
            />
            {d.label}
          </label>
        ))}
      </fieldset>
      <fieldset className={styles.section}>
        <legend>{s.groups.plural}</legend>
        {groups.length === 0 ? (
          <p className={styles.hint}>{ru.layers.noGroups}</p>
        ) : (
          groups.map((g) => (
            <label key={g.key}>
              <input
                type="checkbox"
                checked={layers.groupIds.includes(g.value)}
                onChange={(e) => {
                  const groupIds = toggle(layers.groupIds, g.value, e.currentTarget.checked);
                  set({ ...layers, groupIds });
                }}
              />
              {g.label}
            </label>
          ))
        )}
      </fieldset>
      <fieldset className={styles.section}>
        <legend>{s.cities.plural}</legend>
        {cities.length === 0 ? (
          <p className={styles.hint}>{ru.layers.noCities}</p>
        ) : (
          cities.map((city) => (
            <label key={cityKey(city)}>
              <input
                type="checkbox"
                checked={checkedCities.has(cityKey(city))}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  const rest = layers.cities.filter((c) => cityKey(c) !== cityKey(city));
                  set({ ...layers, cities: on ? [...rest, city] : rest });
                }}
              />
              {city}
            </label>
          ))
        )}
      </fieldset>
      <div>
        <button
          type="button"
          className={controls.button}
          onClick={() => {
            set(EMPTY_LAYERS);
          }}
        >
          {ru.layers.showAll}
        </button>
      </div>
    </div>
  );
}
