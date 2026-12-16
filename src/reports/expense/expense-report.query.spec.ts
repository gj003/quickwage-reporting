import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExpenseReportType, type ExpenseReportFiltersDTO } from './dto/expense-report.dto';
import {
  EXPENSE_REPORT_DEFINITIONS,
  getExpenseReportDefinition,
} from './expense-report.definitions';
import {
  buildExpenseReportQuery,
  displayDate,
  filtersForStorage,
  parseExpenseReportFilters,
  resolveColumnKeys,
  toFileRow,
  toJsonRow,
} from './expense-report.query';

const COMPANY = '22222222-2222-4222-8222-222222222222';
const claims = getExpenseReportDefinition(ExpenseReportType.EXPENSE_CLAIMS);
const breakup = getExpenseReportDefinition(ExpenseReportType.EXPENSE_CLAIM_BREAKUP);
const summary = getExpenseReportDefinition(ExpenseReportType.EXPENSE_CATEGORY_SUMMARY);
const parse = (def = claims, dto: ExpenseReportFiltersDTO = {}) =>
  parseExpenseReportFilters(def, dto);

/** Highest $n placeholder referenced by the SQL. */
const maxPlaceholder = (sql: string) =>
  Math.max(0, ...[...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));

describe('expense report definitions', () => {
  it('defines all ten Keka expense & advance reports, company-scoped through $1', () => {
    expect([...EXPENSE_REPORT_DEFINITIONS.keys()].sort()).toEqual(
      Object.values(ExpenseReportType).sort(),
    );
    for (const definition of EXPENSE_REPORT_DEFINITIONS.values()) {
      const sql = `${definition.source.from} ${definition.source.where.join(' ')}`;
      expect(sql, definition.type).toContain('$1');
      const keys = definition.columns.map((c) => c.key);
      expect(new Set(keys).size, `${definition.type} duplicate keys`).toBe(keys.length);
      expect(keys.slice(0, 5)).toEqual([
        'employee_number',
        'employee_name',
        'business_unit',
        'department',
        'location',
      ]);
    }
  });
});

describe('parseExpenseReportFilters', () => {
  it('normalises comma-separated values', () => {
    expect(
      parse(claims, {
        status: 'PAID,APPROVED,PAID',
        payment_mode: 'NONE',
        business_unit_ids: '1,2',
        legal_entity_ids: 'AAAAAAAA-0000-4000-8000-000000000001',
        search: '  shin  ',
      }),
    ).toMatchObject({
      statuses: ['PAID', 'APPROVED'],
      payment_modes: ['NONE'],
      business_unit_ids: [1, 2],
      legal_entity_ids: ['aaaaaaaa-0000-4000-8000-000000000001'],
      search: 'shin',
    });
  });

  it('rejects filters the report does not offer', () => {
    const paidOutside = getExpenseReportDefinition(
      ExpenseReportType.EXPENSE_CLAIMS_PAID_OUTSIDE_PAYROLL,
    );
    expect(() => parse(paidOutside, { status: 'PAID' })).toThrow(/does not support.*status/);
    expect(() => parse(claims, { currency: 'INR' })).toThrow(/does not support.*currency/);
    expect(() => parse(summary, { currency: 'INR' })).not.toThrow();
  });

  it('rejects statuses that do not apply to the report', () => {
    expect(() => parse(claims, { status: 'CANCELLED' })).toThrow(/status for Expense Claim/);
    const advances = getExpenseReportDefinition(ExpenseReportType.ADVANCE_REQUESTS);
    expect(() => parse(advances, { status: 'CANCELLED' })).not.toThrow();
  });

  it('stores only the filters that were provided', () => {
    expect(filtersForStorage({ status: 'PAID', search: '', from_date: undefined })).toEqual({
      status: 'PAID',
    });
  });
});

