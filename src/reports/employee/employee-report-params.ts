import { BadRequestException } from '@nestjs/common';
import { UserStatus } from '../../common/enum/index.js';
import type { EmployeeMasterFilters } from './employee-master.query.js';
import type { IdFilter } from './employee-query-base.js';

export const FORMATS = ['json', 'xlsx', 'pdf'] as const;
export type EmployeeReportFormat = (typeof FORMATS)[number];
const DEFAULT_STATUSES = [UserStatus.ACTIVE, UserStatus.PROBATION];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseFormat(value: string | undefined): EmployeeReportFormat {
  const format = (value ?? 'json').toLowerCase();
  if (!(FORMATS as readonly string[]).includes(format)) {
    throw new BadRequestException(`format must be one of: ${FORMATS.join(', ')}`);
  }
  return format as EmployeeReportFormat;
}

export const UNASSIGNED = 'unassigned';

/**
 * A comma-separated multi-select filter: ids, and/or `unassigned` for
 * employees with no value. Undefined when the parameter is absent or empty.
 */
function parseIdList<T extends number | string>(
  name: string,
  value: string | undefined,
  parse: (raw: string) => T | undefined,
  expected: string,
): IdFilter<T> | undefined {
  const items = (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (!items.length) return undefined;
  const ids: T[] = [];
  let unassigned = false;
  for (const item of items) {
    if (item.toLowerCase() === UNASSIGNED) {
      unassigned = true;
      continue;
    }
    const id = parse(item);
    if (id === undefined)
      throw new BadRequestException(
        `${name} must be a comma-separated list of ${expected} or ${UNASSIGNED}`,
      );
    ids.push(id);
  }
  return { ids: [...new Set(ids)], unassigned };
}

const MAX_INT4 = 2_147_483_647;
const positiveInt = (raw: string) => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 && id <= MAX_INT4 ? id : undefined;
};
const uuid = (raw: string) => (UUID.test(raw) ? raw.toLowerCase() : undefined);

export function parseFilters(query: Record<string, string | undefined>): EmployeeMasterFilters {
  const requested = (query.status || DEFAULT_STATUSES.join(','))
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const known = Object.values(UserStatus) as string[];
  const unknown = requested.filter((s) => s !== 'ALL' && !known.includes(s));
  if (unknown.length) {
    throw new BadRequestException(`status must be ALL or any of: ${known.join(', ')}`);
  }
  return {
    statuses: requested.includes('ALL') ? undefined : requested,
    departments: parseIdList('department_id', query.department_id, positiveInt, 'integers'),
    businessUnits: parseIdList('business_unit_id', query.business_unit_id, positiveInt, 'integers'),
    legalEntities: parseIdList('legal_entity_id', query.legal_entity_id, uuid, 'UUIDs'),
    locations: parseIdList('location_id', query.location_id, positiveInt, 'integers'),
  };
}
