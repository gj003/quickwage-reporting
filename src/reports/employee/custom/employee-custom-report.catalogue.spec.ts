import { describe, expect, it } from 'vitest';
import type { ReportRequester } from '../../platform/dto/report-platform.dto';
import {
  buildCatalogue,
  requireField,
  seesFullIdNumbers,
} from './employee-custom-report.catalogue.js';
import { CUSTOM_REPORT_FIELDS } from './employee-custom-report.fields.js';

const COMPANY = 'c1';
const role = (role_code: string, extra: object = {}) => ({
  role_code,
  status: 'active',
  company_id: COMPANY,
  permissions: { PAYROLL: { VIEW_PAYROLL_STATUS: true } },
  ...extra,
});
const viewer = (roles: object[], extra: object = {}) =>
  ({
    company_id: COMPANY,
    user_id: 'u1',
    user: { company_id: COMPANY, userRoles: roles.map((r) => ({ role: r })) },
    ...extra,
  }) as unknown as ReportRequester;
const companyField = (customFieldId: number, name: string, extra: object = {}) =>
  ({
    customFieldId,
    name,
    dataType: 'text',
    is_sensitive: false,
    isActive: true,
    ...extra,
  }) as never;

describe('seesFullIdNumbers', () => {
  it('needs payroll access from a role other than the basic employee role', () => {
    expect(seesFullIdNumbers(viewer([role('PAYROLL_ADMIN')]))).toBe(true);
    expect(seesFullIdNumbers(viewer([role('EMPLOYEE'), role('HR_MANAGER')]))).toBe(true);
    expect(seesFullIdNumbers(viewer([role('EMPLOYEE')]))).toBe(false);
    expect(seesFullIdNumbers(viewer([role('', { name: 'Employee' })]))).toBe(false);
    expect(
      seesFullIdNumbers(viewer([role('EMPLOYEE'), role('HR_EXECUTIVE', { permissions: {} })])),
    ).toBe(false);
  });

  it('ignores inactive, deleted and other companies’ roles, and unknown users', () => {
    for (const extra of [{ status: 'inactive' }, { deleted_at: new Date() }, { company_id: 'c2' }])
      expect(seesFullIdNumbers(viewer([role('HR_MANAGER', extra)]))).toBe(false);
    expect(seesFullIdNumbers({ company_id: COMPANY, user_id: 'u1' })).toBe(false);
  });

  it('never applies to emailed files', () => {
    expect(seesFullIdNumbers(viewer([role('ADMIN')], { is_emailed: true }))).toBe(false);
  });
});

describe('buildCatalogue', () => {
  it('masks every ID number unless told otherwise', () => {
    const numbers = CUSTOM_REPORT_FIELDS.filter((field) => field.fullSql);
    expect(numbers.map((field) => field.key)).toEqual([
      'pan_number',
      'aadhaar_number',
      'passport_number',
    ]);
    const masked = buildCatalogue([], { fullIdNumbers: false });
    const full = buildCatalogue([], { fullIdNumbers: true });
    for (const { key, fullSql } of numbers) {
      expect(masked.get(key)?.sql).toContain("REPEAT('X'");
      expect(full.get(key)?.sql).toBe(fullSql);
    }
    // Any other field reading the number would get around the mask.
    for (const field of CUSTOM_REPORT_FIELDS)
      if (!field.fullSql) expect(field.sql, field.key).not.toContain('id_number');
  });

  it('adds company fields A to Z, archived ones last, by type', () => {
    const fields = buildCatalogue(
      [
        companyField(3, 'Apron size', { isActive: false }),
        companyField(2, 'T-shirt size', { dataType: 'select' }),
        companyField(1, 'Locker', { is_sensitive: true }),
        companyField(4, 'Raw data', { dataType: 'json' }),
      ],
      { fullIdNumbers: false },
    );
    const added = [...fields.values()].filter((field) => field.group === 'Custom fields');
    expect(added.map(({ key, label, type }) => [key, label, type])).toEqual([
      ['custom_field_1', 'Locker', 'text'],
      ['custom_field_2', 'T-shirt size', 'choice'],
      ['custom_field_3', 'Apron size (archived)', 'text'],
    ]);
    expect(added[0].sensitive).toBe(true);
  });

  it('keeps labels unique, because files use them as column headings', () => {
    const fields = buildCatalogue(
      [
        companyField(1, 'department'),
        companyField(2, 'Department (custom)'),
        companyField(3, '2024'),
      ],
      { fullIdNumbers: false },
    );
    const labels = [...fields.values()].map((field) => field.label.toLowerCase());
    expect(new Set(labels).size).toBe(labels.length);
    // An all-digit heading would become the file's first column.
    expect(labels).toContain('2024 (custom)');
  });

  it('rejects a field the company doesn’t have', () => {
    const fields = buildCatalogue([companyField(1, 'Locker')], { fullIdNumbers: false });
    expect(requireField(fields, 'custom_field_1').label).toBe('Locker');
    expect(() => requireField(fields, 'custom_field_2')).toThrow('Unknown employee field');
  });
});
