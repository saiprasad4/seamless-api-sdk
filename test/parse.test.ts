import { describe, expect, it } from 'vitest';
import {
  asRecordArray,
  mapCompany,
  mapContact,
  mapResearch,
  pickNumber,
  pickString,
  pickStringArray,
} from '../src/internal/parse';

describe('defensive readers', () => {
  it('pickString returns first present non-empty candidate, trims, stringifies numbers', () => {
    expect(pickString({ a: '  hi ' }, ['a'])).toBe('hi');
    expect(pickString({ b: 42 }, ['a', 'b'])).toBe('42');
    expect(pickString({ a: '' }, ['a'])).toBeNull();
    expect(pickString({}, ['a'])).toBeNull();
  });

  it('pickNumber coerces numeric strings, rejects junk', () => {
    expect(pickNumber({ a: '5' }, ['a'])).toBe(5);
    expect(pickNumber({ a: 'x' }, ['a'])).toBeNull();
  });

  it('pickStringArray normalizes a scalar string to a one-item array', () => {
    expect(pickStringArray({ industry: 'Tech' }, ['industries', 'industry'])).toEqual(['Tech']);
    expect(pickStringArray({ industries: ['A', 1, 'B'] }, ['industries'])).toEqual(['A', 'B']);
  });

  it('asRecordArray drops non-objects', () => {
    expect(asRecordArray([{ x: 1 }, null, 3])).toEqual([{ x: 1 }]);
    expect(asRecordArray('nope')).toEqual([]);
  });
});

describe('mappers tolerate camelCase and snake_case', () => {
  it('mapContact reads either casing and preserves raw', () => {
    const c = mapContact({ search_result_id: 'sr1', first_name: 'Asha', job_title: 'CMO', liUrl: 'x' });
    expect(c.searchResultId).toBe('sr1');
    expect(c.firstName).toBe('Asha');
    expect(c.title).toBe('CMO');
    expect(c.linkedinUrl).toBe('x');
    expect(c.raw).toHaveProperty('job_title', 'CMO');
  });

  it('mapCompany reads numContacts as a number', () => {
    expect(mapCompany({ company_id: 'c1', num_contacts: '12' }).numContacts).toBe(12);
  });

  it('mapResearch infers completed when an email is present but status is absent', () => {
    expect(mapResearch({ id: 's1', email: 'a@b.com' }).status).toBe('completed');
  });

  it('mapResearch normalizes vendor status strings', () => {
    expect(mapResearch({ id: 's1', status: 'FINISHED' }).status).toBe('completed');
    expect(mapResearch({ id: 's1', status: 'not_found' }).status).toBe('failed');
    expect(mapResearch({ id: 's1', status: 'queued' }).status).toBe('pending');
  });
});
