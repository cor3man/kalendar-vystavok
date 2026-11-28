// Name folding for comparisons (SPEC 4.1 unique names, 5.12 logo matching).
// Names are stored as typed; only comparisons use the folded form.

/**
 * Folded form of a name: Unicode NFC (macOS writes й and ё decomposed), trimmed, runs of
 * whitespace collapsed to one space, lower-cased with Russian rules, and ё treated as е.
 */
export function foldName(name: string): string {
  return name
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('ru')
    .replace(/ё/g, 'е');
}
