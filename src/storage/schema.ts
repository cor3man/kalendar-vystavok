// zod schema of the data file (SPEC 4.1, 4.4) and the parse → migrate → validate pipeline.
import { z } from 'zod';
import { compareISO, isValidISO } from '../domain/dates.ts';
import { MAX_RECENT_COLORS, type PersonalSettings } from '../domain/settings.ts';
import type { DataFile } from '../domain/types.ts';
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  migrate,
  type Migration,
  type RawData,
} from './migrations/index.ts';

const APP_ID = 'kalendar-vystavok';

const id = z.string().min(1);
const isoDate = z.string().refine(isValidISO, { message: 'Expected a YYYY-MM-DD date' });
const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Expected a #RRGGBB colour');

const imageData = z.object({
  dataUrl: z.string().regex(/^data:image\/(png|svg\+xml)[;,]/, 'Expected a PNG or SVG data URL'),
  width: z.number().positive(),
  height: z.number().positive(),
});

const country = z.object({ id, name: z.string(), flag: imageData.nullable() });

const exhibition = z.object({
  id,
  name: z.string(),
  shortName: z.string(),
  logo: imageData.nullable(),
  defaultCity: z.string(),
  defaultCountryId: id.nullable(),
  defaultColor: hexColor,
  directionId: id.nullable(),
  groupIds: z.array(id).refine((list) => new Set(list).size === list.length, {
    message: 'Duplicate group id',
  }),
});

const direction = z.object({ id, name: z.string(), order: z.number().int() });
const group = z.object({ id, name: z.string() });

/** Unknown ids and cities are allowed here: the store drops them silently (SPEC 5.11). */
const layers = z.object({
  directionIds: z.array(id.nullable()),
  groupIds: z.array(id),
  cities: z.array(z.string()),
});

const event = z
  .object({
    id,
    exhibitionId: id,
    start: isoDate,
    end: isoDate,
    city: z.string(),
    countryId: id.nullable(),
    color: hexColor,
    held: z.boolean(),
    note: z.string(),
  })
  .refine((e) => !isValidISO(e.start) || !isValidISO(e.end) || compareISO(e.end, e.start) >= 0, {
    message: 'Event ends before it starts',
    path: ['end'],
  });

const holiday = z.object({ date: isoDate, label: z.string() });

const settings = z.object({
  lastYear: z.number().int(),
  lastFormat: z.enum(['year', 'h1', 'h2', 'split']),
  selectionMode: z.enum(['click-shift', 'drag']),
  weekendTint: z.union([z.enum(['grey', 'pink']), hexColor]),
  heldMark: z.enum(['show', 'none']),
  startup: z.enum(['last', 'current']),
  recentColors: z
    .array(hexColor)
    .max(MAX_RECENT_COLORS)
    .refine((list) => new Set(list.map((c) => c.toUpperCase())).size === list.length, {
      message: 'Duplicate colour',
    }),
  layers,
});

const personalSettings = settings.omit({ weekendTint: true, heldMark: true });

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `raw` when it matches `schema`, else a copy of the fallback. */
function fieldOr<T>(schema: z.ZodType<T>, raw: unknown, fallback: T): T {
  const result = schema.safeParse(raw);
  return result.success ? result.data : structuredClone(fallback);
}

/**
 * A user's personal settings document field (SPEC 4.2), read leniently field by field (SPEC 4.4):
 * each valid field is kept, each missing or invalid one gets its value from `defaults`; each list
 * of `layers` counts as a field of its own. Unknown fields are dropped. Never fails: personal
 * settings never make the data invalid.
 */
export function parsePersonalSettings(raw: unknown, defaults: PersonalSettings): PersonalSettings {
  const record = isPlainObject(raw) ? raw : {};
  const shape = personalSettings.shape;
  const rawLayers = isPlainObject(record.layers) ? record.layers : {};
  const layerShape = layers.shape;
  return {
    lastYear: fieldOr(shape.lastYear, record.lastYear, defaults.lastYear),
    lastFormat: fieldOr(shape.lastFormat, record.lastFormat, defaults.lastFormat),
    selectionMode: fieldOr(shape.selectionMode, record.selectionMode, defaults.selectionMode),
    startup: fieldOr(shape.startup, record.startup, defaults.startup),
    recentColors: fieldOr(shape.recentColors, record.recentColors, defaults.recentColors),
    layers: {
      directionIds: fieldOr(
        layerShape.directionIds,
        rawLayers.directionIds,
        defaults.layers.directionIds,
      ),
      groupIds: fieldOr(layerShape.groupIds, rawLayers.groupIds, defaults.layers.groupIds),
      cities: fieldOr(layerShape.cities, rawLayers.cities, defaults.layers.cities),
    },
  };
}

