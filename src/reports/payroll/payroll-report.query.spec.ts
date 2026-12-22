import { describe, expect, it, vi } from 'vitest';
import { PayrollReportType, type PayrollReportFiltersDTO } from './dto/payroll-report.dto';
import type { PayrollRowContext } from './dto/payroll-report-definition.dto';
import { getPayrollReportDefinition } from './payroll-report.definitions';
import {
  availableColumns,
  bonusColumns,
  breakupItems,
  buildPayrollReportQuery,
  componentColumns,
  datePresetRange,
  filtersForStorage,
  financialYearOf,
  outputColumns,
  parsePayrollReportFilters,
  resolveColumnKeys,
  toFileRow,
  toJsonRow,
} from './payroll-report.query';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const TODAY = '2026-12-21';
const def = getPayrollReportDefinition;
const parse = (type: PayrollReportType, dto: PayrollReportFiltersDTO) =>
  parsePayrollReportFilters(def(type), dto, TODAY);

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
    component_name: 'HRA',
    component_category: 'EARNING',
    component_type: 'ALLOWANCE',
    outside: false,
  },
  {
    component_code: 'PF_EE',
    component_name: 'PF Employee',
    component_category: 'DEDUCTION',
    component_type: 'CONTRIBUTION',
    outside: false,
  },
  {
    component_code: 'PF_ER',
    component_name: 'PF - Employer',
    component_category: 'EARNING',
    component_type: 'CONTRIBUTION',
    outside: false,
  },
  {
    component_code: 'EARNED_BONUS',
    component_name: 'Earned bonus',
    component_category: 'BONUS',
    component_type: 'BONUS',
    outside: true,
  },
]);
const CTX: PayrollRowContext = {
  components: COMPONENTS,
  bonusTypes: bonusColumns(['Performance Bonus', 'performance bonus', 'Joining Bonus']),
  outsideCodes: new Map([[PAY_GROUP, new Set(['EARNED_BONUS'])]]),
  monthly: false,
};
const BREAKUP = {
  items: [
    { componentName: 'Basic', monthlyAmount: 50000 },
    { componentCode: 'hra', amount: 20000 },
    { componentName: 'PF Employee', monthlyAmount: 1800 },
    { component_name: 'PF - Employer', annual_amount: 21600 },
    { componentName: 'Earned bonus', annualAmount: 24000 },
    { componentName: 'Unknown thing', annualAmount: 1000 },
    { componentName: 'No amount' },
  ],
};

describe('payroll report filters', () => {
  it('rejects filters the report does not take, and asks for required ones as Keka does', () => {
    expect(() =>
      parse(PayrollReportType.EMPLOYEE_BANK_DETAILS_REPORT, { pay_group_ids: PAY_GROUP }),
    ).toThrow('Employee Bank Details Report does not support filter(s): pay_group_ids');
    expect(() => parse(PayrollReportType.SALARY_REVISION_REPORT, {})).toThrow(
      'Please select Pay Group, Date Range and click run to view the report.',
    );
    expect(() =>
      parse(PayrollReportType.CURRENT_SALARY_STRUCTURE, { pay_group_ids: PAY_GROUP }),
    ).toThrow('Please select Remuneration Type, Frequency and click run to view the report.');
    expect(() => parse(PayrollReportType.PERKS_INFORMATION, { pay_group_ids: PAY_GROUP })).toThrow(
      'Please select Financial Year',
    );
    // Current CTC runs with no filters (Keka loads it straight away).
    expect(parse(PayrollReportType.CURRENT_CTC, {}).pay_group_ids).toEqual([]);
  });

  it('resolves date presets to the days before today and financial years to April-March', () => {
    expect(datePresetRange('LAST_30_DAYS' as never, TODAY)).toEqual({
      from: '2026-11-21',
      to: '2026-12-20',
    });
    expect(
      parse(PayrollReportType.SALARY_REVISION_REPORT, {
        pay_group_ids: PAY_GROUP.toUpperCase(),
        date_preset: 'LAST_7_DAYS' as never,
      }),
    ).toMatchObject({ pay_group_ids: [PAY_GROUP], from_date: '2026-12-14', to_date: '2026-12-20' });
    expect(() =>
      parse(PayrollReportType.SALARY_REVISION_REPORT, {
        pay_group_ids: PAY_GROUP,
        date_preset: 'LAST_7_DAYS' as never,
        from_date: '2026-12-01',
      }),
    ).toThrow('Use either date_preset or from_date/to_date');
    expect(
      parse(PayrollReportType.PERKS_INFORMATION, {
        pay_group_ids: PAY_GROUP,
        financial_year: '2027-2028',
      }),
    ).toMatchObject({ financial_year_from: '2027-04-01', financial_year_to: '2028-03-31' });
    expect(financialYearOf('2027-03-31')).toBe('2026-2027');
    expect(financialYearOf('2027-04-01')).toBe('2027-2028');
  });

  it('allows column filters on stored columns only, and stores only provided filters', () => {
    expect(() => parse(PayrollReportType.CURRENT_CTC, { column_filters: { total: '1' } })).toThrow(
      'Column filters are not available for Current CTC column(s): total.',
    );
    expect(
      parse(PayrollReportType.CURRENT_CTC, {
        column_filters: { department: ' HR ', job_title: '' },
      }).column_filters,
    ).toEqual([{ key: 'department', text: 'HR' }]);
    expect(filtersForStorage({ currency: 'INR', search: '', pay_group_ids: undefined })).toEqual({
      currency: 'INR',
    });
  });
});

