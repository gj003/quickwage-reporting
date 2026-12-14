import { describe, expect, it } from 'vitest';
import {
  REPORTING_MANAGER_COLUMNS,
  buildReportingManagersQuery,
  toManagerRow,
} from './employee-managers.query.js';

const SCOPE = {
  companyWide: true,
  reportingTree: false,
  headedDepartments: false,
  headedBusinessUnits: false,
};

const build = (scope = SCOPE, filters = {}, limit?: number) =>
  buildReportingManagersQuery({
    companyId: 'company-1',
    viewerUserId: 'viewer-1',
    scope,
    filters,
    limit,
  });

describe('buildReportingManagersQuery', () => {
  it('binds every value and uses each placeholder', () => {
    const { sql, params } = build(
      SCOPE,
      { statuses: ['ACTIVE'], businessUnits: { ids: [3], unassigned: false } },
      500,
    );
    expect(params).toEqual(['company-1', ['ACTIVE'], [3], 500]);
    expect(new Set(sql.match(/\$\d+/g)).size).toBe(params.length);
    expect(sql).toMatch(/LIMIT \$4$/);
  });

  it('joins the reporting manager and, through them, the L2 manager', () => {
    const { sql } = build();
    expect(sql).toContain('m.user_id = j.reporting_manager_user_id');
    expect(sql).toContain('m2.user_id = mj.reporting_manager_user_id');
  });

  it('has no limit unless asked (file downloads stream every row)', () => {
    expect(build().sql).not.toContain('LIMIT');
  });

  it('returns nothing when the viewer has no scope', () => {
    expect(build({ ...SCOPE, companyWide: false }).sql).toContain('FALSE');
  });
});

describe('toManagerRow', () => {
  it('labels every column in order and blanks missing values', () => {
    const row = toManagerRow({ c0: 'E1', c8: 'M1', c11: null });
    expect(Object.keys(row)).toEqual(REPORTING_MANAGER_COLUMNS.map((c) => c.label));
    expect(row).toMatchObject({
      'Employee ID': 'E1',
      'Reporting Manager ID': 'M1',
      'L2 Manager ID': '',
    });
  });
});
