import { describe, expect, it } from 'vitest';
import {
  cityKey,
  eventMatchesLayers,
  filterEvents,
  isLayerActive,
  layerCities,
  layerParts,
  layerSummaryText,
  pruneLayers,
} from '../../../src/domain/layers.ts';
import type { DataFile, Event, Exhibition, Layers } from '../../../src/domain/types.ts';
import fixture from '../../fixtures/v3-minimal.json' with { type: 'json' };

const base = fixture as DataFile;

function event(id: string, exhibitionId: string, city: string, start = '2027-05-10'): Event {
  return {
    id,
    exhibitionId,
    start,
    end: start,
    city,
    countryId: null,
    color: '#D2D2D2',
    held: false,
    note: '',
  };
}

function exhibition(id: string, directionId: string | null, groupIds: string[]): Exhibition {
  return {
    id,
    name: id,
    shortName: id,
    logo: null,
    defaultCity: '',
    defaultCountryId: null,
    defaultColor: '#D2D2D2',
    directionId,
    groupIds,
  };
}

/** Directions T (transport) and F (food), groups A and B, four exhibitions, five events. */
function sample(layers: Partial<Layers> = {}): DataFile {
  return {
    ...base,
    directions: [
      { id: 'dF', name: 'Еда', order: 1 },
      { id: 'dT', name: 'Транспорт', order: 0 },
    ],
    groups: [
      { id: 'gB', name: 'Б-группа' },
      { id: 'gA', name: 'А-группа' },
    ],
    exhibitions: [
      exhibition('x1', 'dT', ['gA']),
      exhibition('x2', 'dF', ['gA', 'gB']),
      exhibition('x3', null, ['gB']),
      exhibition('x4', null, []),
    ],
    events: [
      event('e1', 'x1', 'Минск'),
      event('e2', 'x2', ' минск ', '2027-01-01'),
      event('e3', 'x3', 'Москва'),
      event('e4', 'x4', ''),
      event('e5', 'x1', 'Баку'),
    ],
    settings: {
      ...base.settings,
      layers: { directionIds: [], groupIds: [], cities: [], ...layers },
    },
  };
}

const ids = (events: readonly Event[]) => events.map((e) => e.id);

describe('layerCities', () => {
  it('lists distinct trimmed cities case-insensitively, with the earliest spelling, sorted', () => {
    expect(layerCities(sample().events)).toEqual(['Баку', 'минск', 'Москва']);
  });

  it('compares cities trimmed and in lower case', () => {
    expect(cityKey('  МИНСК ')).toBe('минск');
  });
});

describe('matching (SPEC 5.11)', () => {
  it('shows everything with no filter', () => {
    const data = sample();
    expect(isLayerActive(data.settings.layers)).toBe(false);
    expect(filterEvents(data)).toBe(data.events);
  });

  it('ORs the entries of a section', () => {
    expect(ids(filterEvents(sample({ directionIds: ['dT', 'dF'] })))).toEqual(['e1', 'e2', 'e5']);
    expect(ids(filterEvents(sample({ groupIds: ['gB'] })))).toEqual(['e2', 'e3']);
    expect(ids(filterEvents(sample({ cities: ['Минск', 'Москва'] })))).toEqual(['e1', 'e2', 'e3']);
  });

  it('ANDs the sections', () => {
    const data = sample({ directionIds: ['dT', 'dF'], groupIds: ['gB'], cities: ['МИНСК'] });
    expect(ids(filterEvents(data))).toEqual(['e2']);
  });

  it('matches «Без направления» to exhibitions without a direction', () => {
    expect(ids(filterEvents(sample({ directionIds: [null] })))).toEqual(['e3', 'e4']);
    expect(ids(filterEvents(sample({ directionIds: [null, 'dF'] })))).toEqual(['e2', 'e3', 'e4']);
  });

  it('never matches an empty city to a city filter', () => {
    const layers: Layers = { directionIds: [], groupIds: [], cities: ['Минск'] };
    expect(eventMatchesLayers(event('e', 'x4', '  '), undefined, layers)).toBe(false);
    expect(eventMatchesLayers(event('e', 'x4', ''), undefined, { ...layers, cities: [] })).toBe(
      true,
    );
  });

  it('ignores stale entries instead of hiding everything', () => {
    expect(filterEvents(sample({ directionIds: ['gone'] }))).toHaveLength(5);
    expect(ids(filterEvents(sample({ groupIds: ['gone', 'gA'] })))).toEqual(['e1', 'e2', 'e5']);
  });
});

describe('pruneLayers', () => {
  it('returns the same object when nothing is stale', () => {
    const data = sample({ directionIds: ['dT', null], groupIds: ['gA'], cities: ['Баку'] });
    expect(pruneLayers(data)).toBe(data.settings.layers);
  });

  it('drops deleted directions and groups and unused cities, in panel order', () => {
    const data = sample({
      directionIds: [null, 'gone', 'dF', 'dT'],
      groupIds: ['gB', 'gone', 'gA'],
      cities: ['Нигде', 'МИНСК', 'Баку'],
    });
    expect(pruneLayers(data)).toEqual({
      directionIds: ['dT', 'dF', null],
      groupIds: ['gA', 'gB'],
      cities: ['Баку', 'минск'],
    });
  });
});

describe('subtitle text (SPEC 3.2)', () => {
  it('is empty without a filter', () => {
    expect(layerSummaryText(layerParts(sample()))).toBe('');
  });

  it('uses singular labels for one value', () => {
    const data = sample({ directionIds: ['dT'], cities: ['Минск'] });
    expect(layerSummaryText(layerParts(data))).toBe('Направление: Транспорт · Город: минск');
  });

  it('uses plural labels and panel order for several values', () => {
    const data = sample({
      directionIds: [null, 'dF', 'dT'],
      groupIds: ['gB', 'gA'],
      cities: ['Москва', 'Баку'],
    });
    expect(layerSummaryText(layerParts(data))).toBe(
      'Направления: Транспорт, Еда, Без направления · Группы: А-группа, Б-группа · ' +
        'Города: Баку, Москва',
    );
  });

  it('shows «Без направления» as a value of its section', () => {
    expect(layerSummaryText(layerParts(sample({ directionIds: [null] })))).toBe(
      'Направление: Без направления',
    );
  });
});
