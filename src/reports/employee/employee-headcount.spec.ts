import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  HEADCOUNT_GROUPS,
  buildHeadcountQuery,
  parseGroupBy,
  toHeadcountRows,
} from './employee-headcount.query.js';

const COMPANY_WIDE = {
  companyWide: true,
  reportingTree: false,
  headedDepartments: false,
  headedBusinessUnits: false,
};

const build = (groupBy: keyof typeof HEADCOUNT_GROUPS = 'department', filters = {}) =>
  buildHeadcountQuery({
    companyId: 'company-1',
    viewerUserId: 'viewer-1',
    scope: COMPANY_WIDE,
    filters,
    groupBy,
  });

describe('parseGroupBy', () => {
  it('defaults to department', () => {
    expect(parseGroupBy(undefined)).toBe('department');
  });

  it('accepts every supported dimension, case-insensitively', () => {
    for (const key of Object.keys(HEADCOUNT_GROUPS)) {
      expect(parseGroupBy(key.toUpperCase())).toBe(key);
    }
  });

  it('rejects an unknown dimension', () => {
    expect(() => parseGroupBy('salary')).toThrow(BadRequestException);
  });
});

describe('buildHeadcountQuery', () => {
  it('groups by the chosen dimension and binds every value', () => {
    const { sql, params } = build('business_unit', {
      statuses: ['ACTIVE'],
      departments: { ids: [4], unassigned: false },
    });
    expect(sql).toContain('bu.name');
    expect(sql).toContain('GROUP BY');
    expect(params).toEqual(['company-1', ['ACTIVE'], [4]]);
    const placeholders = new Set(sql.match(/\$\d+/g));
    expect(placeholders.size).toBe(params.length);
  });

  it('counts by status and gender', () => {
    const { sql } = build();
    expect(sql).toContain(`u.active_status = 'ACTIVE'`);
    expect(sql).toContain(`u.active_status = 'PROBATION'`);
    expect(sql).toContain(`ui.gender = 'M'`);
    expect(sql).toContain(`ui.gender = 'F'`);
  });

  it('returns nothing when the viewer has no scope', () => {
    const { sql } = buildHeadcountQuery({
      companyId: 'company-1',
      viewerUserId: 'viewer-1',
      scope: { ...COMPANY_WIDE, companyWide: false },
      filters: {},
      groupBy: 'department',
    });
    expect(sql).toContain('FALSE');
  });
});

describe('toHeadcountRows', () => {
  const raw = [
    {
      grp: 'Engineering',
      total: '5',
      active: '4',
      probation: '1',
      male: '3',
      female: '2',
      other: '0',
      unspecified: '0',
    },
    {
      grp: null,
      total: '2',
      active: '2',
      probation: '0',
      male: '0',
      female: '0',
      other: '0',
      unspecified: '2',
    },
  ];

  it('labels columns, names the empty group and appends a total row', () => {
    const rows = toHeadcountRows('department', raw);
    expect(rows).toEqual([
      {
        Department: 'Engineering',
        Headcount: 5,
        Active: 4,
        Probation: 1,
        Male: 3,
        Female: 2,
        Other: 0,
        'Gender Not Set': 0,
      },
      {
        Department: 'Not Assigned',
        Headcount: 2,
        Active: 2,
        Probation: 0,
        Male: 0,
        Female: 0,
        Other: 0,
        'Gender Not Set': 2,
      },
      {
        Department: 'Total',
        Headcount: 7,
        Active: 6,
        Probation: 1,
        Male: 3,
        Female: 2,
        Other: 0,
        'Gender Not Set': 2,
      },
    ]);
  });

  it('returns no rows (and no total) when there is no data', () => {
    expect(toHeadcountRows('department', [])).toEqual([]);
  });
});
