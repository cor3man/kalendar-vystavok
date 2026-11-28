// v2 → v3 (SPEC 4.5, M7): directions, groups and the layer filter.
import type { Migration, RawData } from './types.ts';

function isRecord(value: unknown): value is RawData {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Adds the empty v3 fields; fields already present are kept, so a hand-edited file is not overwritten. */
export const v2ToV3: Migration = (raw) => {
  const settings = isRecord(raw.settings) ? raw.settings : {};
  const exhibitions = Array.isArray(raw.exhibitions)
    ? raw.exhibitions.map((x: unknown) =>
        isRecord(x) ? { directionId: null, groupIds: [], ...x } : x,
      )
    : raw.exhibitions;
  return {
    directions: [],
    groups: [],
    ...raw,
    schemaVersion: 3,
    exhibitions,
    settings: { layers: { directionIds: [], groupIds: [], cities: [] }, ...settings },
  };
};
