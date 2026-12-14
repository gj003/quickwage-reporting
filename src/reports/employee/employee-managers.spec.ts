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

const build = (scope = SCOPE, filters = {}) =>
  buildReportingManagersQuery({
    companyId: 'company-1',
    viewerUserId: 'viewer-1',
    scope,
    filters,
  });

describe('buildReportingManagersQuery', () => {
  it('binds every value and uses each placeholder', () => {
    const { sql, params } = build(SCOPE, { statuses: ['ACTIVE'], businessUnitId: 3 });
    expect(params).toEqual(['company-1', ['ACTIVE'], 3]);
    expect(new Set(sql.match(/\$\d+/g)).size).toBe(params.length);
  });

  it('counts direct reports and the whole team through a recursive chain', () => {
    const { sql } = build();
    expect(sql).toContain('in_scope AS');
    expect(sql).toContain('chain AS');
    expect(sql).toContain('JOIN in_scope s ON s.manager_id = c.user_id');
  });

  it('combines the reporting-tree scope CTE with its own in one WITH clause', () => {
    const { sql, params } = build({ ...SCOPE, companyWide: false, reportingTree: true });
    expect(sql.match(/WITH RECURSIVE/g)).toHaveLength(1);
    expect(sql).toContain('reporting_tree AS');
    expect(sql).toContain('in_scope AS');
    expect(params).toEqual(['company-1', 'viewer-1']);
  });

  it('returns nothing when the viewer has no scope', () => {
    expect(build({ ...SCOPE, companyWide: false }).sql).toContain('FALSE');
  });
});

describe('toManagerRow', () => {
  it('labels every column and turns counts into numbers', () => {
    const row = toManagerRow({
      emp_id: 'E1',
      name: 'Asha Rao',
      designation: null,
      department: 'Engineering',
      email: 'asha@example.test',
      status: 'ACTIVE',
      direct_reports: '3',
      total_team: '7',
    });
    expect(Object.keys(row)).toEqual(REPORTING_MANAGER_COLUMNS.map((c) => c.label));
    expect(row).toMatchObject({
      'Manager ID': 'E1',
      Designation: '',
      'Direct Reports': 3,
      'Total Team': 7,
    });
  });
});
