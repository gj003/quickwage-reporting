export const parseIdCsv = (v?: string): number[] => (v ? v.split(',').map(Number) : []);

export const getBusinessUnitIds = (dto: { business_unit_ids?: string }): number[] =>
  parseIdCsv(dto.business_unit_ids);

export const getDepartmentIds = (dto: { department_ids?: string }): number[] =>
  parseIdCsv(dto.department_ids);

export const getLocationIds = (dto: { location_ids?: string }): number[] =>
  parseIdCsv(dto.location_ids);

export const getSkip = (dto: { page: number; limit: number }): number =>
  (dto.page - 1) * dto.limit;
