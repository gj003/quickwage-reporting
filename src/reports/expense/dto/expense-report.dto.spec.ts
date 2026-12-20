import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DECORATORS } from '@nestjs/swagger';
import { EXPENSE_REPORT_DEFINITIONS } from '../expense-report.definitions';
import {
  AdvanceRequestRowDTO,
  AdvanceSettlementRowDTO,
  CostCenterWiseExpenseRowDTO,
  ExpenseCategorySummaryRowDTO,
  ExpenseClaimBreakupRowDTO,
  ExpenseClaimPaidOutsidePayrollRowDTO,
  ExpenseClaimRowDTO,
  ExpenseClaimYetToBePaidRowDTO,
  ExpenseReportRequestDTO,
  ExpenseReportType,
  ProjectWiseExpenseRowDTO,
  TravelDeskBookingHistoryRowDTO,
} from './expense-report.dto';
import {
  CreateReportExportDTO,
  ReportExportJobListRequestDTO,
} from '../../platform/dto/report-export-job.dto';
import {
  CreateReportSavedViewDTO,
  UpdateReportSavedViewDTO,
} from '../../platform/dto/report-saved-view.dto';
import {
  CreateReportScheduleDTO,
  UpdateReportScheduleDTO,
} from '../../platform/dto/report-schedule.dto';

const ROW_DTOS: Record<ExpenseReportType, new () => object> = {
  [ExpenseReportType.TRAVEL_DESK_BOOKING_HISTORY]: TravelDeskBookingHistoryRowDTO,
  [ExpenseReportType.ADVANCE_REQUESTS]: AdvanceRequestRowDTO,
  [ExpenseReportType.ADVANCE_SETTLEMENTS]: AdvanceSettlementRowDTO,
  [ExpenseReportType.COST_CENTER_WISE_EXPENSES]: CostCenterWiseExpenseRowDTO,
  [ExpenseReportType.EXPENSE_CATEGORY_SUMMARY]: ExpenseCategorySummaryRowDTO,
  [ExpenseReportType.EXPENSE_CLAIMS]: ExpenseClaimRowDTO,
  [ExpenseReportType.EXPENSE_CLAIM_BREAKUP]: ExpenseClaimBreakupRowDTO,
  [ExpenseReportType.EXPENSE_CLAIMS_PAID_OUTSIDE_PAYROLL]: ExpenseClaimPaidOutsidePayrollRowDTO,
  [ExpenseReportType.EXPENSE_CLAIMS_YET_TO_BE_PAID_OUTSIDE_PAYROLL]: ExpenseClaimYetToBePaidRowDTO,
  [ExpenseReportType.PROJECT_WISE_EXPENSES]: ProjectWiseExpenseRowDTO,
};

const swaggerKeys = (dto: new () => object): string[] =>
  (
    (Reflect.getMetadata(DECORATORS.API_MODEL_PROPERTIES_ARRAY, dto.prototype) as string[]) ?? []
  ).map((key) => key.replace(/^:/, ''));

