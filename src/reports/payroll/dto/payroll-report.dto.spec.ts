import { describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DECORATORS } from '@nestjs/swagger';
import { PAYROLL_REPORT_DEFINITIONS, staticColumns } from '../payroll-report.definitions';
import {
  BonusStatusRowDTO,
  CurrentCtcRowDTO,
  CurrentRegularSalaryRowDTO,
  CurrentSalaryStructureRowDTO,
  CurrentSalaryWithBonusRowDTO,
  EmployeeBankDetailsRowDTO,
  EmployeeCtcRowDTO,
  FinancialInformationRowDTO,
  PaygroupConfiguredCtcRowDTO,
  PayrollReportRequestDTO,
  PayrollReportType,
  PerksInformationRowDTO,
  SalaryRevisionRowDTO,
} from './payroll-report.dto';

vi.mock('../../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const ROW_DTOS: Partial<Record<PayrollReportType, new () => object>> = {
  [PayrollReportType.BONUS_STATUS_REPORT]: BonusStatusRowDTO,
  [PayrollReportType.CURRENT_CTC]: CurrentCtcRowDTO,
  [PayrollReportType.CURRENT_REGULAR_SALARY]: CurrentRegularSalaryRowDTO,
  [PayrollReportType.CURRENT_SALARY_STRUCTURE]: CurrentSalaryStructureRowDTO,
  [PayrollReportType.CURRENT_SALARY_STRUCTURE_WITH_BONUS]: CurrentSalaryWithBonusRowDTO,
  [PayrollReportType.EMPLOYEE_CTC_REPORT]: EmployeeCtcRowDTO,
  [PayrollReportType.FINANCIAL_INFORMATION]: FinancialInformationRowDTO,
  [PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC]: PaygroupConfiguredCtcRowDTO,
  [PayrollReportType.PERKS_INFORMATION]: PerksInformationRowDTO,
  [PayrollReportType.SALARY_REVISION_REPORT]: SalaryRevisionRowDTO,
  [PayrollReportType.EMPLOYEE_BANK_DETAILS_REPORT]: EmployeeBankDetailsRowDTO,
};

const swaggerKeys = (dto: new () => object): string[] =>
  (
    (Reflect.getMetadata(DECORATORS.API_MODEL_PROPERTIES_ARRAY, dto.prototype) as string[]) ?? []
  ).map((key) => key.replace(/^:/, ''));

/** Example company columns (comp_*, bonus_*) are documented but are not definition keys. */
const isCompanyColumn = (key: string) => key.startsWith('comp_') || key.startsWith('bonus_');

async function errorsFor<T extends object>(cls: new () => T, plain: Record<string, unknown>) {
  const errors = await validate(plainToInstance(cls, plain) as object, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((error) => error.property).sort();
}

describe('payroll report response contracts', () => {
  it('every runnable report has a row DTO', () => {
    expect(Object.keys(ROW_DTOS).sort()).toEqual([...PAYROLL_REPORT_DEFINITIONS.keys()].sort());
  });

  it.each([...PAYROLL_REPORT_DEFINITIONS.keys()])('%s rows match the documented DTO', (type) => {
    const definition = PAYROLL_REPORT_DEFINITIONS.get(type)!;
    const keys = staticColumns(definition).map((column) => column.key);
    const documented = [...new Set(swaggerKeys(ROW_DTOS[type]!))]
      .filter((key) => keys.includes(key) || !isCompanyColumn(key))
      .sort();
    expect([...keys].sort()).toEqual(documented);
  });
});

describe('PayrollReportRequestDTO validation', () => {
  it('accepts a full valid filter set with pagination', async () => {
    expect(
      await errorsFor(PayrollReportRequestDTO, {
        page: '2',
        limit: '25',
        country: 'IN',
        currency: 'INR',
        pay_group_ids: '33333333-3333-4333-8333-333333333333',
        date_preset: 'CUSTOM',
        from_date: '2027-07-01',
        to_date: '2027-07-31',
        financial_year: '2027-2028',
        remuneration_type: 'ANNUAL,PIECE_UNITS',
        frequency: 'MONTHLY',
        employment_status: 'WORKING,RELIEVED',
        job_title_ids: '3',
        cost_center_ids: '1,4',
        business_unit_ids: '1',
        department_ids: '5',
        location_ids: '12',
        search: 'Kishore',
        column_filters: '{"department":"HR"}',
        columns: 'employee_number,comp_basic',
      }),
    ).toEqual([]);
  });

  it('rejects invalid values and unknown properties', async () => {
    expect(
      await errorsFor(PayrollReportRequestDTO, {
        country: 'India',
        currency: 'RUPEE',
        pay_group_ids: 'not-a-uuid',
        date_preset: 'YESTERDAY',
        from_date: '2027-07-31',
        to_date: '2027-07-01',
        financial_year: '2027-2029',
        remuneration_type: 'YEARLY',
        frequency: 'WEEKLY',
        employment_status: 'ACTIVE',
        column_filters: 'nope',
        columns: 'Employee Number',
        extra: 1,
      }),
    ).toEqual([
      'column_filters',
      'columns',
      'country',
      'currency',
      'date_preset',
      'employment_status',
      'extra',
      'financial_year',
      'frequency',
      'pay_group_ids',
      'remuneration_type',
      'to_date',
    ]);
  });
});