describe('buildExpenseReportQuery', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('binds the company as $1 and every filter value as a parameter', () => {
    const search = "x'; DROP TABLE claims; --";
    const { rows } = buildExpenseReportQuery(
      claims,
      COMPANY,
      parse(claims, { status: 'WAITING_FOR_APPROVAL', search, department_ids: '3' }),
    );
    expect(rows.params[0]).toBe(COMPANY);
    expect(rows.sql).not.toContain('DROP TABLE');
    expect(rows.params).toContainEqual(['SUBMITTED']); // public status -> claim code
    expect(rows.params).toContainEqual([3]);
    expect(rows.params).toContain(`%${search}%`);
    expect(maxPlaceholder(rows.sql)).toBe(rows.params.length);
  });

  it('escapes LIKE wildcards in search', () => {
    const { rows } = buildExpenseReportQuery(claims, COMPANY, parse(claims, { search: '50%_a\\' }));
    expect(rows.params).toContain('%50\\%\\_a\\\\%');
  });

  it('keeps count parameters free of select-only values (time zone, paging)', () => {
    const built = buildExpenseReportQuery(claims, COMPANY, parse(), { limit: 10, offset: 20 });
    expect(built.count.params).toEqual([COMPANY]);
    expect(maxPlaceholder(built.count.sql)).toBe(1);
    expect(built.rows.params).toEqual([COMPANY, 'Asia/Kolkata', 10, 20]);
    expect(built.rows.sql).toMatch(/LIMIT \$3 OFFSET \$4$/);
    expect(maxPlaceholder(built.rows.sql)).toBe(built.rows.params.length);
  });

  it('filters timestamp dates in the report time zone and reuses the bound zone', () => {
    vi.stubEnv('REPORT_TIME_ZONE', 'UTC');
    const built = buildExpenseReportQuery(
      claims,
      COMPANY,
      parse(claims, { from_date: '2026-12-01', to_date: '2026-12-31' }),
    );
    expect(built.count.params).toEqual([COMPANY, 'UTC', '2026-12-01', '2026-12-31']);
    expect(built.count.sql).toContain('AT TIME ZONE $2::text)::date >= $3::date');
    expect(built.rows.sql).toContain(
      "to_char((act.created_at) AT TIME ZONE $2::text, 'YYYY-MM-DD')",
    );
  });

  it('matches payment mode NONE to claims without a payment mode', () => {
    const { rows } = buildExpenseReportQuery(
      claims,
      COMPANY,
      parse(claims, { payment_mode: 'NONE,OUTSIDE_PAYROLL' }),
    );
    expect(rows.sql).toContain(
      "(pay.payment_mode = ANY($2::text[]) OR (pay.payment_mode IS NULL OR pay.payment_mode = 'NONE'))",
    );
    expect(rows.params[1]).toEqual(['OUTSIDE_PAYROLL']);
  });

  it('groups summary reports by every non-aggregate, non-constant column', () => {
    const built = buildExpenseReportQuery(summary, COMPANY, parse(summary));
    const groupBy = /GROUP BY ([^\n]+)/.exec(built.rows.sql)![1];
    expect(groupBy).toContain('u.emp_id');
    expect(groupBy).toContain('cat.category_name');
    expect(groupBy).toContain('i.currency');
    expect(groupBy).not.toContain('SUM(');
    expect(groupBy).not.toMatch(/\bNULL\b/);
    expect(built.count.sql).toMatch(/^SELECT COUNT\(\*\)::int AS total FROM \(SELECT 1 /);
  });

  it('selects item custom fields once for reports that use them', () => {
    const { rows } = buildExpenseReportQuery(breakup, COMPANY, parse(breakup));
    expect(rows.sql.match(/cfv\.fields AS "__custom_fields"/g)).toHaveLength(1);
  });
});