describe('payroll report SQL', () => {
  it('binds every value; $1 is the company and $2 the time zone; the count has no paging', () => {
    const filters = parse(PayrollReportType.BONUS_STATUS_REPORT, {
      country: 'in',
      pay_group_ids: PAY_GROUP,
      from_date: '2027-07-01',
      to_date: '2027-07-31',
      employment_status: 'WORKING',
      department_ids: '5',
      search: "50%_o'k",
      column_filters: { bonus_type: 'perf' },
    });
    const query = buildPayrollReportQuery(
      def(PayrollReportType.BONUS_STATUS_REPORT),
      COMPANY,
      filters,
      {
        limit: 25,
        offset: 50,
      },
    );
    expect(query.rows.params.slice(0, 2)).toEqual([COMPANY, expect.any(String)]);
    expect(query.rows.params).toContain('IN');
    expect(query.rows.params).toContain("%50\\%\\_o'k%");
    expect(query.rows.params.slice(-2)).toEqual([25, 50]);
    expect(query.count.params).toEqual(query.rows.params.slice(0, -2));
    expect(query.rows.sql).not.toContain("o'k");
    expect(query.rows.sql).toContain('src.payout_due_on >= $');
    expect(query.rows.sql).toContain('COALESCE(src.bonus_pay_group_id, e.pay_group_id) = ANY(');
    expect(query.count.sql).not.toContain('LIMIT');
  });

  it('filters remuneration type on the normalised value of the current revision', () => {
    const query = buildPayrollReportQuery(
      def(PayrollReportType.CURRENT_CTC),
      COMPANY,
      parse(PayrollReportType.CURRENT_CTC, { remuneration_type: 'ANNUAL,PIECE_UNITS' }),
    );
    expect(query.rows.sql).toContain(
      "UPPER(TRIM(BOTH '_' FROM REGEXP_REPLACE(TRIM(COALESCE(NULLIF(TRIM(src.remuneration_type)",
    );
    expect(query.rows.params).toContainEqual(['ANNUAL', 'PIECE_UNITS']);
  });
});

describe('payroll report columns', () => {
  it('slots the company components and bonus types into Keka order', () => {
    const keys = availableColumns(def(PayrollReportType.CURRENT_CTC), CTX).map((c) => c.key);
    expect(keys.slice(keys.indexOf('total_ctc'))).toEqual([
      'total_ctc',
      'total_bonus',
      'bonus_performance_bonus',
      'bonus_joining_bonus',
      'total_perk',
      'regular_salary',
      'comp_basic',
      'comp_hra',
      'comp_earned_bonus',
      'total',
      'comp_pf_ee',
      'comp_pf_er',
    ]);
    const configured = availableColumns(
      def(PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC),
      CTX,
    ).map((c) => c.key);
    expect(configured.slice(configured.indexOf('cost_center') + 1)).toEqual([
      'comp_basic',
      'comp_hra',
      'comp_pf_ee',
      'comp_pf_er',
      'inside_total_a',
      'comp_earned_bonus',
      'outside_total_b',
      'total_a_b',
    ]);
  });

  it('hides Frequency and Pay Group by default where Keka does, but they can be picked', () => {
    const structure = def(PayrollReportType.CURRENT_SALARY_STRUCTURE);
    expect(outputColumns(structure, undefined, CTX).map((c) => c.key)).not.toContain('frequency');
    expect(
      outputColumns(structure, ['frequency', 'comp_basic', 'comp_gone'], CTX).map((c) => c.key),
    ).toEqual(['frequency', 'comp_basic']);
    expect(
      outputColumns(def(PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC), undefined, CTX).map(
        (c) => c.key,
      ),
    ).not.toContain('pay_group');
  });

  it('validates chosen keys; component keys only where the report has components', () => {
    expect(
      resolveColumnKeys(def(PayrollReportType.CURRENT_CTC), ['comp_basic', 'bonus_x', 'total_ctc']),
    ).toEqual(['comp_basic', 'bonus_x', 'total_ctc']);
    expect(() =>
      resolveColumnKeys(def(PayrollReportType.CURRENT_REGULAR_SALARY), ['comp_basic']),
    ).toThrow('Unknown column(s) for Current Regular Salary: comp_basic');
    expect(() =>
      resolveColumnKeys(def(PayrollReportType.CURRENT_SALARY_STRUCTURE), ['bonus_x']),
    ).toThrow('Unknown column(s)');
  });
});

