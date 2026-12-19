// Names of the JSON files the app downloads (SPEC 4.7). Local time: the names are human-readable
// timestamps of moments on the user's PC, not calendar logic.
import { todayISO } from './clock.ts';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** "Экспорт" and the save-error backup: `kalendar-data_YYYY-MM-DD.json`. */
export function exportFileName(nowMs: number): string {
  return `kalendar-data_${todayISO(new Date(nowMs))}.json`;
}

/** The automatic download before an import: `kalendar-data_before-import_YYYY-MM-DD_HH-mm-ss.json`. */
export function beforeImportFileName(nowMs: number): string {
  const d = new Date(nowMs);
  const time = `${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
  return `kalendar-data_before-import_${todayISO(d)}_${time}.json`;
}
