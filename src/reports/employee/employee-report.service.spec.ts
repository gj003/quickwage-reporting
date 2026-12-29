import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { ReportProviderRegistry } from '../platform/report-provider.registry';
import {
  EMPLOYEE_REPORT_SPECS,
  EmployeeReportService,
  REPORT_MODULE_EMPLOYEES,
  toQuery,
} from './employee-report.service.js';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const HR_USER = {
  company_id: 'company-1',
  userRoles: [{ role: { role_code: 'HR_MANAGER', permissions: { CORE_HR: { EXPORT: true } } } }],
};
const PLAIN_USER = {
  company_id: 'company-1',
  userRoles: [{ role: { role_code: 'EMPLOYEE', permissions: { CORE_HR: { VIEW: true } } } }],
};
const requester = (user: object) => ({
  company_id: 'company-1',
  user_id: 'user-1',
  user: user as never,
});

/** A data source whose plain queries return `rows` (headcount loads its rows with `query`). */
const service = (rows: Record<string, unknown>[] = []) =>
  new EmployeeReportService({ query: vi.fn().mockResolvedValue(rows) } as unknown as DataSource);

const collect = async (rows: AsyncIterable<Record<string, unknown>>) => {
  const all: Record<string, unknown>[] = [];
  for await (const row of rows) all.push(row);
  return all;
};

describe('EmployeeReportService', () => {
  it('registers itself as the EMPLOYEES module', () => {
    const registry = new ReportProviderRegistry();
    const provider = new EmployeeReportService({} as DataSource, registry);
    provider.onModuleInit();
    expect(registry.get(REPORT_MODULE_EMPLOYEES)).toBe(provider);
    expect(provider.basePath).toBe('reports/employees');
  });

  it('lists every report as schedulable in xlsx and pdf, with unique types', () => {
    const reports = service().reports();
    expect(reports).toHaveLength(EMPLOYEE_REPORT_SPECS.length);
    expect(new Set(reports.map((r) => r.type)).size).toBe(reports.length);
    expect(reports.map((r) => r.type)).toEqual(
      expect.arrayContaining(['master', 'managers', 'all-employees', 'headcount-by-business-unit']),
    );
    for (const report of reports) {
      expect(report.schedulable).toBe(true);
      expect(report.formats).toEqual(['xlsx', 'pdf']);
    }
  });

  it('gives column keys derived from the labels', () => {
    const columns = service().columns('managers');
    expect(columns[0]).toEqual({ key: 'employee_id', label: 'Employee ID', kind: 'text' });
    expect(columns.map((c) => c.key)).toContain('l2_manager_email');
  });

  it('404s an unknown report type', () => {
    expect(() => service().columns('payroll')).toThrow(NotFoundException);
  });

  describe('validateSelection', () => {
    it('stores filters as the report query and keeps chosen columns in order', async () => {
      const selection = await service().validateSelection(
        'all-employees',
        { status: ['ACTIVE', 'PROBATION'], department_id: '2,unassigned' },
        ['work_email', 'employee_name'],
      );
      expect(selection).toEqual({
        filters: { status: 'ACTIVE,PROBATION', department_id: '2,unassigned' },
        columns: ['work_email', 'employee_name'],
      });
    });

    it('rejects unknown filters, bad ids, bad statuses and unknown columns', async () => {
      const s = service();
      await expect(s.validateSelection('master', { group_by: 'x' })).rejects.toThrow(
        BadRequestException,
      );
      await expect(s.validateSelection('master', { department_id: 'abc' })).rejects.toThrow(
        BadRequestException,
      );
      await expect(s.validateSelection('master', { status: 'GONE' })).rejects.toThrow(
        BadRequestException,
      );
      await expect(s.validateSelection('master', {}, ['salary'])).rejects.toThrow(
        BadRequestException,
      );
    });

    it('checks report-specific params such as document_type_id', async () => {
      await expect(
        service().validateSelection('documents', { document_type_id: 'x' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('exportRequest', () => {
    it('refuses users whose roles give no employee scope', async () => {
      await expect(
        service().exportRequest('master', requester(PLAIN_USER), 'xlsx', {}),
      ).rejects.toThrow(ForbiddenException);
    });

    it('refuses csv', async () => {
      await expect(
        service().exportRequest('master', requester(HR_USER), 'csv' as never, {}),
      ).rejects.toThrow(BadRequestException);
    });

    it('builds a headcount file with only the chosen columns, in their order', async () => {
      const request = await service([
        {
          grp: 'Engineering',
          total: '3',
          active: '2',
          probation: '1',
          male: '1',
          female: '2',
          other: '0',
          unspecified: '0',
        },
      ]).exportRequest('headcount-by-department', requester(HR_USER), 'pdf', { status: 'ALL' }, [
        'headcount',
        'department',
      ]);
      expect(request).toMatchObject({
        module: REPORT_MODULE_EMPLOYEES,
        report_type: 'headcount-by-department',
        report_title: 'Headcount by Department',
        filename_base: 'headcount-department',
        format: 'pdf',
        filters: { status: 'ALL' },
        columns: ['headcount', 'department'],
      });
      expect(await collect(await request.rows())).toEqual([
        { Headcount: 3, Department: 'Engineering' },
        { Headcount: 3, Department: 'Total' },
      ]);
    });
  });
});

describe('toQuery', () => {
  it('joins lists, stringifies numbers and drops empty values', () => {
    expect(toQuery({ location_id: [1, 'unassigned'], document_type_id: 4, status: '' })).toEqual({
      location_id: '1,unassigned',
      document_type_id: '4',
    });
  });

  it('rejects objects as values', () => {
    expect(() => toQuery({ status: { a: 1 } })).toThrow(BadRequestException);
  });
});
