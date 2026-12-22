import { describe, expect, it } from 'vitest';
import { PayrollMonth } from '../payroll-run/dto/payroll-run-report.dto';
import { ComponentClaimReportType as T } from './dto/component-claim-report.dto';
import {
  buildClaimQuery,
  claimFiltersForStorage,
  claimRowValues,
  getComponentClaimDefinition,
  outputClaimColumns,
  parseClaimFilters,
  resolveClaimColumnKeys,
  toClaimFileRow,
  toClaimJsonRow,
} from './component-claim-report.query';

const COMPANY = '22222222-2222-4222-8222-222222222222';
const COMPONENT = '77777777-0000-4000-8000-0000000000AA';
const PAY_GROUP = '66666666-6666-4666-8666-666666666661';
const annual = getComponentClaimDefinition(T.ANNUAL);
const monthly = getComponentClaimDefinition(T.MONTHLY);

describe('component claim filters', () => {
  it('asks for the missing filters with Keka’s wording', () => {
    expect(() => parseClaimFilters(annual, { component_id: COMPONENT })).toThrow(
      'Please select Pay Group, Financial Year and click run to view the report',
    );
    expect(() =>
      parseClaimFilters(monthly, { component_id: COMPONENT, pay_group_ids: PAY_GROUP }),
    ).toThrow('Please select Year, Month and click run to view the report');
    expect(() => parseClaimFilters(monthly, {})).toThrow(
      'Please select Component, Pay Group, Year, Month and click run',
    );
  });

  it('rejects the other report’s period and resolves months', () => {
    expect(() =>
      parseClaimFilters(annual, {
        component_id: COMPONENT,
        pay_group_ids: PAY_GROUP,
        financial_year: '2025-2026',
        month: PayrollMonth.DEC,
      }),
    ).toThrow('does not support filter(s): month');
    const fy = parseClaimFilters(annual, {
      component_id: COMPONENT,
      pay_group_ids: `${PAY_GROUP.toUpperCase()},${PAY_GROUP}`,
      financial_year: '2025-2026',
    });
    expect(fy).toMatchObject({
      component_id: COMPONENT.toLowerCase(),
      pay_group_ids: [PAY_GROUP],
      from: 2025 * 12 + 3,
      to: 2026 * 12 + 2,
    });
    const dec = parseClaimFilters(monthly, {
      component_id: COMPONENT,
      pay_group_ids: PAY_GROUP,
      year: '2025',
      month: PayrollMonth.DEC,
      column_filters: { department: 'QA' },
    });
    expect(dec).toMatchObject({ from: 2025 * 12 + 11, to: 2025 * 12 + 11 });
    expect(() =>
      parseClaimFilters(monthly, {
        component_id: COMPONENT,
        pay_group_ids: PAY_GROUP,
        year: '2025',
        month: PayrollMonth.DEC,
        column_filters: { paid_amount_for_month: '5' },
      }),
    ).toThrow('Column filters are not available');
    expect(
      claimFiltersForStorage({ component_id: COMPONENT, pay_group_ids: PAY_GROUP, search: '' }),
    ).toEqual({ component_id: COMPONENT, pay_group_ids: PAY_GROUP });
  });

  it('columns: Keka’s lists, all shown by default, unknown keys rejected', () => {
    expect(outputClaimColumns(annual, undefined).map((c) => c.label)).toEqual([
      'Employee Number',
      'Employee Name',
      'Pay Group',
      'Employment Status',
      'Worker Type',
      'Job Title',
      'Department',
      'Sub Department',
      'Location',
      'Business Unit',
      'Cost Center',
      'PAN Number',
      'Total Accrued',
      'Claimed Amount',
      'Paid Amount',
      'Paid as Taxable Amount',
      'Voided Amount',
      'Remaining Balance',
    ]);
    expect(
      outputClaimColumns(monthly, undefined)
        .slice(11)
        .map((c) => c.label),
    ).toEqual([
      'Regular Accumulated Amount For Month',
      'Arrear Accumulated Amount For Month',
      'Total Accumulated Amount For Month',
      'Paid Amount For Month',
      'Total Unclaimed Amount',
      'Unclaimed Amount Action',
      'Pending Claim Amount in Month',
    ]);
    expect(() => resolveClaimColumnKeys(monthly, ['pan_number'])).toThrow('Unknown column(s)');
    expect(resolveClaimColumnKeys(annual, ['paid_amount', 'employee_name'])).toEqual([
      'paid_amount',
      'employee_name',
    ]);
  });
});

describe('component claim SQL', () => {
  it('binds every value and scopes to the company, component and finalized payroll', () => {
    const filters = parseClaimFilters(monthly, {
      component_id: COMPONENT,
      pay_group_ids: PAY_GROUP,
      year: '2025',
      month: PayrollMonth.DEC,
      search: "O'Brien%",
      column_filters: { sub_department: 'avail' },
    });
    const query = buildClaimQuery(monthly, COMPANY, filters, { limit: 25, offset: 0 });
    expect(query.rows.params[0]).toBe(COMPANY);
    expect(query.rows.params).toContain(COMPONENT.toLowerCase());
    expect(query.rows.params).toContain("%O'Brien\\%%");
    expect(query.rows.sql).not.toContain("O'Brien");
    expect(query.rows.sql).toContain("c.status = 'FINALIZED'");
    expect(query.rows.sql).toContain('payroll_salary_component_claim cl');
    // Monthly: the unclaimed balance reads everything up to the month.
    expect(query.rows.sql).toContain('BETWEEN 0 AND');
    expect(query.rows.sql).toContain("COALESCE(NULLIF((NULL::text)::text, ''), 'Not Available')");
    expect(query.rows.sql).not.toContain('ex AS (');
    expect(query.count.params).toHaveLength(query.rows.params.length - 2);

    const fy = buildClaimQuery(
      annual,
      COMPANY,
      parseClaimFilters(annual, {
        component_id: COMPONENT,
        pay_group_ids: PAY_GROUP,
        financial_year: '2025-2026',
      }),
    );
    expect(fy.rows.sql).toContain('ex AS (');
    expect(fy.rows.sql).not.toContain('BETWEEN 0 AND');
  });

  it('rows: money as numbers, Not Available sub department, user id with the name', () => {
    const values = claimRowValues(annual, {
      employee_number: 'A1',
      employee_name: 'A B',
      employee_user_id: 'u-1',
      sub_department: null,
      total_accrued: '1500.005',
      paid_amount: null,
    });
    expect(values).toMatchObject({
      total_accrued: 1500.01,
      paid_amount: 0,
      sub_department: 'Not Available',
      pan_number: '',
    });
    const columns = outputClaimColumns(annual, ['employee_name', 'total_accrued']);
    expect(toClaimJsonRow(annual, values, columns)).toEqual({
      employee_name: 'A B',
      employee_user_id: 'u-1',
      total_accrued: 1500.01,
    });
    expect(toClaimFileRow(values, columns)).toEqual({
      'Employee Name': 'A B',
      'Total Accrued': 1500.01,
    });
  });
});
