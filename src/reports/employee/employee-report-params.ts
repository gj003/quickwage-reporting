import { BadRequestException } from '@nestjs/common';
import { UserStatus } from '../../common/enum/index.js';
import type { EmployeeMasterFilters } from './employee-master.query.js';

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

function parseId(name: string, value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0)
    throw new BadRequestException(`${name} must be a positive integer`);
  return id;
}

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
  const legalEntityId = query.legal_entity_id || undefined;
  if (legalEntityId && !UUID.test(legalEntityId))
    throw new BadRequestException('legal_entity_id must be a UUID');

  return {
    statuses: requested.includes('ALL') ? undefined : requested,
    departmentId: parseId('department_id', query.department_id),
    businessUnitId: parseId('business_unit_id', query.business_unit_id),
    legalEntityId,
    locationId: parseId('location_id', query.location_id),
  };
}
