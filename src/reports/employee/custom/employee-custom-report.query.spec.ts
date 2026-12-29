import type { EmployeeReportScope } from '../employee-report-scope.js';
import {
  CustomReportFieldType,
  CustomReportMatch,
  CustomReportOperator as Op,
  type CustomReportConditionDTO,
  type CustomReportQueryInput,
} from './dto/employee-custom-report.dto.js';
import { buildCatalogue } from './employee-custom-report.catalogue.js';
import { CUSTOM_REPORT_FIELDS, FIELD_JOINS } from './employee-custom-report.fields.js';
import {
  buildCustomReportQueries,
  buildFieldValuesQueries,
  buildFieldsWithDataQuery,
  resolveDefinition,
} from './employee-custom-report.query.js';

const COMPANY_WIDE: EmployeeReportScope = {
  companyWide: true,
  reportingTree: false,
  headedDepartments: false,
  headedBusinessUnits: false,
};
const PAGE = { limit: 25, offset: 50 };
const FIELDS = buildCatalogue([], { fullIdNumbers: true });

const resolve = (conditions: unknown[] = [], extra: object = {}) =>
  resolveDefinition(
    {
      columns: ['employee_id'],
      conditions: conditions as CustomReportConditionDTO[],
      ...extra,
    },
    FIELDS,
  );

const build = (
  definition = resolve(),
  extra: Partial<CustomReportQueryInput> = {},
  scope = COMPANY_WIDE,
) =>
  buildCustomReportQueries(
    {
      companyId: 'c1',
      viewerUserId: 'u1',
      scope,
      filters: {},
      fields: FIELDS,
      definition,
      ...extra,
    },
    PAGE,
  );

describe('custom report field catalogue', () => {
  it('has unique keys that are safe SQL aliases, and known joins', () => {
    const keys = CUSTOM_REPORT_FIELDS.map((field) => field.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const field of CUSTOM_REPORT_FIELDS) {
      expect(field.key).toMatch(/^[a-z0-9_]+$/);
      if (field.join) expect(FIELD_JOINS[field.join]).toBeDefined();
      const joinAlias =
        /\b(m|mi|m1|mj|m2|m2i|addr|ob|st|wo|pp|lp|hc|tp|pen|np|ep|ex|pan|aadhaar|passport)\./.exec(
          field.sql,
        );
      if (joinAlias) expect(field.join, field.key).toBeDefined();
    }
  });

  it('marks personal data as sensitive', () => {
    const sensitive = [
      'date_of_birth',
      'gender',
      'mobile',
      'personal_email',
      'address_line1',
      'exit_reason',
      'exit_notes',
      'ok_to_rehire',
      'pan_number',
      'passport_expires',
    ];
    for (const key of sensitive) expect(FIELDS.get(key)?.sensitive, key).toBe(true);
    expect(FIELDS.get('department')?.sensitive).toBeUndefined();
  });
});

