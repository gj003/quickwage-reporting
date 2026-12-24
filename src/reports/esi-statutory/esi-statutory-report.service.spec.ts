import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { buildRunQuery, parseRunFilters } from '../payroll-run/payroll-run-report.query';
import { EsiStatutoryReportType as T } from './dto/esi-statutory-report.dto';
import { EsiStatutoryResponseDTOs } from './dto/esi-statutory-report.responses';
import { ESI_STATUTORY_REPORT_DEFINITIONS } from './esi-statutory-report.definitions';
import { EsiStatutoryReportService } from './esi-statutory-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const MONTH = { pay_group_ids: PAY_GROUP, year: '2026', month: 'MAR', establishment_id: '7845132' };
const user = (user_id: string, first: string) => ({
  user_id,
  company_id: COMPANY,
  emp_id: first.slice(0, 3),
  email: `${first.toLowerCase()}@example.com`,
  isActive: true,
  active_status: 'ACTIVE',
  user_info: { first_name: first, last_name: 'Test' },
});

describe('EsiStatutoryReportService', () => {
  const service = new EsiStatutoryReportService({} as never);
  beforeAll(() => Logger.overrideLogger(false));

  it('lists Keka’s 5 ESI forms; Form 5 is a file that cannot be scheduled', () => {
    expect(service.catalog({ page: 1, limit: 50, skip: 0 } as never).total).toBe(5);
    expect(Object.keys(EsiStatutoryResponseDTOs)).toHaveLength(5);
    expect(
      service
        .reports()
        .filter((r) => !r.schedulable)
        .map((r) => r.type),
    ).toEqual([T.CONTRIBUTION_REGISTER]);
    expect(service.reports().find((r) => r.type === T.MONTHLY_STATEMENT)?.formats).toEqual([
      'xlsx',
    ]);
    expect(service.columns(T.MONTHLY_RETURN).map((c) => c.key)).toEqual([
      'employee_number',
      'ip_number',
      'ip_name',
      'pay_days',
      'total_monthly_wages',
      'reason_for_zero_working_days',
      'last_working_day',
    ]);
  });

  it('asks for Keka’s required filters', async () => {
    await expect(
      service.validateSelection(T.SUMMARY, {
        pay_group_ids: PAY_GROUP,
        year: '2026',
        month: 'MAR',
      }),
    ).rejects.toThrow('Please select Establishment ID and click run to view the report');
    await expect(
      service.validateSelection(T.OVERRIDES, { pay_group_ids: PAY_GROUP }),
    ).rejects.toThrow('Please select Financial Year, Establishment ID and click run');
    await expect(
      service.validateSelection(T.MONTHLY_RETURN, { ...MONTH, location_ids: '1' }),
    ).rejects.toThrow('does not support filter(s): location_ids');
  });

  it('binds the establishment in every report’s SQL', () => {
    for (const definition of ESI_STATUTORY_REPORT_DEFINITIONS.values()) {
      const filters = parseRunFilters(
        definition,
        (definition.filters.includes('financial_year')
          ? { pay_group_ids: PAY_GROUP, financial_year: '2025-2026', establishment_id: '7845132' }
          : MONTH) as never,
      );
      const query = buildRunQuery(definition, COMPANY, filters, { limit: 10, offset: 0 });
      expect(query.rows.params).toContain('7845132');
      expect(query.rows.sql).not.toContain('7845132');
    }
  });
});

describe('ESI statutory forms on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const esi = new EsiStatutoryReportService({} as never);

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z'));
    db = fakeDatabase({ UserEntity: [user(OWNER.user_id, 'Shin'), user(TARUN, 'Tarun')] });
    views = new ReportSavedViewService(db as never);
    schedules = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('Create a Schedule lists the 4 schedulable forms; the statement is Excel only', async () => {
    expect(schedules.options(esi).reports).toHaveLength(4);
    const base = {
      name: 'ESI',
      frequency: ReportScheduleFrequency.MONTHLY,
      day_of_month: 10,
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'ESI',
      filters: MONTH,
    };
    expect(
      await schedules.create(esi, OWNER, { ...base, report_type: T.MONTHLY_RETURN } as never),
    ).toMatchObject({ report_type: T.MONTHLY_RETURN });
    await expect(
      schedules.create(esi, OWNER, {
        ...base,
        report_type: T.MONTHLY_STATEMENT,
        format: 'pdf',
      } as never),
    ).rejects.toThrow('can be sent as: xlsx');
  });

  it('saves a view, renames it and sets it as default', async () => {
    const view = await views.create(esi, OWNER, {
      report_type: T.SUMMARY,
      name: 'ESI shares',
      filters: MONTH,
      columns: ['employee_number', 'employee_esi_share', 'employer_esi_share'],
    });
    expect(
      await views.update(esi, OWNER, view.report_saved_view_id, {
        name: 'ESI shares Mar',
        is_default: true,
      }),
    ).toMatchObject({ name: 'ESI shares Mar', is_default: true });
  });
});
