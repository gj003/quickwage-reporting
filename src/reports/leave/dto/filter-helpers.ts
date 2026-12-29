import { LeaveStatus } from 'src/common/enum';

export const parseIdCsv = (v?: string): number[] => (v ? v.split(',').map(Number) : []);

const parseTrimmedCsv = (v?: string): string[] =>
  v ? v.split(',').map((s) => s.trim()) : [];

export const getBusinessUnitIds = (dto: { business_unit_ids?: string }): number[] =>
  parseIdCsv(dto.business_unit_ids);

export const getDepartmentIds = (dto: { department_ids?: string }): number[] =>
  parseIdCsv(dto.department_ids);

export const getLocationIds = (dto: { location_ids?: string }): number[] =>
  parseIdCsv(dto.location_ids);

export const getLeaveTypeIds = (dto: { leave_type_ids?: string }): number[] =>
  parseIdCsv(dto.leave_type_ids);

const parseLeaveStatuses = (csv?: string): LeaveStatus[] => {
  if (!csv) return [];
  const allowed = Object.values(LeaveStatus) as string[];
  return csv
    .split(',')
    .map((v) => v.trim())
    .filter((v): v is LeaveStatus => allowed.includes(v));
};

export const getStatuses = (dto: { status?: string }): LeaveStatus[] =>
  parseLeaveStatuses(dto.status);

export const getLeaveStatuses = (dto: { leave_status?: string }): LeaveStatus[] =>
  parseLeaveStatuses(dto.leave_status);

export const getCostCenters = (dto: { cost_centers?: string }): string[] =>
  parseTrimmedCsv(dto.cost_centers);

export const getSkip = (dto: { page: number; limit: number }): number =>
  (dto.page - 1) * dto.limit;