/** Everything except `schemaVersion`, which the pipeline checks and sets itself. */
const body = z
  .object({
    app: z.literal(APP_ID),
    savedAt: z.string(),
    appVersion: z.string(),
    countries: z.array(country),
    exhibitions: z.array(exhibition),
    events: z.array(event),
    holidays: z.array(holiday),
    directions: z.array(direction),
    groups: z.array(group),
    settings,
  })
  .superRefine((d, ctx) => {
    const seen = new Set<string>();
    const lists = [
      ['countries', d.countries],
      ['exhibitions', d.exhibitions],
      ['events', d.events],
      ['directions', d.directions],
      ['groups', d.groups],
    ] as const;
    for (const [key, list] of lists) {
      list.forEach((item, i) => {
        if (seen.has(item.id)) {
          ctx.addIssue({
            code: 'custom',
            message: `Duplicate id ${item.id}`,
            path: [key, i, 'id'],
          });
        }
        seen.add(item.id);
      });
    }
    const countryIds = new Set(d.countries.map((c) => c.id));
    const exhibitionIds = new Set(d.exhibitions.map((x) => x.id));
    const directionIds = new Set(d.directions.map((x) => x.id));
    const groupIds = new Set(d.groups.map((x) => x.id));
    d.exhibitions.forEach((x, i) => {
      if (x.directionId !== null && !directionIds.has(x.directionId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Unknown direction ${x.directionId}`,
          path: ['exhibitions', i, 'directionId'],
        });
      }
      x.groupIds.forEach((g, j) => {
        if (!groupIds.has(g)) {
          ctx.addIssue({
            code: 'custom',
            message: `Unknown group ${g}`,
            path: ['exhibitions', i, 'groupIds', j],
          });
        }
      });
      if (x.defaultCountryId !== null && !countryIds.has(x.defaultCountryId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Unknown country ${x.defaultCountryId}`,
          path: ['exhibitions', i, 'defaultCountryId'],
        });
      }
    });
    d.events.forEach((e, i) => {
      if (!exhibitionIds.has(e.exhibitionId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Unknown exhibition ${e.exhibitionId}`,
          path: ['events', i, 'exhibitionId'],
        });
      }
      if (e.countryId !== null && !countryIds.has(e.countryId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Unknown country ${e.countryId}`,
          path: ['events', i, 'countryId'],
        });
      }
    });
  });

export type ParseResult =
  /** Valid data; `migratedFrom` is the file's old version when migrations ran. */
  | { kind: 'ok'; data: DataFile; migratedFrom: number | null }
  /** Written by a newer app; still readable with the current shape, so it opens read-only. */
  | { kind: 'newer'; data: DataFile; version: number }
  /** Not usable; `issues` are technical English details for the log and the error screen. */
  | { kind: 'invalid'; issues: string[] };

export interface ParseOptions {
  currentVersion?: number;
  migrations?: Readonly<Record<number, Migration>>;
}

function isRecord(value: unknown): value is RawData {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
}

function validate(raw: RawData): { data: DataFile } | { issues: string[] } {
  const result = body.safeParse(raw);
  if (!result.success) return { issues: formatIssues(result.error) };
  const data: DataFile = { ...result.data, schemaVersion: CURRENT_SCHEMA_VERSION };
  return { data };
}

/** Parses a data file's text: JSON → version check → migrations → validation (SPEC 4.4, 4.5). */
export function parseDataFile(text: string, options: ParseOptions = {}): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'invalid', issues: ['(root): Not valid JSON'] };
  }
  return parseDataValue(raw, options);
}

/** The same pipeline for data already parsed, e.g. reassembled from Firestore (SPEC 4.4). */
export function parseDataValue(raw: unknown, options: ParseOptions = {}): ParseResult {
  const current = options.currentVersion ?? CURRENT_SCHEMA_VERSION;
  if (!isRecord(raw) || raw.app !== APP_ID) {
    return { kind: 'invalid', issues: ['(root): Not a kalendar-vystavok data file'] };
  }
  const version = raw.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { kind: 'invalid', issues: ['schemaVersion: Expected a positive integer'] };
  }

  if (version > current) {
    const v = validate(raw);
    return 'data' in v
      ? { kind: 'newer', data: v.data, version }
      : { kind: 'invalid', issues: v.issues };
  }

  let migrated: RawData = raw;
  if (version < current) {
    try {
      migrated = migrate(raw, version, current, options.migrations ?? MIGRATIONS);
    } catch (error: unknown) {
      return { kind: 'invalid', issues: [`schemaVersion: ${String(error)}`] };
    }
  }
  const v = validate(migrated);
  if (!('data' in v)) return { kind: 'invalid', issues: v.issues };
  return { kind: 'ok', data: v.data, migratedFrom: version < current ? version : null };
}

/** Serialises data the way it is written to disk and exported. */
export function serializeDataFile(data: DataFile): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}
