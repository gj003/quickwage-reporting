import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  EMPLOYEE_INFO_REPORTS,
  buildEmployeeInfoQuery,
  parseInfoReport,
  toInfoRow,
  type EmployeeInfoReportKey,
} from './employee-info.reports.js';

const SCOPE = {
  companyWide: true,
  reportingTree: false,
  headedDepartments: false,
  headedBusinessUnits: false,
};

const build = (
  report: EmployeeInfoReportKey,
  query: Record<string, string | undefined> = {},
  extra: { scope?: typeof SCOPE; limit?: number } = {},
) =>
  buildEmployeeInfoQuery({
    companyId: 'company-1',
    viewerUserId: 'viewer-1',
    scope: extra.scope ?? SCOPE,
    filters: { statuses: ['ACTIVE'] },
    report,
    query,
    limit: extra.limit,
  });

const KEYS = Object.keys(EMPLOYEE_INFO_REPORTS) as EmployeeInfoReportKey[];

describe('parseInfoReport', () => {
  it('accepts every defined report', () => {
    for (const key of KEYS) expect(parseInfoReport(key)).toBe(key);
  });

  it('rejects an unknown report', () => {
    expect(() => parseInfoReport('salaries')).toThrow(BadRequestException);
  });
});

describe('buildEmployeeInfoQuery', () => {
  it.each(KEYS)('%s: selects every column and binds every value', (key) => {
    const { sql, params } = build(key, {}, { limit: 500 });
    const columns = EMPLOYEE_INFO_REPORTS[key].columns;
    expect(sql).toContain(`AS c${columns.length - 1}`);
    expect(sql).not.toContain(`AS c${columns.length}`);
    expect(params).toEqual(['company-1', ['ACTIVE'], 500]);
    expect(new Set(sql.match(/\$\d+/g)).size).toBe(params.length);
  });

  it.each(KEYS)('%s: returns nothing when the viewer has no scope', (key) => {
    expect(build(key, {}, { scope: { ...SCOPE, companyWide: false } }).sql).toContain('FALSE');
  });

  it('only lists employees without a reporting manager for that report', () => {
    expect(build('without-reporting-manager').sql).toContain('j.reporting_manager_user_id IS NULL');
    expect(build('all-employees').sql).not.toContain('reporting_manager_user_id IS NULL');
  });

  it('binds the document type filter, and validates it', () => {
    const { sql, params } = build('documents', { document_type_id: '7' });
    expect(params).toEqual(['company-1', ['ACTIVE'], 7]);
    expect(sql).toContain('ed.document_type_id = $3');
    expect(() => build('documents', { document_type_id: 'x' })).toThrow(BadRequestException);
  });

  it('scopes documents and referral candidates to the employee company', () => {
    expect(build('documents').sql).toContain('ed.company_id = u.company_id');
    expect(build('referred').sql).toContain('c.company_id = u.company_id');
  });
});

describe('toInfoRow', () => {
  it('labels columns in order and blanks missing values', () => {
    const row = toInfoRow('roles')({ c0: 'E1', c4: 'HR Manager' });
    expect(row).toEqual({
      'Employee ID': 'E1',
      'Employee Name': '',
      Designation: '',
      Department: '',
      Roles: 'HR Manager',
    });
  });
});
