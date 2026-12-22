import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  PAYROLL_RUN_ROW_KEYS,
  PayrollRunReportRequestDTO,
  PayrollRunReportType,
} from './payroll-run-report.dto';
import {
  PAYROLL_RUN_REPORT_DEFINITIONS,
  UNAVAILABLE_PAYROLL_RUN_REPORTS,
  runStaticColumns,
} from '../payroll-run-report.definitions';

describe('payroll run report DTOs', () => {
  it('every report type is runnable or listed as unavailable', () => {
    for (const type of Object.values(PayrollRunReportType))
      expect(
        PAYROLL_RUN_REPORT_DEFINITIONS.has(type) || UNAVAILABLE_PAYROLL_RUN_REPORTS.has(type),
      ).toBe(true);
  });

  it.each([...PAYROLL_RUN_REPORT_DEFINITIONS.keys()])(
    'Swagger row keys of %s match the report columns',
    (type) => {
      const definition = PAYROLL_RUN_REPORT_DEFINITIONS.get(type)!;
      expect([...PAYROLL_RUN_ROW_KEYS[type]].sort()).toEqual(
        runStaticColumns(definition)
          .map((column) => column.key)
          .sort(),
      );
    },
  );

  it('validates months, years, bonus cycle and columns', async () => {
    const errors = async (query: Record<string, unknown>) =>
      (await validate(plainToInstance(PayrollRunReportRequestDTO, query)))
        .map((e) => e.property)
        .sort();
    expect(
      await errors({
        page: '2',
        limit: '50',
        year: '2026',
        month: 'APR',
        bonus_cycle: '2025-2026',
        columns: 'employee_number,comp_basic',
      }),
    ).toEqual([]);
    expect(
      await errors({ year: '26', month: 'April', bonus_cycle: '2025-2027', columns: 'Bad Key' }),
    ).toEqual(['bonus_cycle', 'columns', 'month', 'year']);
  });
});
