import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  COMPONENT_CLAIM_ROW_KEYS,
  ComponentClaimReportRequestDTO,
  ComponentClaimReportType,
} from './component-claim-report.dto';
import { COMPONENT_CLAIM_DEFINITIONS } from '../component-claim-report.query';

describe('component claim report DTOs', () => {
  it.each(Object.values(ComponentClaimReportType))(
    'Swagger row keys of %s match the report columns',
    (type) => {
      expect([...COMPONENT_CLAIM_ROW_KEYS[type]].sort()).toEqual(
        COMPONENT_CLAIM_DEFINITIONS.get(type)!
          .columns.map((column) => column.key)
          .sort(),
      );
    },
  );

  it('validates the component, months, financial year and columns', async () => {
    const errors = async (query: Record<string, unknown>) =>
      (await validate(plainToInstance(ComponentClaimReportRequestDTO, query)))
        .map((e) => e.property)
        .sort();
    expect(
      await errors({
        page: '1',
        limit: '25',
        component_id: '77777777-0000-4000-8000-000000000001',
        financial_year: '2025-2026',
        year: '2025',
        month: 'DEC',
        columns: 'employee_number,total_accrued',
      }),
    ).toEqual([]);
    expect(
      await errors({
        component_id: 'abc',
        financial_year: '2025-2027',
        month: 'December',
        columns: 'Bad Key',
      }),
    ).toEqual(['columns', 'component_id', 'financial_year', 'month']);
  });
});
