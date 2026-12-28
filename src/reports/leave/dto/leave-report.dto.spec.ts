import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { LeaveReportRequestDTO } from './leave-report.dto';

const pipe = new ValidationPipe({ transform: true, whitelist: true });
const parse = (query: Record<string, string>): Promise<LeaveReportRequestDTO> =>
  pipe.transform(query, { type: 'query', metatype: LeaveReportRequestDTO });

describe('Rejected leave query', () => {
  it('parses both filters and computes the page offset', async () => {
    const dto = await parse({
      page: '9',
      limit: '10',
      search: 'Test',
      departmentIds: '1,2,5',
      locationIds: '3,4',
    });
    expect(dto.getDepartmentIds()).toEqual([1, 2, 5]);
    expect(dto.getLocationIds()).toEqual([3, 4]);
    expect(dto.search).toBe('Test');
    expect(dto.skip).toBe(80);
  });

  it('defaults to the first page without filters', async () => {
    const dto = await parse({});
    expect(dto.skip).toBe(0);
    expect(dto.getDepartmentIds()).toEqual([]);
    expect(dto.getLocationIds()).toEqual([]);
  });

  it('rejects malformed lists', async () => {
    await expect(parse({ locationIds: '3,,4' })).rejects.toThrow(BadRequestException);
  });
});
