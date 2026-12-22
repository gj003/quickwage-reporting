/**
 * Payroll > Reports > Full and Final Settlement, on the payroll run report engine.
 *
 * One row per HRMS settlement review (`ff_settlement_review`) whose last
 * working day falls in the Date Range, with the employee's latest exit request
 * (`employee_exit_request`). Amounts come from the review snapshot: its lines
 * are CREDITs (paid to the employee) and DEBITs (recovered); the net is paid
 * when credits exceed debits, else recovered.
 */
import type { PayrollRunFilterKey } from '../payroll-run/dto/payroll-run-report.dto';
import type {
  PayrollRunReportDefinition,
  RunSourceContext,
  RunStaticColumn,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import {
  BUSINESS_UNIT,
  BY_EMPLOYEE,
  COST_CENTER,
  DEPARTMENT,
  EMPLOYEE,
  EMPLOYMENT_STATUS,
  JOB_TITLE,
  LOCATION,
  PAN,
  PAY_GROUP,
  SUB_DEPARTMENT,
  WORKER_TYPE,
  date,
  text,
} from '../payroll-run/payroll-run-report.definitions';
import type { ReportFormat } from '../report.types';
import { FullFinalSettlementReportType as T } from './dto/full-final-settlement-report.dto';

/** A numeric snapshot value, NULL when absent or not a number. */
const snapNumber = (expr: string) =>
  `(CASE WHEN jsonb_typeof(${expr}) = 'number' THEN (${expr})::text::numeric
    WHEN jsonb_typeof(${expr}) = 'string' AND (${expr} #>> '{}') ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${expr} #>> '{}')::numeric END)`;

/** Sum of the snapshot lines in one direction (CREDIT / DEBIT). */
const lineTotal = (direction: 'CREDIT' | 'DEBIT') =>
  `COALESCE((SELECT SUM(${snapNumber("ln -> 'amount'")}) FROM jsonb_array_elements(
    CASE WHEN jsonb_typeof(f.snapshot -> 'lines') = 'array' THEN f.snapshot -> 'lines' ELSE '[]'::jsonb END) ln
    WHERE UPPER(ln ->> 'direction') = '${direction}'), 0)`;

/** Leave encashment days: the `encash:<balance>` selections of every section. */
const ENCASHED_DAYS = `(SELECT SUM(${snapNumber("sel -> 'value'")})
  FROM jsonb_each(CASE WHEN jsonb_typeof(f.snapshot -> 'sections') = 'object' THEN f.snapshot -> 'sections' ELSE '{}'::jsonb END) s,
  jsonb_array_elements(CASE WHEN jsonb_typeof(s.value #> '{values,selections}') = 'array'
    THEN s.value #> '{values,selections}' ELSE '[]'::jsonb END) sel
  WHERE sel ->> 'key' LIKE 'encash:%')`;

const settlements = (ctx: RunSourceContext) => `SELECT f.employee_id AS user_id,
  r.pay_group_id::text AS pay_group_id, f.ff_settlement_review_id, f.code, f.status AS review_status,
  f.last_working_day, f.updated_at,
  ${snapNumber("f.snapshot #> '{base_calculation,attendance,payable_days}'")} AS pay_days,
  COALESCE(${snapNumber("f.snapshot #> '{sections,LEAVE,source,final_lop}'")},
    ${snapNumber("f.snapshot #> '{base_calculation,attendance,lop_days}'")}) AS lop_days,
  ${ENCASHED_DAYS} AS encashed_days,
  ${lineTotal('CREDIT')} AS credits, ${lineTotal('DEBIT')} AS debits,
  NULLIF(TRIM(f.snapshot ->> 'mode'), '') AS mode,
  CASE WHEN (f.snapshot ->> 'finalized_on') ~ '^\\d{4}-\\d{2}-\\d{2}' THEN LEFT(f.snapshot ->> 'finalized_on', 10)::date
    WHEN UPPER(f.status) = 'FINALIZED' THEN (f.updated_at AT TIME ZONE $2)::date END AS settled_on,
  x.initiation_reason, x.reason AS exit_reason, x.additional_notes, x.resignation_notice_date,
  x.ok_to_rehire, x.discussion_summary, x.status AS exit_status
FROM ff_settlement_review f
LEFT JOIN payroll_run r ON r.payroll_run_id = f.source_payroll_run_id
LEFT JOIN LATERAL (
  SELECT q.* FROM employee_exit_request q
  WHERE q.employee_id = f.employee_id AND q.deleted_at IS NULL
  ORDER BY (UPPER(q.status) IN ('APPROVED', 'EXITED')) DESC, q.updated_at DESC LIMIT 1
) x ON TRUE
WHERE f.company_id = $1::uuid AND f.deleted_at IS NULL
  AND f.last_working_day BETWEEN ${ctx.bind(ctx.filters.date_from)}::date AND ${ctx.bind(ctx.filters.date_to)}::date
  AND ${ctx.payGroupMatch('r.pay_group_id::text')}`;

const money = (key: string, label: string, sql: string): RunStaticColumn => ({
  key,
  label,
  kind: 'money',
  sql,
});
const days = (key: string, label: string, sql: string): RunStaticColumn => ({
  key,
  label,
  kind: 'number',
  sql,
});
const label = (expr: string) => `INITCAP(REPLACE(NULLIF(TRIM(${expr}), ''), '_', ' '))`;

const FILTERS: PayrollRunFilterKey[] = [
  'pay_group_ids',
  'date_range',
  'job_title_ids',
  'business_unit_ids',
  'department_ids',
  'location_ids',
  'cost_center_ids',
  'search',
  'column_filters',
];
const XLSX: ReportFormat[] = ['xlsx'];

const definitions: PayrollRunReportDefinition[] = [
  {
    output: 'view',
    formats: XLSX,
    type: T.EMPLOYEE_SETTLEMENT,
    title: 'Employee Full and Final Settlement Report',
    description:
      'View full and final settlement details of exited employees with pay days, LOP, leave encashment and the net amount paid or recovered.',
    filenameBase: 'employee-full-and-final-settlement-report',
    filters: FILTERS,
    requiredFilters: ['pay_group_ids', 'date_range'],
    financial: true,
    orderBy: `src.last_working_day, ${BY_EMPLOYEE}`,
    columns: [
      ...EMPLOYEE,
      date('date_of_joining', 'Date Of Joining', 'e.date_of_joining'),
      PAY_GROUP,
      EMPLOYMENT_STATUS,
      WORKER_TYPE,
      JOB_TITLE,
      DEPARTMENT,
      SUB_DEPARTMENT,
      LOCATION,
      BUSINESS_UNIT,
      COST_CENTER,
      PAN,
      text('uan_number', 'UAN Number', 'fin.uan'),
      text('pf_number', 'PF Number', 'fin.pf_number'),
      text('esi_number', 'ESI Number', 'fin.esi_number'),
      text(
        'exit_type',
        'Exit Type',
        `CASE UPPER(src.initiation_reason) WHEN 'EMPLOYEE_RESIGNATION' THEN 'Resignation'
          WHEN 'COMPANY_TERMINATION' THEN 'Termination' ELSE ${label('src.initiation_reason')} END`,
      ),
      text('exit_reason', 'Exit Reason', 'src.exit_reason'),
      text('exit_note', 'Exit Note', 'src.additional_notes'),
      date('exit_notice_date', 'Exit Notice Date', 'src.resignation_notice_date'),
      date('last_working_day', 'Last Working Day', 'src.last_working_day'),
      text(
        'ok_to_rehire',
        'Ok to Rehire',
        "CASE src.ok_to_rehire WHEN TRUE THEN 'Yes' WHEN FALSE THEN 'No' END",
      ),
      text('comments', 'Comments', 'src.discussion_summary'),
      days('pay_days', 'Pay Days', 'src.pay_days'),
      days('lop_days', 'LOP Days', 'src.lop_days'),
      days('leave_encashment_days', 'Leave Encashment Days', 'src.encashed_days'),
      money('net_amount', 'Net Amount', 'GREATEST(src.credits - src.debits, 0)'),
      money('net_recovery', 'Net Recovery', 'GREATEST(src.debits - src.credits, 0)'),
      text('exit_status', 'Exit Status', label('src.exit_status')),
      text('settlement_status', 'Settlement Status', label('src.review_status')),
      date('settlement_date', 'Settlement Date', 'src.settled_on'),
      text('pay_action', 'Pay Action', label('src.mode')),
      text('settlement_code', 'Settlement Code', 'src.code', { hidden: true }),
    ],
    source: (ctx) => settlements(ctx),
    totals: { net_amount: 'net_amount', net_recovery: 'net_recovery' },
  },
];

export const FULL_FINAL_SETTLEMENT_REPORT_DEFINITIONS: ReadonlyMap<
  string,
  PayrollRunReportDefinition
> = new Map(definitions.map((definition) => [definition.type, definition]));
