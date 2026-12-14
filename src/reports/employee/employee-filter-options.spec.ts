import { describe, expect, it } from 'vitest';
import { FILTER_OPTIONS_SQL, toFilterOptions } from './employee-filter-options.query.js';

describe('filter options', () => {
  it('scopes every list to the company with one bound value', () => {
    expect(FILTER_OPTIONS_SQL.match(/\$\d+/g)).toEqual(['$1', '$1', '$1', '$1']);
    expect(FILTER_OPTIONS_SQL).toContain('organization_id::text = $1');
  });

  it('groups rows by kind, names unnamed options, and ignores unknown kinds', () => {
    const options = toFilterOptions([
      { kind: 'departments', id: '2', label: 'HR' },
      { kind: 'locations', id: '9', label: null },
      { kind: 'other', id: '1', label: 'x' },
    ]);
    expect(options).toEqual({
      businessUnits: [],
      departments: [{ id: '2', label: 'HR' }],
      locations: [{ id: '9', label: '#9' }],
      legalEntities: [],
    });
  });
});
