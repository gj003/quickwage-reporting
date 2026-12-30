import { BadRequestException } from '@nestjs/common';
import type { CustomFieldEntity } from 'src/database/entities/custom-field.entity';
import { MODULE_NAME } from '../../../common/enum/index.js';
import type { ReportRequester } from '../../platform/dto/report-platform.dto';
import { activeRoles, normalizeRoleCode } from '../employee-report-scope.js';
import { CustomReportFieldType, type CustomReportField } from './dto/employee-custom-report.dto.js';
import { CUSTOM_REPORT_FIELDS } from './employee-custom-report.fields.js';

/** The fields one viewer can use, by key: the standard ones and their company's custom fields. */
export type FieldCatalogue = ReadonlyMap<string, CustomReportField>;

type CompanyField = Pick<
  CustomFieldEntity,
  'customFieldId' | 'name' | 'dataType' | 'is_sensitive' | 'isActive'
>;

const { TEXT, CHOICE, DATE } = CustomReportFieldType;
export const CUSTOM_FIELDS_GROUP = 'Custom fields';
const EMPLOYEE_ROLE = 'EMPLOYEE';

/** The stored JSON; blank text counts as empty instead of failing the report. */
const JSON_VALUE = `NULLIF(TRIM(v.value_json), '')::jsonb`;
const SCALAR = `NULLIF(TRIM(${JSON_VALUE} #>> '{}'), '')`;
/** How a stored value (JSON text, written by HRMS) reads in a report. */
const CUSTOM_FIELD_TYPES: Partial<
  Record<CustomFieldEntity['dataType'], [type: CustomReportFieldType, sql: string]>
> = {
  text: [TEXT, SCALAR],
  number: [TEXT, SCALAR],
  select: [CHOICE, SCALAR],
  date: [DATE, `SUBSTRING(${SCALAR} FROM '^\\d{4}-\\d{2}-\\d{2}')`],
  boolean: [CHOICE, `CASE ${SCALAR} WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' END`],
  multi_select: [
    TEXT,
    `CASE WHEN JSONB_TYPEOF(${JSON_VALUE}) = 'array' THEN (
      SELECT STRING_AGG(item, ', ' ORDER BY position)
      FROM JSONB_ARRAY_ELEMENTS_TEXT(${JSON_VALUE}) WITH ORDINALITY AS items(item, position)
    ) END`,
  ],
};

/**
 * Full ID numbers are for people with payroll access. The basic EMPLOYEE role holds the same
 * permission for people's own records, so it doesn't count. Emailed files are always masked:
 * their recipients may not have the permission.
 */
export const seesFullIdNumbers = ({ user, is_emailed }: ReportRequester): boolean =>
  !is_emailed &&
  activeRoles(user ?? {}).some(
    (role) =>
      normalizeRoleCode(role) !== EMPLOYEE_ROLE &&
      Boolean(role.permissions?.[MODULE_NAME.PAYROLL]?.VIEW_PAYROLL_STATUS),
  );

function toReportFields(companyFields: readonly CompanyField[]): CustomReportField[] {
  // Labels are the file's column headings: no two fields may share one, and an all-digit one
  // would move to the front, because JavaScript puts such object keys first.
  const taken = new Set(CUSTOM_REPORT_FIELDS.map(({ label }) => label.toLowerCase()));
  const uniqueLabel = (name: string): string =>
    taken.has(name.toLowerCase()) || /^\d+$/.test(name) ? uniqueLabel(`${name} (custom)`) : name;

  return companyFields.flatMap((field) => {
    const [type, value] = CUSTOM_FIELD_TYPES[field.dataType] ?? [];
    if (!type) return [];
    const label = uniqueLabel(field.isActive ? field.name : `${field.name} (archived)`);
    taken.add(label.toLowerCase());
    return {
      key: `custom_field_${field.customFieldId}`,
      label,
      group: CUSTOM_FIELDS_GROUP,
      type,
      sensitive: field.is_sensitive,
      sql: `(SELECT ${value} FROM custom_field_value v
    WHERE v.field_id = ${Number(field.customFieldId)} AND v.entity_id = u.user_id::text
      AND v.deleted_at IS NULL
    ORDER BY v.custom_field_value_id DESC LIMIT 1)`,
    };
  });
}

/** Archived custom fields stay, at the end, so reports that use them keep working. */
export function buildCatalogue(
  companyFields: readonly CompanyField[],
  options: { fullIdNumbers: boolean },
): FieldCatalogue {
  const standard = CUSTOM_REPORT_FIELDS.map((field) =>
    options.fullIdNumbers && field.fullSql ? { ...field, sql: field.fullSql } : field,
  );
  const ordered = [...companyFields].sort(
    (a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name),
  );
  return new Map([...standard, ...toReportFields(ordered)].map((field) => [field.key, field]));
}

export function requireField(fields: FieldCatalogue, key: string): CustomReportField {
  const field = fields.get(key);
  if (!field) throw new BadRequestException(`Unknown employee field: ${key}`);
  return field;
}
