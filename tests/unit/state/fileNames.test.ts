import { describe, expect, it } from 'vitest';
import {
  beforeImportFileName,
  exportFileName,
  invalidFileName,
} from '../../../src/state/fileNames.ts';

describe('download file names (SPEC 4.7)', () => {
  const at = new Date(2027, 0, 5, 8, 4, 9).getTime();

  it('names the export by the local date', () => {
    expect(exportFileName(at)).toBe('kalendar-data_2027-01-05.json');
  });

  it('names the download before an import by the local date and time', () => {
    expect(beforeImportFileName(at)).toBe('kalendar-data_before-import_2027-01-05_08-04-09.json');
  });

  it('names the download of invalid data by the local date and time (SPEC 4.4)', () => {
    expect(invalidFileName(at)).toBe('kalendar-data_invalid_2027-01-05_08-04-09.json');
  });
});
