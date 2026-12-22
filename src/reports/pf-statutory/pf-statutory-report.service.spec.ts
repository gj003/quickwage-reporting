import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { PassThrough } from 'node:stream';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { emptyAmounts } from '../payroll-run/payroll-run-report.amounts';
import { buildRunQuery, parseRunFilters } from '../payroll-run/payroll-run-report.query';
import { ReportService, textLine } from '../report.service';
import { PfStatutoryReportType as T } from './dto/pf-statutory-report.dto';
import { PfStatutoryResponseDTOs } from './dto/pf-statutory-report.responses';
import {
  addFigures,
  arrearFigures,
  pfFigures,
  pfMember,
  yearToMonth,
} from './pf-statutory-report.amounts';
import { PF_STATUTORY_REPORT_DEFINITIONS } from './pf-statutory-report.definitions';
import { PfStatutoryReportService } from './pf-statutory-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const MONTH = {
  pay_group_ids: PAY_GROUP,
  year: '2026',
  month: 'APR',
  pf_establishment_id: 'DLCPM0012345000',
};
const user = (user_id: string, first: string) => ({
  user_id,
  company_id: COMPANY,
  emp_id: first.slice(0, 3),
  email: `${first.toLowerCase()}@example.com`,
  isActive: true,
  active_status: 'ACTIVE',
  user_info: { first_name: first, last_name: 'Test' },
});
const amounts = (values: Partial<ReturnType<typeof emptyAmounts>>) => ({
  ...emptyAmounts(),
  ...values,
});

describe('PfStatutoryReportService', () => {
  const service = new PfStatutoryReportService({} as never);
  beforeAll(() => Logger.overrideLogger(false));

  it('lists Keka’s 13 PF statutory forms; grids with Schedule can be scheduled', () => {
    const catalog = service.catalog({ page: 1, limit: 50, skip: 0 } as never);
    expect(catalog.total).toBe(13);
    expect(Object.keys(PfStatutoryResponseDTOs)).toHaveLength(13);
    expect(
      service
        .reports()
        .filter((r) => r.schedulable)
        .map((r) => r.type)
        .sort(),
    ).toEqual([T.ARREAR, T.ADMIN_CHARGES, T.ECR, T.REMITTANCE, T.SUMMARY].sort());
    expect(service.reports().find((r) => r.type === T.ECR)?.formats).toEqual([
      'xlsx',
      'pdf',
      'txt',
    ]);
    expect(service.columns(T.JOINEE_BULK_UPLOAD)).toHaveLength(30);
    expect(service.columns(T.ECR).map((c) => c.key)).toEqual([
      'uan',
      'employee_name',
      'gross_wages',
      'epf_wages',
      'eps_wages',
      'edli_wages',
      'ee_share_remitted',
      'eps_contribution_remitted',
      'er_share_remitted',
      'ncp_days',
      'refunds',
    ]);
  });

  it('asks for Keka’s required filters, with Keka’s names', async () => {
    await expect(
      service.validateSelection(T.SUMMARY, { pay_group_ids: PAY_GROUP, year: '2026' }),
    ).rejects.toThrow('Please select Month, PF Establishment ID and click run to view the report');
    await expect(service.validateSelection(T.ECR, MONTH)).rejects.toThrow(
      'Please select ECR File Type and click run',
    );
    await expect(
      service.validateSelection(T.FORM_10, { pay_group_ids: PAY_GROUP }),
    ).rejects.toThrow(
      'Please select Year, Month, PF Establishment ID and click Run to download the report',
    );
    await expect(
      service.validateSelection(T.EXIT_BULK_UPLOAD, { pay_group_ids: PAY_GROUP }),
    ).rejects.toThrow('Please select Exit Date and click run');
    await expect(service.validateSelection(T.JOINEE_BULK_UPLOAD, {})).rejects.toThrow(
      'Please select Date Of Joining, Pay Group and click run',
    );
    await expect(
      service.validateSelection(T.FORM_10, { ...MONTH, employment_status: 'WORKING' }),
    ).rejects.toThrow('does not support filter(s): employment_status');
    expect(
      (
        await service.validateSelection(T.EXIT_BULK_UPLOAD, {
          pay_group_ids: PAY_GROUP,
          date_preset: 'LAST_14_DAYS',
        })
      ).filters,
    ).toEqual({ pay_group_ids: PAY_GROUP, date_preset: 'LAST_14_DAYS' });
  });

  it('builds every report’s SQL with the establishment bound, not inlined', () => {
    for (const definition of PF_STATUTORY_REPORT_DEFINITIONS.values()) {
      const filters = parseRunFilters(definition, {
        ...(definition.filters.includes('year') ? MONTH : {}),
        ...(definition.filters.includes('financial_year')
          ? { pay_group_ids: PAY_GROUP, financial_year: '2026-2027', pf_establishment_id: 'X1' }
          : {}),
        ...(definition.filters.includes('date_range')
          ? { pay_group_ids: PAY_GROUP, date_preset: 'LAST_30_DAYS' }
          : {}),
        ...(definition.filters.includes('ecr_file_type') ? { ecr_file_type: 'ECR_V2' } : {}),
      } as never);
      const query = buildRunQuery(definition, COMPANY, filters, { limit: 10, offset: 0 });
      expect(query.rows.sql).toContain('pf ON TRUE');
      if (filters.pf_establishment_id) {
        expect(query.rows.params).toContain(filters.pf_establishment_id);
        expect(query.rows.sql).not.toContain(filters.pf_establishment_id);
      }
    }
  });
});

