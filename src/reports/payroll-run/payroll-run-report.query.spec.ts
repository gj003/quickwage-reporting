import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { componentColumns } from '../payroll/payroll-report.query';
import {
  PayrollMonth,
  PayrollRunReportType as T,
  type PayrollRunReportFiltersDTO,
} from './dto/payroll-run-report.dto';
import {
  addCalculation,
  contributionsB,
  deductionsC,
  emptyAmounts,
  outsideG,
  totalCost,
} from './payroll-run-report.amounts';
import {
  compareReason,
  getPayrollRunReportDefinition,
  humaniseReason,
  payrollStatusLabel,
} from './payroll-run-report.definitions';
import {
  buildRunQuery,
  outputRunColumns,
  parseRunFilters,
  resolveRunColumnKeys,
  runFiltersForStorage,
} from './payroll-run-report.query';

const COMPANY = '22222222-2222-4222-8222-222222222222';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const april = { pay_group_ids: PAY_GROUP, year: '2026', month: PayrollMonth.APR };
const parse = (type: T, dto: PayrollRunReportFiltersDTO, today = '2026-12-22') =>
  parseRunFilters(getPayrollRunReportDefinition(type), dto, today);

const COMPONENTS = componentColumns([
  {
    component_code: 'BASIC',
    component_name: 'Basic',
    component_category: 'EARNING',
    component_type: 'FIXED',
    outside: false,
  },
  {
    component_code: 'HRA',
    component_name: 'House Rent Allowance',
    component_category: 'EARNING',
    component_type: 'ALLOWANCE',
    outside: false,
  },
]);

const line = (code: string, name: string, amount: number, section = 'EARNINGS') => ({
  component_code: code,
  component_name: name,
  prorated_amount: amount,
  section_name: section,
});

describe('payroll run report filters', () => {
  it('asks for the missing required filters the way Keka does', () => {
    expect(() => parse(T.PAY_REGISTER, {})).toThrow(
      'Please select Pay Group, Year, Month and click run to view the report',
    );
    expect(() => parse(T.PAY_REGISTER, { pay_group_ids: PAY_GROUP, year: '2026' })).toThrow(
      'Please select Month and click run to view the report',
    );
    // File-only reports say "download".
    expect(() => parse(T.GRATUITY, { pay_group_ids: PAY_GROUP })).toThrow(
      'Please select Year, Month and click Run to download the report',
    );
    expect(() => parse(T.LEAVE_ENCASHMENT, { pay_group_ids: PAY_GROUP })).toThrow(
      'Please select Date Range and click Run to download the report',
    );
    expect(() => parse(T.EMPLOYEE_COMPONENT_COMPARE, { pay_group_ids: PAY_GROUP })).toThrow(
      'Please select Year One, Month One, Year Two, Month Two and click run to view the report',
    );
    expect(() => parse(T.EARNED_BONUS, { pay_group_ids: PAY_GROUP })).toThrow(
      'Please select Bonus, Bonus Cycle and click run to view the report',
    );
  });

  it('rejects filters the report does not have, and bad month orders', () => {
    expect(() => parse(T.GROUP_WISE_ACTUALS, { ...april, department_ids: '5' })).toThrow(
      'does not support filter(s): department_ids',
    );
    expect(() => parse(T.PAY_REGISTER, { ...april, financial_year: '2026-2027' })).toThrow(
      BadRequestException,
    );
    const compare = {
      pay_group_ids: PAY_GROUP,
      year_one: '2026',
      month_one: PayrollMonth.APR,
      year_two: '2026',
      month_two: PayrollMonth.MAR,
    };
    expect(() => parse(T.GROSS_COMPONENT_RECONCILIATION, compare)).toThrow(
      'Year Two / Month Two must be after Year One / Month One.',
    );
    const range = (fromYear: string, to: PayrollMonth, toYear = '2026') =>
      parse(T.COST_REPORT, {
        pay_group_ids: PAY_GROUP,
        from_year: fromYear,
        from_month: PayrollMonth.JAN,
        to_year: toYear,
        to_month: to,
      });
    expect(() => range('2026', PayrollMonth.JAN, '2025')).toThrow('must not be before');
    expect(() => range('2023', PayrollMonth.JAN)).toThrow('at most 24 months');
    expect(range('2026', PayrollMonth.APR)).toMatchObject({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 4 },
    });
  });

  it('resolves months, financial years, bonus cycles and date presets', () => {
    expect(parse(T.PAY_REGISTER, april).period).toEqual({ year: 2026, month: 4 });
    expect(
      parse(T.ANNUAL_COST, { pay_group_ids: PAY_GROUP, financial_year: '2026-2027' })
        .financial_year,
    ).toEqual({ from: { year: 2026, month: 4 }, to: { year: 2027, month: 3 } });
    expect(
      parse(T.EARNED_BONUS, {
        pay_group_ids: PAY_GROUP,
        bonus_type: ' Diwali Bonus ',
        bonus_cycle: '2025-2026',
      }),
    ).toMatchObject({
      bonus_type: 'Diwali Bonus',
      bonus_cycle: { from: '2025-04-01', to: '2026-03-31' },
    });
    // Last 30 days ends yesterday (Keka: 21 Nov - 21 Dec on 22 Dec).
    expect(
      parse(T.LEAVE_ENCASHMENT, { pay_group_ids: PAY_GROUP, date_preset: 'LAST_30_DAYS' as never }),
    ).toMatchObject({ date_from: '2026-11-22', date_to: '2026-12-21' });
    expect(runFiltersForStorage({ ...april, search: '' })).toEqual(april);
  });

  it('column filters: text and date columns only', () => {
    expect(
      parse(T.PAY_REGISTER, { ...april, column_filters: { department: 'QE' } }).column_filters,
    ).toEqual([{ key: 'department', text: 'QE' }]);
    expect(() => parse(T.PAY_REGISTER, { ...april, column_filters: { gross_a: '1' } })).toThrow(
      'Column filters are not available',
    );
  });
});

