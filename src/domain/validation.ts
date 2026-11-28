// Business rules of SPEC 4.1: unique names, in-use checks.
import { foldName } from './names.ts';
import type { DataFile, Event, Exhibition, Id } from './types.ts';

/**
 * True when no other item (ignoring `exceptId`) has the same folded name (`foldName`: case,
 * whitespace, ё / е, NFC). An item that keeps its stored name is always accepted, so two older
 * names that only became equal under the folding stay saveable; a rename into a clash is not.
 */
export function isNameUnique(
  name: string,
  items: readonly { id: Id; name: string }[],
  exceptId: Id | null = null,
): boolean {
  const own = items.find((it) => it.id === exceptId);
  if (own?.name.trim() === name.trim()) return true;
  const n = foldName(name);
  return !items.some((it) => it.id !== exceptId && foldName(it.name) === n);
}

/** Events that use an exhibition; it cannot be deleted while this is non-empty. */
export function eventsUsingExhibition(data: Pick<DataFile, 'events'>, exhibitionId: Id): Event[] {
  return data.events.filter((e) => e.exhibitionId === exhibitionId);
}

/** Events that use a country; it cannot be deleted while this is non-empty. */
export function eventsUsingCountry(data: Pick<DataFile, 'events'>, countryId: Id): Event[] {
  return data.events.filter((e) => e.countryId === countryId);
}

/** Exhibitions with this direction; deleting it asks for confirmation when non-empty (SPEC 4.1). */
export function exhibitionsUsingDirection(
  data: Pick<DataFile, 'exhibitions'>,
  directionId: Id,
): Exhibition[] {
  return data.exhibitions.filter((x) => x.directionId === directionId);
}

/** Exhibitions in this group; deleting it asks for confirmation when non-empty (SPEC 4.1). */
export function exhibitionsUsingGroup(
  data: Pick<DataFile, 'exhibitions'>,
  groupId: Id,
): Exhibition[] {
  return data.exhibitions.filter((x) => x.groupIds.includes(groupId));
}