describe('PF figures', () => {
  const member = pfMember({ eps_member: true, pf_ee_rate: '12', pf_er_rate: null });

  it('splits the employer share into EPS (8.33% of capped wages) and EPF, with EDLI and admin', () => {
    // EPF wages 39,642 (12% = 4,757); EPS / EDLI wages capped at 15,000.
    const f = pfFigures(
      amounts({ gross_a: 99099, pf_employee: 4757, pf_employer: 4757, lop_days: 2 }),
      member,
    );
    expect(f).toMatchObject({
      gross: 99099,
      epfWages: 39642,
      epsWages: 15000,
      edliWages: 15000,
      employee: 4757,
      eps: 1250,
      employerEpf: 3507,
      edli: 75,
      epfAdmin: 198,
      edliAdmin: 0,
      ncp: 2,
      contributing: true,
    });
  });

  it('no EPS for non members; no EDLI when the pay group is exempted; nothing without PF', () => {
    const f = pfFigures(
      amounts({ gross_a: 20000, pf_employee: 1800, pf_employer: 1800 }),
      pfMember({ eps_member: false, edli_exempted: true }),
    );
    expect(f).toMatchObject({ epsWages: 0, eps: 0, employerEpf: 1800, edli: 0 });
    expect(pfFigures(amounts({ gross_a: 20000 }), member)).toMatchObject({
      contributing: false,
      epfWages: 0,
      epfAdmin: 0,
    });
  });

  it('arrears: the arrears’ share of the month’s PF', () => {
    const a = arrearFigures(
      amounts({ gross_a: 20000, arrears: 5000, pf_employee: 1800, pf_employer: 1800 }),
      member,
    );
    expect(a).toMatchObject({ gross: 5000, employee: 450, employer: 450, ncp: 0 });
    expect(a.employerEpf).toBe(a.employer - a.eps);
  });

  it('Form 6A: April of the financial year to the month; months added', () => {
    expect(yearToMonth({ year: 2027, month: 2 })).toHaveLength(11);
    expect(yearToMonth({ year: 2026, month: 4 })).toEqual([{ year: 2026, month: 4 }]);
    const one = pfFigures(
      amounts({ gross_a: 15000, pf_employee: 1800, pf_employer: 1800 }),
      member,
    );
    expect(addFigures([one, one]).epfWages).toBe(30000);
  });
});

describe('text upload files (ECR)', () => {
  it('one #~# separated line per row, no header', async () => {
    expect(textLine({ UAN: '100200300400', Name: 'Raj', Gross: 99099, NCP: 0 })).toBe(
      '100200300400#~#Raj#~#99099#~#0',
    );
    const reports = new ReportService({} as never, {} as never);
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (chunk: Buffer) => chunks.push(chunk));
    await reports.stream(
      [
        { a: 1, b: null },
        { a: 'x\ny', b: 2 },
      ],
      out,
      { format: 'txt' },
    );
    expect(Buffer.concat(chunks).toString()).toBe('1#~#\nx y#~#2\n');
  });
});

describe('PF statutory forms on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const pf = new PfStatutoryReportService({} as never);

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z'));
    db = fakeDatabase({ UserEntity: [user(OWNER.user_id, 'Shin'), user(TARUN, 'Tarun')] });
    views = new ReportSavedViewService(db as never);
    schedules = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('Create a Schedule lists the 5 schedulable forms and offers the ECR text file', async () => {
    const options = schedules.options(pf);
    expect(options.reports).toHaveLength(5);
    expect(options.formats.map((f) => f.value)).toEqual(['xlsx', 'pdf', 'txt']);
    const schedule = await schedules.create(pf, OWNER, {
      report_type: T.ECR,
      name: 'ECR - Monthly',
      frequency: ReportScheduleFrequency.MONTHLY,
      day_of_month: 5,
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'ECR',
      format: 'txt',
      filters: { ...MONTH, ecr_file_type: 'ECR_V2' },
    } as never);
    expect(schedule).toMatchObject({ report_type: T.ECR, format: 'txt' });
    await expect(
      schedules.create(pf, OWNER, {
        report_type: T.SUMMARY,
        name: 'Summary',
        frequency: ReportScheduleFrequency.DAILY,
        run_time: '09:00',
        time_zone: 'Asia/Kolkata',
        recipient_user_ids: [TARUN],
        email_subject: 'PF',
        format: 'txt',
        filters: MONTH,
      } as never),
    ).rejects.toThrow('can be sent as: xlsx, pdf');
  });

  it('saves a view, renames it and sets it as default', async () => {
    const view = await views.create(pf, OWNER, {
      report_type: T.REMITTANCE,
      name: 'Remittance',
      filters: MONTH,
      columns: ['employee_number', 'employee_epf_share', 'employer_epf_share'],
    });
    const renamed = await views.update(pf, OWNER, view.report_saved_view_id, {
      name: 'Remittance Apr',
      is_default: true,
    });
    expect(renamed).toMatchObject({ name: 'Remittance Apr', is_default: true });
  });
});
