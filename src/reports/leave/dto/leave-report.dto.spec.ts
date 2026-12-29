import { plainToInstance } from 'class-transformer';
import { describe, expect, it } from 'vitest';
import { LeaveReportRequestDTO } from './leave-report.dto';

describe('LeaveReportRequestDTO', () => {
  it('parses department and location filters on the transformed request instance', () => {
    const dto = plainToInstance(LeaveReportRequestDTO, {
      page: '6',
      limit: '20',
      search: 'Ottis',
      departmentIds: '1,2,5',
      locationIds: '3,4',
    });

    expect(dto.getDepartmentIds()).toEqual([1, 2, 5]);
    expect(dto.getLocationIds()).toEqual([3, 4]);
    expect(dto.page).toBe(6);
    expect(dto.limit).toBe(20);
  });

  it('returns empty ID lists when filters are omitted', () => {
    const dto = plainToInstance(LeaveReportRequestDTO, {});

    expect(dto.getDepartmentIds()).toEqual([]);
    expect(dto.getLocationIds()).toEqual([]);
  });
});