describe('resolveDefinition', () => {
  const rejects = (condition: object) =>
    expect(() => resolve([condition]), JSON.stringify(condition)).toThrow(
      expect.objectContaining({ status: 400 }),
    );

  it('defaults to every employee, matching all conditions, ungrouped', () => {
    expect(resolveDefinition({ columns: ['full_name'] }, FIELDS)).toEqual({
      columns: ['full_name'],
      conditions: [],
      match: CustomReportMatch.ALL,
      formula: null,
      group_by: [],
    });
  });

  it('checks the formula against the conditions', () => {
    const two = [
      { field: 'department', operator: Op.EMPTY },
      { field: 'mobile', operator: Op.EMPTY },
    ];
    expect(resolve(two, { formula: '1 or 2' }).formula).toBe('1 OR 2');
    expect(resolve(two, { formula: null }).formula).toBeNull();
    expect(() => resolve(two, { formula: '1 OR 3' })).toThrow('no condition 3');
    expect(() => resolve([], { formula: '1' })).toThrow('no condition 1');
  });

  it('rejects unknown fields everywhere they can be named', () => {
    const bad = 'u.password';
    expect(() => resolve([], { columns: [bad] })).toThrow('Unknown employee field');
    expect(() => resolve([], { group_by: [bad] })).toThrow('Unknown employee field');
    expect(() => resolve([{ field: bad, operator: Op.EMPTY }])).toThrow('Unknown employee field');
    expect(() => resolve([], { columns: ['constructor'] })).toThrow('Unknown employee field');
  });

  it('groups by choice fields only', () => {
    expect(resolve([], { group_by: ['department', 'location'] }).group_by).toHaveLength(2);
    expect(() => resolve([], { group_by: ['date_of_joining'] })).toThrow("can't be grouped");
  });

  it('rejects operators the field type does not have', () => {
    rejects({ field: 'department', operator: Op.CONTAINS, value: 'Sales' });
    rejects({ field: 'full_name', operator: Op.ANY_OF, value: ['A'] });
    rejects({ field: 'date_of_joining', operator: Op.IS, value: '2026-01-01' });
  });

  it('rejects values of the wrong shape', () => {
    const full_name = { field: 'full_name', operator: Op.CONTAINS };
    for (const value of [undefined, null, '', '  ', 'a\0', 5, ['a'], { a: 1 }, 'x'.repeat(256)])
      rejects({ ...full_name, value });
    const department = { field: 'department', operator: Op.ANY_OF };
    for (const value of [undefined, 'Sales', [], [1], [''], Array(201).fill('a')])
      rejects({ ...department, value });
    const joined = { field: 'date_of_joining' };
    for (const value of [undefined, '2026-02-30', '0000-01-01', '01/02/2026', ['2026-01-01']])
      rejects({ ...joined, operator: Op.ON_OR_AFTER, value });
    for (const value of [
      undefined,
      { from: '2026-01-01' },
      { from: '2026-02-01', to: '2026-01-01' },
    ])
      rejects({ ...joined, operator: Op.BETWEEN, value });
  });

  it('keeps only what the operator uses', () => {
    const { conditions } = resolve([
      { field: 'full_name', operator: Op.IS, value: ' Asha Rao ' },
      { field: 'department', operator: Op.NONE_OF, value: ['HR', 'HR'] },
      { field: 'personal_email', operator: Op.EMPTY, value: 'ignored' },
      {
        field: 'date_of_joining',
        operator: Op.BETWEEN,
        value: { from: '2026-01-01', to: '2026-01-31', extra: 1 },
      },
    ]);
    expect(conditions).toEqual([
      { field: 'full_name', operator: Op.IS, value: 'Asha Rao' },
      { field: 'department', operator: Op.NONE_OF, value: ['HR'] },
      { field: 'personal_email', operator: Op.EMPTY },
      {
        field: 'date_of_joining',
        operator: Op.BETWEEN,
        value: { from: '2026-01-01', to: '2026-01-31' },
      },
    ]);
  });
});

describe('ID number conditions', () => {
  it('only check whether there is a number, whoever asks', () => {
    expect(resolve([{ field: 'pan_number', operator: Op.EMPTY }]).conditions).toHaveLength(1);
    for (const operator of [Op.IS, Op.CONTAINS, Op.NOT_CONTAINS])
      expect(() => resolve([{ field: 'pan_number', operator, value: 'A' }])).toThrow(
        'PAN number accepts these operators: empty, not_empty',
      );
  });
});

