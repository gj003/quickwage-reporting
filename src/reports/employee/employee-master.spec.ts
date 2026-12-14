import { BadRequestException } from '@nestjs/common';
import { buildEmployeeMasterQuery, toLabelledRow } from './employee-master.query.js';
import {
  hasAnyScope,
  resolveEmployeeReportScope,
  type EmployeeReportScope,
} from './employee-report-scope.js';
import { parseFilters } from './employee-reports.controller.js';

const RUN = 'RUN_EMPLOYEE_REPORTS';
const grant = (role_code: string, extra: object = {}) => ({
  role: {
    role_code,
    status: 'active',
    company_id: 'c1',
    permissions: { CORE_HR: { [RUN]: true } },
    ...extra,
  },
});
const scopeOf = (...userRoles: object[]) =>
  resolveEmployeeReportScope({ company_id: 'c1', userRoles } as never, 'CORE_HR', RUN);

const NONE: EmployeeReportScope = {
  companyWide: false,
  reportingTree: false,
  headedDepartments: false,
  headedBusinessUnits: false,
};

describe('resolveEmployeeReportScope', () => {
  it('gives HR and admin roles the whole company', () => {
    expect(scopeOf(grant('HR_MANAGER')).companyWide).toBe(true);
    expect(scopeOf(grant('ADMIN')).companyWide).toBe(true);
  });

  it('limits managers and heads to what they own', () => {
    expect(scopeOf(grant('REPORTING_MANAGER'))).toEqual({ ...NONE, reportingTree: true });
    expect(scopeOf(grant('L2_MANAGER'))).toEqual({ ...NONE, reportingTree: true });
    expect(scopeOf(grant('DEPARTMENT_HEAD'))).toEqual({ ...NONE, headedDepartments: true });
    expect(scopeOf(grant('BUSINESS_UNIT_HEAD'))).toEqual({ ...NONE, headedBusinessUnits: true });
  });

  it('derives the code from the role name when role_code is empty', () => {
    expect(scopeOf(grant('', { name: 'Reporting manager' })).reportingTree).toBe(true);
  });

  it('ignores roles that do not grant run, are inactive, or belong to another company', () => {
    const noRun = {
      role: { role_code: 'HR_MANAGER', status: 'active', company_id: 'c1', permissions: {} },
    };
    const scope = scopeOf(
      noRun,
      grant('ADMIN', { status: 'inactive' }),
      grant('ADMIN', { company_id: 'c2' }),
    );
    expect(hasAnyScope(scope)).toBe(false);
  });
});

describe('buildEmployeeMasterQuery', () => {
  const base = {
    companyId: 'c1',
    viewerUserId: 'u1',
    filters: {},
    includeSensitive: false,
  };

  it('always filters by the viewer company with bound parameters', () => {
    const { sql, params } = buildEmployeeMasterQuery({
      ...base,
      scope: { ...NONE, companyWide: true },
    });
    expect(sql).toContain('u.company_id = $1');
    expect(params).toEqual(['c1']);
    expect(sql).not.toContain('reporting_tree');
  });

  it('leaves out sensitive columns unless allowed', () => {
    const scope = { ...NONE, companyWide: true };
    expect(buildEmployeeMasterQuery({ ...base, scope }).sql).not.toContain('ui.personal_email');
    expect(buildEmployeeMasterQuery({ ...base, scope, includeSensitive: true }).sql).toContain(
      'ui.personal_email',
    );
  });

  it('combines manager and head scopes with OR', () => {
    const { sql } = buildEmployeeMasterQuery({
      ...base,
      scope: { ...NONE, reportingTree: true, headedDepartments: true },
    });
    expect(sql).toMatch(/^WITH RECURSIVE reporting_tree/);
    expect(sql).toContain(
      '(u.user_id IN (SELECT user_id FROM reporting_tree) OR j.department_id IN',
    );
  });

  it('returns no rows when there is no scope', () => {
    expect(buildEmployeeMasterQuery({ ...base, scope: NONE }).sql).toContain('AND FALSE');
  });

  it('binds filters and the preview limit', () => {
    const { sql, params } = buildEmployeeMasterQuery({
      ...base,
      scope: { ...NONE, companyWide: true },
      filters: { statuses: ['ACTIVE'], departmentId: 7 },
      limit: 500,
    });
    expect(sql).toContain('u.active_status = ANY($2)');
    expect(sql).toContain('j.department_id = $3');
    expect(sql).toContain('LIMIT $4');
    expect(params).toEqual(['c1', ['ACTIVE'], 7, 500]);
  });
});

describe('toLabelledRow', () => {
  it('maps positional columns to labels and blanks nulls', () => {
    const row = toLabelledRow(false)({ c0: 'E001', c1: 'Asha Rao', c2: null });
    expect(row['Employee ID']).toBe('E001');
    expect(row['Employee Name']).toBe('Asha Rao');
    expect(row['Display Name']).toBe('');
    expect(row).not.toHaveProperty('Mobile');
  });
});

describe('parseFilters', () => {
  it('defaults to active and probation employees', () => {
    expect(parseFilters({}).statuses).toEqual(['ACTIVE', 'PROBATION']);
  });

  it('treats ALL as no status filter', () => {
    expect(parseFilters({ status: 'all' }).statuses).toBeUndefined();
  });

  it.each([
    [{ status: 'FIRED' }],
    [{ department_id: 'abc' }],
    [{ location_id: '-1' }],
    [{ legal_entity_id: 'not-a-uuid' }],
  ])('rejects invalid input %o', (query) => {
    expect(() => parseFilters(query)).toThrow(BadRequestException);
  });
});

describe('buildEmployeeMasterQuery parameters', () => {
  // Postgres rejects a bound parameter the SQL never uses ("could not
  // determine data type of parameter"), so every $n must appear.
  it.each<[string, Partial<EmployeeReportScope>]>([
    ['reporting tree', { reportingTree: true }],
    ['department head', { headedDepartments: true }],
    ['business unit head', { headedBusinessUnits: true }],
    ['company', { companyWide: true }],
  ])('uses every bound parameter for %s scope', (_label, scope) => {
    const { sql, params } = buildEmployeeMasterQuery({
      companyId: 'c1',
      viewerUserId: 'u1',
      scope: { ...NONE, ...scope },
      filters: { statuses: ['ACTIVE'] },
      includeSensitive: false,
    });
    params.forEach((_, i) => expect(sql).toMatch(new RegExp(`\\$${i + 1}(?!\\d)`)));
  });
});