async function errorsFor<T extends object>(cls: new () => T, plain: Record<string, unknown>) {
  const errors = await validate(plainToInstance(cls, plain) as object, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((error) => error.property).sort();
}

describe('expense report response contracts', () => {
  it.each(Object.values(ExpenseReportType))('%s rows match the documented DTO', (type) => {
    const definition = EXPENSE_REPORT_DEFINITIONS.get(type)!;
    const documented = [...new Set(swaggerKeys(ROW_DTOS[type]))].sort();
    expect(definition.columns.map((column) => column.key).sort()).toEqual(documented);
  });
});

describe('ExpenseReportRequestDTO validation', () => {
  it('accepts a full valid filter set with pagination', async () => {
    expect(
      await errorsFor(ExpenseReportRequestDTO, {
        page: '2',
        limit: '25',
        from_date: '2026-12-01',
        to_date: '2026-12-19',
        status: 'WAITING_FOR_APPROVAL,PAID',
        payment_mode: 'NONE,OUTSIDE_PAYROLL',
        currency: 'INR,kwd',
        project_ids: '66666666-6666-4666-8666-666666666666',
        cost_center_ids: '7,CC-9',
        business_unit_ids: '1,2',
        department_ids: '3',
        location_ids: '2',
        legal_entity_ids: '77777777-7777-4777-8777-777777777777',
        search: 'shin',
      }),
    ).toEqual([]);
  });

  it('rejects malformed values', async () => {
    expect(
      await errorsFor(ExpenseReportRequestDTO, {
        from_date: '2026-13-01',
        status: 'PAID,UNKNOWN',
        payment_mode: 'CASH',
        currency: 'RUPEE',
        project_ids: 'not-a-uuid',
        cost_center_ids: '7; DROP',
        business_unit_ids: '1,a',
        legal_entity_ids: '1',
        search: 'x'.repeat(101),
        page: '0',
      }),
    ).toEqual([
      'business_unit_ids',
      'cost_center_ids',
      'currency',
      'from_date',
      'legal_entity_ids',
      'page',
      'payment_mode',
      'project_ids',
      'search',
      'status',
    ]);
  });

  it('rejects to_date before from_date and unknown parameters such as company_id', async () => {
    expect(
      await errorsFor(ExpenseReportRequestDTO, {
        from_date: '2026-12-19',
        to_date: '2026-12-01',
        company_id: '22222222-2222-4222-8222-222222222222',
      }),
    ).toEqual(['company_id', 'to_date']);
  });
});

describe('export DTO validation', () => {
  it('requires a pdf or xlsx format', async () => {
    expect(await errorsFor(CreateReportExportDTO, { format: 'xlsx' })).toEqual([]);
    expect(await errorsFor(CreateReportExportDTO, { format: 'csv' })).toEqual(['format']);
    expect(await errorsFor(CreateReportExportDTO, {})).toEqual(['format']);
  });

  it('validates export list filters', async () => {
    expect(
      await errorsFor(ReportExportJobListRequestDTO, {
        status: 'COMPLETED',
        report_type: 'expense-claims',
        format: 'pdf',
      }),
    ).toEqual([]);
    expect(
      await errorsFor(ReportExportJobListRequestDTO, {
        status: 'DONE',
        report_type: 'x'.repeat(81),
        format: 'csv',
      }),
    ).toEqual(['format', 'report_type', 'status']);
  });
});

describe('saved view and schedule DTO validation', () => {
  const schedule = {
    report_type: 'expense-claims',
    name: 'Expense Claim Report - Daily',
    frequency: 'DAILY',
    run_time: '00:00',
    time_zone: 'Asia/Kolkata',
    recipient_user_ids: ['aaaaaaaa-1111-4111-8111-111111111111'],
    email_subject: 'Email report scheduled',
  };

  it('accepts a valid view and rejects bad names, filters and columns', async () => {
    const view = {
      report_type: 'expense-claims',
      name: 'Test Travel desk report',
      filters: { status: 'PAID', department_ids: '3' },
      columns: ['claim_number'],
      is_default: true,
    };
    expect(await errorsFor(CreateReportSavedViewDTO, view)).toEqual([]);
    expect(
      await errorsFor(CreateReportSavedViewDTO, {
        ...view,
        name: '   ',
        filters: { status: 'NOPE' },
        columns: ['Claim Number'],
        company_id: 'x',
      }),
    ).toEqual(['columns', 'company_id', 'name']);
    expect(await errorsFor(UpdateReportSavedViewDTO, { name: 'Renamed' })).toEqual([]);
    expect(await errorsFor(UpdateReportSavedViewDTO, { report_type: 'expense-claims' })).toEqual([
      'report_type',
    ]);
  });

  it('accepts a valid schedule and enforces the panel rules', async () => {
    expect(await errorsFor(CreateReportScheduleDTO, schedule)).toEqual([]);
    expect(
      await errorsFor(CreateReportScheduleDTO, {
        ...schedule,
        run_time: '24:00',
        time_zone: 'Mars/Base',
        recipient_user_ids: [],
        email_subject: 'x'.repeat(51),
        email_note: 'x'.repeat(251),
        format: 'csv',
      }),
    ).toEqual([
      'email_note',
      'email_subject',
      'format',
      'recipient_user_ids',
      'run_time',
      'time_zone',
    ]);
    expect(await errorsFor(CreateReportScheduleDTO, { ...schedule, frequency: 'WEEKLY' })).toEqual([
      'day_of_week',
    ]);
    expect(
      await errorsFor(CreateReportScheduleDTO, {
        ...schedule,
        frequency: 'MONTHLY',
        day_of_month: 32,
      }),
    ).toEqual(['day_of_month']);
    expect(await errorsFor(UpdateReportScheduleDTO, { status: 'PAUSED' })).toEqual([]);
    expect(await errorsFor(UpdateReportScheduleDTO, { status: 'STOPPED' })).toEqual(['status']);
  });
});
