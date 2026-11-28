import { describe, expect, it } from 'vitest';
import { v2ToV3 } from '../../../../src/storage/migrations/v2ToV3.ts';
import { parseDataFile } from '../../../../src/storage/schema.ts';
import v2 from '../../../fixtures/v2-minimal.json' with { type: 'json' };
import v3 from '../../../fixtures/v3-minimal.json' with { type: 'json' };

describe('v2 → v3 (SPEC 4.5)', () => {
  it('turns the real v2 fixture into the v3 fixture', () => {
    expect(v2ToV3(structuredClone(v2))).toEqual(v3);
  });

  it('gives every exhibition no direction and no groups, and an empty filter', () => {
    const out = v2ToV3(structuredClone(v2)) as typeof v3;
    expect(out.directions).toEqual([]);
    expect(out.groups).toEqual([]);
    for (const x of out.exhibitions) expect(x).toMatchObject({ directionId: null, groupIds: [] });
    expect(out.settings.layers).toEqual({ directionIds: [], groupIds: [], cities: [] });
  });

  it('keeps fields that are already present', () => {
    const raw = structuredClone(v2) as Record<string, unknown>;
    raw.groups = [{ id: 'g1', name: 'A' }];
    const [x] = raw.exhibitions as Record<string, unknown>[];
    if (x === undefined) throw new Error('fixture has an exhibition');
    x.groupIds = ['g1'];
    const out = v2ToV3(raw) as typeof v3;
    expect(out.groups).toEqual([{ id: 'g1', name: 'A' }]);
    expect(out.exhibitions[0]?.groupIds).toEqual(['g1']);
    expect(out.settings).toMatchObject({ lastYear: 2027, weekendTint: 'pink' });
  });

  it('does not change its input', () => {
    const raw = structuredClone(v2);
    v2ToV3(raw);
    expect(raw).toEqual(v2);
  });

  it('runs on load: a v2 file opens as valid v3 data', () => {
    expect(parseDataFile(JSON.stringify(v2))).toEqual({ kind: 'ok', data: v3, migratedFrom: 2 });
  });
});
