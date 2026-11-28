// Layer filter (SPEC 5.11) and its text for the PDF subtitle (3.2) and the toolbar chip (5.2).
// Pure: everything is read from the data passed in.
import { ru } from '../i18n/ru.ts';
import { compareISO } from './dates.ts';
import { sortedDirections } from './editing.ts';
import type { DataFile, Event, Exhibition, Group, Id, Layers } from './types.ts';

export const EMPTY_LAYERS: Layers = { directionIds: [], groupIds: [], cities: [] };

/** Cities are compared trimmed and case-insensitively. */
export function cityKey(city: string): string {
  return city.trim().toLocaleLowerCase('ru');
}

/**
 * Distinct non-empty cities of the events, each with the spelling of its earliest event,
 * sorted alphabetically (SPEC 5.11).
 */
export function layerCities(events: readonly Event[]): string[] {
  const earliest = [...events].sort(
    (a, b) => compareISO(a.start, b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const byKey = new Map<string, string>();
  for (const e of earliest) {
    const city = e.city.trim();
    const key = cityKey(city);
    if (key !== '' && !byKey.has(key)) byKey.set(key, city);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'ru'));
}

export function isLayerActive(layers: Layers): boolean {
  return layers.directionIds.length > 0 || layers.groupIds.length > 0 || layers.cities.length > 0;
}

function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Groups as listed in the panel and the catalogue: by name (SPEC 5.5, 5.11). */
export function sortedGroups(groups: readonly Group[]): Group[] {
  return [...groups].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

/**
 * The stored filter without entries that no longer exist (deleted direction or group, city no
 * longer used), without duplicates, in panel order (SPEC 5.11). Returns the same object when
 * nothing changes.
 */
export function pruneLayers(data: DataFile): Layers {
  const layers = data.settings.layers;
  const checkedDirections = new Set(layers.directionIds);
  const directionIds: (Id | null)[] = sortedDirections(data.directions)
    .map((d): Id | null => d.id)
    .concat([null])
    .filter((id) => checkedDirections.has(id));
  const checkedGroups = new Set(layers.groupIds);
  const groupIds = sortedGroups(data.groups)
    .map((g) => g.id)
    .filter((id) => checkedGroups.has(id));
  const checkedCities = new Set(layers.cities.map(cityKey));
  const cities = layerCities(data.events).filter((c) => checkedCities.has(cityKey(c)));
  if (
    sameList(directionIds, layers.directionIds) &&
    sameList(groupIds, layers.groupIds) &&
    sameList(cities, layers.cities)
  ) {
    return layers;
  }
  return { directionIds, groupIds, cities };
}

/**
 * OR within a section, AND between sections; an empty section matches everything. An event with
 * an empty city never matches a city filter (SPEC 5.11).
 */
export function eventMatchesLayers(
  event: Event,
  exhibition: Exhibition | undefined,
  layers: Layers,
): boolean {
  if (layers.directionIds.length > 0) {
    const direction = exhibition?.directionId ?? null;
    if (!layers.directionIds.includes(direction)) return false;
  }
  if (layers.groupIds.length > 0) {
    const groups = exhibition?.groupIds ?? [];
    if (!layers.groupIds.some((g) => groups.includes(g))) return false;
  }
  if (layers.cities.length > 0) {
    const key = cityKey(event.city);
    if (key === '' || !layers.cities.some((c) => cityKey(c) === key)) return false;
  }
  return true;
}

/** The events shown and printed under the data's layer filter (stale entries ignored). */
export function filterEvents(data: DataFile): Event[] {
  const layers = pruneLayers(data);
  if (!isLayerActive(layers)) return data.events;
  const exhibitions = new Map(data.exhibitions.map((x) => [x.id, x]));
  return data.events.filter((e) => eventMatchesLayers(e, exhibitions.get(e.exhibitionId), layers));
}

export type LayerSection = keyof typeof ru.layers.sections;

export interface LayerPart {
  section: LayerSection;
  values: string[];
}

/** Active sections with their value names, in panel order (SPEC 3.2). */
export function layerParts(data: DataFile): LayerPart[] {
  const layers = pruneLayers(data);
  const directionNames = new Map(data.directions.map((d) => [d.id, d.name]));
  const groupNames = new Map(data.groups.map((g) => [g.id, g.name]));
  const parts: LayerPart[] = [
    {
      section: 'directions',
      values: layers.directionIds.map((id) =>
        id === null ? ru.layers.noDirection : (directionNames.get(id) ?? ''),
      ),
    },
    { section: 'groups', values: layers.groupIds.map((id) => groupNames.get(id) ?? '') },
    { section: 'cities', values: [...layers.cities] },
  ];
  return parts.filter((p) => p.values.length > 0);
}

/**
 * «Направление: Транспорт · Город: Минск»: singular label for one value, plural for several
 * (SPEC 3.2). Empty when no filter is active.
 */
export function layerSummaryText(parts: readonly LayerPart[]): string {
  return parts
    .map((p) => {
      const labels = ru.layers.sections[p.section];
      const label = p.values.length === 1 ? labels.singular : labels.plural;
      return `${label}: ${p.values.join(', ')}`;
    })
    .join(' · ');
}