describe('payroll run report columns and SQL', () => {
  it('validates chosen columns; component keys only where the report has them', () => {
    const register = getPayrollRunReportDefinition(T.PAY_REGISTER);
    expect(resolveRunColumnKeys(register, ['employee_number', 'comp_basic'])).toEqual([
      'employee_number',
      'comp_basic',
    ]);
    expect(resolveRunColumnKeys(register, undefined)).toEqual([]);
    expect(() =>
      resolveRunColumnKeys(getPayrollRunReportDefinition(T.ARREAR), ['comp_basic']),
    ).toThrow('Unknown column(s) for Monthly Arrear Report: comp_basic');
  });

  it('default columns: visible ones with the company components in their slot; month headings', () => {
    const register = getPayrollRunReportDefinition(T.PAY_REGISTER);
    const keys = outputRunColumns(register, undefined, COMPONENTS).map((c) => c.key);
    expect(keys.slice(keys.indexOf('remuneration_amount'), keys.indexOf('gross_a') + 1)).toEqual([
      'remuneration_amount',
      'comp_basic',
      'comp_hra',
      'one_time_payments',
      'arrears',
      'gross_a',
    ]);
    expect(keys).not.toContain('other_earnings');
    const compare = getPayrollRunReportDefinition(T.EMPLOYEE_COMPONENT_COMPARE);
    const filters = parse(T.EMPLOYEE_COMPONENT_COMPARE, {
      pay_group_ids: PAY_GROUP,
      year_one: '2026',
      month_one: PayrollMonth.MAR,
      year_two: '2026',
      month_two: PayrollMonth.APR,
    });
    expect(
      outputRunColumns(compare, ['gross_pay_one', 'lop_days_two', 'change'], [], filters).map(
        (c) => c.label,
      ),
    ).toEqual(['Gross Pay-Mar 2026', 'LOP Days-Apr 2026', '% Change']);
  });

  it('binds the company, pay groups and months; finalized calculations only', () => {
    const definition = getPayrollRunReportDefinition(T.PAY_REGISTER);
    const query = buildRunQuery(
      definition,
      COMPANY,
      parse(T.PAY_REGISTER, { ...april, search: "o'k" }),
      {
        limit: 25,
        offset: 50,
      },
    );
    expect(query.rows.params[0]).toBe(COMPANY);
    expect(query.rows.params).toContainEqual([PAY_GROUP]);
    expect(query.rows.params).toContainEqual([2026 * 12 + 3]);
    expect(query.rows.params).toContain("%o'k%");
    expect(query.rows.sql).toContain("c.status = 'FINALIZED'");
    expect(query.rows.sql).not.toContain("o'k");
    expect(query.rows.sql).toMatch(/LIMIT \$\d+ OFFSET \$\d+$/);
    expect(query.count.params).toHaveLength(query.rows.params.length - 2);
    // Financial columns join the bank and statutory details only when needed.
    expect(query.rows.sql).not.toContain('fin AS (');
    const financial = buildRunQuery(
      getPayrollRunReportDefinition(T.PAY_REGISTER_FINANCIAL),
      COMPANY,
      parse(T.PAY_REGISTER_FINANCIAL, april),
    );
    expect(financial.rows.sql).toContain('fin AS (');
  });

  it('summary reports read every row and search their own rows, not employees', () => {
    const definition = getPayrollRunReportDefinition(T.GROSS_COMPONENT_RECONCILIATION);
    const filters = parse(T.GROSS_COMPONENT_RECONCILIATION, {
      pay_group_ids: PAY_GROUP,
      year_one: '2026',
      month_one: PayrollMonth.MAR,
      year_two: '2026',
      month_two: PayrollMonth.APR,
      search: 'basic',
    });
    const query = buildRunQuery(definition, COMPANY, filters);
    expect(query.rows.sql).not.toContain('ILIKE');
    expect(query.rows.sql).not.toContain('LIMIT');
  });
});