describe('payroll report rows', () => {
  const raw = {
    employee_number: '87881',
    employee_name: 'Kishore Kumar',
    employee_user_id: 'u-1',
    department: null,
    total_ctc: '1390000.00',
    total_bonus: '70000',
    total_perk: '120000',
    regular_salary: '1200000',
    revision_effective_from: '2026-12-11',
    annual: '1200000',
    __breakup: BREAKUP,
    __bonuses: { 'Performance Bonus': '50000', 'Joining Bonus': 20000 },
    __pay_group_id: PAY_GROUP,
  };

  it('reads salary breakups the way HRMS writes them (monthly amount / annual amount, code or name)', () => {
    expect(breakupItems(BREAKUP)).toHaveLength(6);
    expect(breakupItems({ components: [{ code: 'BASIC', amount: '100' }] })).toEqual([
      { codes: ['BASIC'], annual: 1200 },
    ]);
    expect(breakupItems(null)).toEqual([]);
    expect(breakupItems({ items: 'nope' })).toEqual([]);
  });

  it('Current CTC: component amounts, bonus types and earnings total (unknown items count as earnings)', () => {
    const row = toJsonRow(def(PayrollReportType.CURRENT_CTC), raw, undefined, CTX);
    expect(row).toMatchObject({
      employee_name: 'Kishore Kumar',
      employee_user_id: 'u-1',
      department: 'Not Available',
      sub_department: 'Not Available',
      total_ctc: 1390000,
      bonus_performance_bonus: 50000,
      bonus_joining_bonus: 20000,
      comp_basic: 600000,
      comp_hra: 240000,
      comp_pf_ee: 21600,
      comp_pf_er: 21600,
      comp_earned_bonus: 24000,
      total: 600000 + 240000 + 24000 + 1000,
    });
  });

  it('Current Salary Structure (monthly): amounts per month and net pay after deductions', () => {
    const row = toJsonRow(
      def(PayrollReportType.CURRENT_SALARY_STRUCTURE),
      raw,
      ['frequency', 'annual', 'comp_basic', 'total', 'net_pay'],
      {
        ...CTX,
        monthly: true,
      },
    );
    expect(row).toEqual({
      frequency: 'Monthly',
      annual: 100000,
      comp_basic: 50000,
      total: 72083.33,
      net_pay: 70283.33,
    });
  });

  it('Paygroup Configuration Based CTC: inside / outside totals follow the pay group setting', () => {
    const row = toJsonRow(
      def(PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC),
      raw,
      ['inside_total_a', 'outside_total_b', 'total_a_b'],
      CTX,
    );
    // Deductions (PF Employee) are not added; Earned bonus is outside for this pay group.
    expect(row).toEqual({
      inside_total_a: 600000 + 240000 + 21600 + 1000,
      outside_total_b: 24000,
      total_a_b: 886600,
    });
    const otherGroup = toJsonRow(
      def(PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC),
      { ...raw, __pay_group_id: 'other' },
      ['outside_total_b'],
      CTX,
    );
    expect(otherGroup).toEqual({ outside_total_b: 0 });
  });

  it('files use labels, "16 Dec 2026" dates and the fallback for empty amounts', () => {
    const row = toFileRow(
      def(PayrollReportType.SALARY_REVISION_REPORT),
      {
        employee_number: '1',
        previous_ctc: null,
        revised_on_utc: '2026-12-15T09:30:00.000Z',
        effective_from: '2027-07-01',
      },
      ['employee_number', 'previous_ctc', 'revised_on_utc', 'effective_from'],
      CTX,
    );
    expect(row).toEqual({
      'Employee Number': '1',
      'Previous CTC': 'Not Available',
      'Revised On (UTC)': '15 Dec 2026 09:30',
      'Effective From': '01 Jul 2027',
    });
  });
});