describe('buildCustomReportQueries', () => {
  it('scopes to the company first and pages with a stable order', () => {
    const { rows, count } = build(resolve([], { group_by: ['department'] }));
    expect(rows.params).toEqual(['c1', 25, 50]);
    expect(count.params).toEqual(['c1']);
    expect(rows.sql).toContain('u.company_id = $1');
    expect(rows.sql).toContain('u.deleted_at IS NULL');
    expect(rows.sql).toContain(
      'ORDER BY "department" NULLS LAST, sort_name NULLS LAST, user_id\nLIMIT $2 OFFSET $3',
    );
  });

  it('binds every request value and never inlines it', () => {
    const evil = `x'); DROP TABLE "user"; --`;
    const { rows, count } = build(
      resolve([
        { field: 'full_name', operator: Op.CONTAINS, value: evil },
        { field: 'department', operator: Op.ANY_OF, value: [evil] },
      ]),
      {
        search: evil,
        employmentTypes: ['INTERN'],
        joinedFrom: '2026-01-01',
        joinedTo: '2026-02-01',
      },
    );
    for (const { sql, params } of [rows, count]) {
      expect(sql).not.toContain('DROP TABLE');
      const used = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
      expect(Math.max(...used)).toBe(params.length);
      expect(new Set(used).size).toBe(params.length);
    }
  });

  it('treats % and _ in text as plain characters', () => {
    const { count } = build(
      resolve([{ field: 'full_name', operator: Op.CONTAINS, value: '50%_\\' }]),
    );
    expect(count.params).toContain('%50\\%\\_\\\\%');
  });

  it('keeps the filters and search outside an ANY group', () => {
    const { count } = build(
      resolve(
        [
          { field: 'personal_email', operator: Op.EMPTY },
          { field: 'mobile', operator: Op.EMPTY },
        ],
        { match: CustomReportMatch.ANY },
      ),
      { search: 'asha' },
    );
    expect(count.sql).toContain(
      '(("personal_email" IS NULL) OR ("mobile" IS NULL))\n  AND ("employee_id" ILIKE $2)',
    );
  });

  it('joins conditions by the formula instead of match, binding each value once', () => {
    const { count } = build(
      resolve(
        [
          { field: 'full_name', operator: Op.IS, value: 'Asha' },
          { field: 'mobile', operator: Op.EMPTY },
          { field: 'department', operator: Op.EMPTY },
        ],
        { match: CustomReportMatch.ANY, formula: '(1 or 2) and (3 or 1)' },
      ),
      { search: 'x' },
    );
    const name = '(LOWER("full_name") = LOWER($2::text))';
    expect(count.sql).toContain(
      `((${name} OR ("mobile" IS NULL)) AND (("department" IS NULL) OR ${name}))\n  AND (`,
    );
    expect(count.params).toEqual(['c1', 'Asha', '%x%']);
  });

  it('adds only the joins the chosen fields need', () => {
    expect(build().rows.sql).not.toContain('user_onboarding');
    const sql = build(resolve([{ field: 'shift', operator: Op.NOT_EMPTY }])).rows.sql;
    expect(sql.match(/JOIN user_onboarding/g)).toHaveLength(1);
    expect(sql).not.toContain('employee_exit_request');
  });

  it('limits managers to their reporting tree, and shows nothing without a scope', () => {
    const none = { ...COMPANY_WIDE, companyWide: false };
    const tree = build(undefined, {}, { ...none, reportingTree: true });
    expect(tree.rows.sql).toContain('u.user_id IN (SELECT user_id FROM reporting_tree)');
    expect(tree.rows.params[1]).toBe('u1');
    expect(build(undefined, {}, none).rows.sql).toContain('AND FALSE');
  });
});

describe('field queries', () => {
  const ctx = { companyId: 'c1', viewerUserId: 'u1', scope: COMPANY_WIDE, filters: {} };

  it('checks every field for data in one query', () => {
    const { sql, params } = buildFieldsWithDataQuery(ctx, CUSTOM_REPORT_FIELDS);
    expect(params).toEqual(['c1']);
    expect(sql.match(/BOOL_OR/g)).toHaveLength(CUSTOM_REPORT_FIELDS.length);
  });

  it('counts the values of a choice field, with search', () => {
    const field = FIELDS.get('department')!;
    expect(field.type).toBe(CustomReportFieldType.CHOICE);
    const { rows, count } = buildFieldValuesQueries(ctx, field, 'sal', PAGE);
    expect(rows.params).toEqual(['c1', '%sal%', 25, 50]);
    expect(count.params).toEqual(['c1', '%sal%']);
  });
});