describe('payroll run amounts', () => {
  const april = {
    gross_earnings: '76200',
    total_deductions: 7000,
    net_pay: 82700,
    employer_contributions: 1800,
    component_breakup: [
      line('BASIC', 'Basic', 50000),
      line('HOUSE_RENT', 'House Rent Allowance', 20000),
      line('SPECIAL', 'Special Allowance', 300),
      line('ADHOC_PAYMENT_1', 'Joining Bonus', 5000),
      line('ADHOC_DEDUCTION_2', 'Canteen', 500, 'DEDUCTIONS'),
      line('LOP_REVERSAL_3', 'LOP Reversal (Mar 2026)', 1200),
      line('NPS_ER', 'Employer NPS', 900, 'CONTRIBUTIONS'),
      line('FNF_GRATUITY', 'Gratuity', 100),
    ],
    calculation_json: {
      taxAndStat: {
        tax: 4500,
        effective: { pf: 1800, pfEmployer: 1800, pt: 200, esiEmployee: 0, esiEmployer: 0 },
      },
      attendance: { payable_days: 29, lop_days: 1 },
      bonus_payout: 10000,
      overtime_earning: 1500,
      expense_reimbursement: 1000,
      travel_reimbursement: 500,
      reimbursement_amount: 500,
      input: { employee: { annual_ctc: 840000 } },
    },
  };

  it('matches lines to company components by code or name; the rest are other earnings', () => {
    const a = addCalculation(
      emptyAmounts(),
      april,
      COMPONENTS.filter((c) => c.earning),
    );
    expect(Object.fromEntries(a.components)).toEqual({ comp_basic: 50000, comp_hra: 20000 });
    expect(a).toMatchObject({
      other_earnings: 300,
      one_time_payments: 5000,
      one_time_deductions: 500,
      arrears: 1200,
      gross_a: 76200,
      total_income_tax: 4500,
      bonus: 10000,
      overtime: 1500,
      total_reimbursements_f: 2000,
      payable_units: 29,
      lop_days: 1,
      lop_reversal_days: null,
      remuneration_amount: 70000,
    });
    expect(a.settlement.get('FNF_GRATUITY')).toBe(100);
    expect(contributionsB(a)).toBe(2000);
    expect(deductionsC(a)).toBe(5000);
    expect(outsideG(a)).toBe(1800 + 10000 + 1500 + 2000);
    expect(totalCost(a)).toBe(76200 + 15300);
    // Two months add up; attendance stays null when no calculation has it.
    addCalculation(a, { gross_earnings: 100, component_breakup: 'oops' }, COMPONENTS);
    expect(a).toMatchObject({ gross_a: 76300, calculations: 2, payable_units: 29 });
  });

  it('compare reason: missing month, LOP, arrears and component changes', () => {
    const filters = parse(T.EMPLOYEE_COMPONENT_COMPARE, {
      pay_group_ids: PAY_GROUP,
      year_one: '2026',
      month_one: PayrollMonth.MAR,
      year_two: '2026',
      month_two: PayrollMonth.APR,
    });
    const amounts = (lines: ReturnType<typeof line>[], lop = 0) =>
      addCalculation(
        emptyAmounts(),
        { component_breakup: lines, calculation_json: { attendance: { lop_days: lop } } },
        COMPONENTS,
      );
    const row = (a: ReturnType<typeof amounts>, b: ReturnType<typeof amounts>) => ({
      src: {},
      joined: null,
      exited: null,
      a,
      b,
      filters,
      inMonth: () => emptyAmounts(),
    });
    expect(compareReason(row(emptyAmounts(), amounts([])))).toBe('Not processed in Mar 2026');
    expect(compareReason(row(amounts([]), emptyAmounts()))).toBe('Not processed in Apr 2026');
    expect(
      compareReason(
        row(amounts([line('BASIC', 'Basic', 10)]), amounts([line('BASIC', 'Basic', 12)])),
      ),
    ).toBe('Salary components changed');
    expect(
      compareReason(row(amounts([]), amounts([line('LOP_REVERSAL_1', 'LOP Reversal', 5)], 2))),
    ).toBe('LOP days changed; Arrears');
    expect(
      compareReason(
        row(amounts([line('BASIC', 'Basic', 10)]), amounts([line('BASIC', 'Basic', 10)])),
      ),
    ).toBeNull();
  });

  it('payroll status labels and reasons', () => {
    expect(payrollStatusLabel('FINALIZED')).toBe('Executed');
    expect(payrollStatusLabel('ON_HOLD')).toBe('On Hold');
    expect(payrollStatusLabel(null)).toBe('Not Processed');
    expect(payrollStatusLabel('SOMETHING_NEW')).toBe('Something new');
    expect(humaniseReason('payroll_month_skipped')).toBe('Payroll month skipped');
    expect(humaniseReason('Salary processing for Apr 2026 is aborted due to warnings!!')).toBe(
      'Salary processing for Apr 2026 is aborted due to warnings!!',
    );
    expect(humaniseReason(undefined)).toBeNull();
  });
});
