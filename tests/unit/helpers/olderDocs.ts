// Firestore documents as an older app version would have stored a data file of its schema
// version (SPEC 4.2, 4.5): the main document with its version's fields and only the shared
// settings that version had, the countries apart. Used to test that loading migrates live data.

export interface OlderDocs {
  main: Record<string, unknown>;
  countries: Record<string, { name: string; flag: unknown }>;
}

const SHARED_KEYS = ['weekendTint', 'heldMark'];

export function olderDocs(file: Record<string, unknown>, revision = 1): OlderDocs {
  const { countries, settings, ...rest } = file;
  const list = Array.isArray(countries)
    ? (countries as { id: string; name: string; flag: unknown }[])
    : [];
  const all = typeof settings === 'object' && settings !== null ? settings : {};
  const shared = Object.fromEntries(Object.entries(all).filter(([k]) => SHARED_KEYS.includes(k)));
  return {
    main: {
      ...rest,
      // v1 stored no shared settings at all.
      ...(Object.keys(shared).length > 0 ? { settings: shared } : {}),
      countryOrder: list.map((c) => c.id),
      revision,
    },
    countries: Object.fromEntries(list.map((c) => [c.id, { name: c.name, flag: c.flag }])),
  };
}