describe('row shaping', () => {
  const raw = {
    employee_number: '1',
    employee_name: 'Shin Chan',
    business_unit: null,
    department: 'HR',
    location: '',
    claim_number: 'EXPCLM_0134',
    expense_title: 'TEST 01',
    status: 'IN_APPROVAL',
    submitted_on: '2026-12-16',
    total_amount: '1250.5',
    currency: 'INR',
    description: null,
    action_taken_by: null,
    action_taken_on: null,
    reason: null,
    payment_mode: 'OUTSIDE_PAYROLL',
    pay_date: null,
    payment_note: null,
  };

  it('normalises JSON values with Keka labels and fallbacks', () => {
    expect(toJsonRow(claims, raw)).toMatchObject({
      business_unit: 'Not Available',
      location: 'Not Available',
      status: 'In Approval Process',
      total_amount: 1250.5,
      description: '',
      action_taken_on: null,
      payment_mode: 'Outside Payroll',
    });
    expect(toJsonRow(claims, { ...raw, status: 'SUBMITTED', payment_mode: null })).toMatchObject({
      status: 'Waiting for approval',
      payment_mode: 'None',
    });
  });

  it('labels file columns, hides currency and formats amounts and dates', () => {
    const row = toFileRow(claims, raw);
    expect(row).toMatchObject({
      'Employee Number': '1',
      'Claim Number': 'EXPCLM_0134',
      'Submitted On': '16 Dec, 2026',
      'Total Amount': 'INR 1,250.5',
      'Pay Date': '',
    });
    expect(row).not.toHaveProperty('Currency');
    expect(Object.keys(row)).toEqual(
      claims.columns.filter((c) => !c.fileHidden).map((c) => c.label),
    );
  });

  it('reads item details from custom fields by alias, falling back to SQL values', () => {
    const projectWise = getExpenseReportDefinition(ExpenseReportType.PROJECT_WISE_EXPENSES);
    const row = toJsonRow(projectWise, {
      project: '66666666-6666-4666-8666-666666666666',
      __custom_fields: {
        merchant: 'IndiGo',
        bill_no: 'INV-9',
        destination: 'Delhi',
        check_in_date: '2026-12-01T00:00:00Z',
        project_name: '',
      },
    });
    expect(row).toMatchObject({
      merchant_name: 'IndiGo',
      billing_number: 'INV-9',
      travel_to: 'Delhi',
      from_date: '2026-12-01',
      project: '66666666-6666-4666-8666-666666666666', // empty custom value ignored
      project_code: 'Not Available',
    });
  });

  it('formats display dates and leaves free text untouched', () => {
    expect(displayDate('2026-01-05')).toBe('05 Jan, 2026');
    expect(displayDate('next Monday')).toBe('next Monday');
    expect(displayDate(null)).toBe('');
  });
});

describe('column selection', () => {
  it('validates chosen columns and defaults to every selectable column', () => {
    expect(resolveColumnKeys(claims, undefined)).not.toContain('currency');
    expect(resolveColumnKeys(claims, undefined)).not.toContain('sub_department');
    expect(toJsonRow(claims, {})).not.toHaveProperty('sub_department');
    expect(resolveColumnKeys(claims, undefined)[0]).toBe('employee_number');
    expect(resolveColumnKeys(claims, ['status', 'claim_number', 'status'])).toEqual([
      'status',
      'claim_number',
    ]);
    expect(() => resolveColumnKeys(claims, ['bank_account'])).toThrow(
      /Unknown column.*bank_account/,
    );
    expect(() => resolveColumnKeys(claims, ['currency'])).toThrow(/Unknown column/);
  });

  it('orders file columns and picks JSON keys, keeping the currency for amounts', () => {
    const raw = { claim_number: 'EXPCLM_1', status: 'PAID', total_amount: 5, currency: 'KWD' };
    expect(Object.keys(toFileRow(claims, raw, ['total_amount', 'claim_number']))).toEqual([
      'Total Amount',
      'Claim Number',
    ]);
    expect(toFileRow(claims, raw, ['total_amount'])['Total Amount']).toBe('KWD 5');
    expect(toJsonRow(claims, raw, ['status'])).toEqual({ status: 'Paid', currency: 'KWD' });
  });
});
