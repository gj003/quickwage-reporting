/**
 * The nine helpdesk reports (Org > Helpdesk > Reports). Each definition is
 * static SQL over the `tk` CTE built in helpdesk-report.query.ts; every
 * filter value is bound by the query builder.
 */
import { NotFoundException } from '@nestjs/common';
import { HelpdeskReportType, type HelpdeskReportFilterKey } from './dto/helpdesk-report.dto';
import type {
  HelpdeskReportColumn,
  HelpdeskReportDefinition,
} from './dto/helpdesk-report-definition.dto';

export const NOT_AVAILABLE = 'Not Available';

/** Minutes between two timestamps. */
const minutes = (to: string, from: string) => `(EXTRACT(EPOCH FROM (${to}) - (${from})) / 60)`;

const IS_CLOSED = `tk.status_bucket = 'CLOSED'`;
/** When the ticket was resolved, or now while it is still open. */
const RESOLVED_OR_NOW = `COALESCE(CASE WHEN ${IS_CLOSED} THEN COALESCE(tk.resolved_at, tk.closed_at) END, now())`;
const RESPONDED_OR_NOW = 'COALESCE(tk.first_responded_at, now())';
const FIRST_RESPONSE_MISSED = `tk.first_response_due_at < ${RESPONDED_OR_NOW}`;
const RESOLUTION_MISSED = `tk.due_at < ${RESOLVED_OR_NOW}`;

// --- Ticket-level columns ----------------------------------------------------

const col = (
  key: string,
  label: string,
  kind: HelpdeskReportColumn['kind'],
  sql: string,
  extra: Partial<HelpdeskReportColumn> = {},
): HelpdeskReportColumn => ({ key, label, kind, sql, ...extra });

const TICKET_NUMBER = col('ticket_number', 'Ticket Number', 'text', 'tk.ticket_code');
const TITLE = col('title', 'Title', 'text', 'tk.subject');
const TICKET_CATEGORY = col('ticket_category', 'Ticket Category', 'text', 'tk.category_label');
const EMPLOYEE_NUMBER = col('employee_number', 'Employee Number', 'text', 'tk.raiser_number');
const RAISED_BY = col('ticket_raised_by', 'Ticket Raised By', 'text', 'tk.raiser_name');
const RAISED_BY_JOB_TITLE = col(
  'ticket_raised_by_job_title',
  'Ticket Raised By Job Title',
  'text',
  'tk.raiser_job_title',
  { detailOf: 'ticket_raised_by' },
);
const RAISED_ON = col('raised_on', 'Raised On', 'date', 'tk.created_at');
const PRIORITY = col('priority', 'Priority', 'priority', 'tk.priority_bucket');
const ASSIGNED_TO = col('assigned_to', 'Assigned To', 'text', 'tk.assignee_name', {
  fallback: 'Unassigned',
});
const ESCALATION_REASON = col(
  'escalation_reason',
  'Escalation Reason',
  'text',
  `CASE WHEN ${FIRST_RESPONSE_MISSED} THEN 'First response time exceeded'
     WHEN ${RESOLUTION_MISSED} THEN 'Resolution time exceeded'
     ELSE 'Not Escalated' END`,
);
const EXPECTED_FIRST_RESPONSE = col(
  'expected_first_response_time',
  'Expected First Response Time',
  'duration',
  minutes('tk.first_response_due_at', 'tk.created_at'),
);
const ACTUAL_FIRST_RESPONSE = col(
  'actual_first_response_time',
  'Actual First Response Time',
  'duration',
  minutes('tk.first_responded_at', 'tk.created_at'),
);
const TIME_SINCE_ESCALATION_MFRT = col(
  'time_since_escalation_mfrt',
  'Time Since Escalation (MFRT)',
  'duration',
  `CASE WHEN ${FIRST_RESPONSE_MISSED} THEN ${minutes(RESPONDED_OR_NOW, 'tk.first_response_due_at')} END`,
);
const EXPECTED_RESOLUTION = col(
  'expected_resolution_time',
  'Expected Resolution Time',
  'duration',
  minutes('tk.due_at', 'tk.created_at'),
);
const ACTUAL_RESOLUTION = col(
  'actual_resolution_time',
  'Actual Resolution Time',
  'duration',
  `CASE WHEN ${IS_CLOSED} THEN COALESCE(tk.resolution_minutes::numeric, ${minutes(
    'COALESCE(tk.resolved_at, tk.closed_at)',
    'tk.created_at',
  )}) END`,
);
const TIME_SINCE_ESCALATION_MRT = col(
  'time_since_escalation_mrt',
  'Time Since Escalation (MRT)',
  'duration',
  `CASE WHEN ${RESOLUTION_MISSED} THEN ${minutes(RESOLVED_OR_NOW, 'tk.due_at')} END`,
);
const TICKET_STATUS = col('ticket_status', 'Ticket Status', 'status', 'tk.status_bucket');
const ON_HOLD_FOR = col(
  'on_hold_for',
  'On Hold For',
  'duration',
  `CASE WHEN tk.status_bucket = 'ON_HOLD' THEN ${minutes('now()', 'tk.updated_at')} END`,
);
const ON_HOLD_REASON = col(
  'on_hold_reason',
  'On Hold Reason',
  'text',
  `CASE WHEN tk.status_bucket = 'ON_HOLD' THEN tk.on_hold_reason END`,
);
const LAST_UPDATED = col('last_updated', 'Last Updated', 'date', 'tk.updated_at');
const CLOSED_ON = col(
  'closed_on',
  'Closed On',
  'date',
  `CASE WHEN ${IS_CLOSED} THEN COALESCE(tk.closed_at, tk.resolved_at) END`,
);
/** HRMS does not record who closed a ticket yet. */
const CLOSED_BY = col('closed_by', 'Closed By', 'text', 'NULL::text', {
  fallback: NOT_AVAILABLE,
});
const CLOSING_REASON = col('closing_reason', 'Closing Reason', 'text', 'tk.closing_reason', {
  fallback: NOT_AVAILABLE,
});
const CSAT_SCORE = col('csat_score', 'CSAT Score', 'number', 'tk.csat_score');
const CSAT_RESPONSE = col('csat_response', 'CSAT Response', 'csat', 'tk.csat_score');

// --- Summary columns -----------------------------------------------------------

const CATEGORY_NAME = col('category_name', 'Category Name', 'text', 'tk.category_name');

const STATUS_BUCKETS = [
  ['OPEN', 'open', 'Open'],
  ['IN_PROGRESS', 'in_progress', 'In Progress'],
  ['ON_HOLD', 'on_hold', 'On Hold'],
  ['CLOSED', 'closed', 'Closed'],
] as const;
const PRIORITY_BUCKETS = [
  ['HIGH', 'high_priority', 'High Priority'],
  ['MEDIUM', 'medium_priority', 'Medium Priority'],
  ['LOW', 'low_priority', 'Low Priority'],
  ['NA', 'no_priority', 'No Priority'],
] as const;

/** Open/In Progress/On Hold/Closed × High/Medium/Low/No Priority, then Total Ticket. */
const STATUS_PRIORITY_COUNTS: HelpdeskReportColumn[] = [
  ...STATUS_BUCKETS.flatMap(([status, statusKey, statusLabel]) =>
    PRIORITY_BUCKETS.map(([priority, priorityKey, priorityLabel]) =>
      col(
        `${statusKey}_${priorityKey}`,
        `${statusLabel} / ${priorityLabel}`,
        'count',
        `COUNT(*) FILTER (WHERE tk.status_bucket = '${status}' AND tk.priority_bucket = '${priority}')`,
      ),
    ),
  ),
  col('total_ticket', 'Total Ticket', 'count', 'COUNT(*)'),
];

const CATEGORY_GROUP = 'tk.category_key, tk.category_name';
const CATEGORY_ORDER = 'tk.category_name, tk.category_key';

const DATE_FILTERS: HelpdeskReportFilterKey[] = ['date_preset', 'date_range'];

const DEFINITIONS: HelpdeskReportDefinition[] = [
  {
    type: HelpdeskReportType.ALL_TICKETS,
    title: 'All Tickets',
    description: 'All the tickets raised in the selected period, with their SLA and status.',
    filenameBase: 'All_Tickets',
    filters: [...DATE_FILTERS, 'status', 'category_ids', 'priority', 'search'],
    dateFilterLabel: 'Raised On',
    dateColumn: 't.created_at',
    columns: [
      TICKET_NUMBER,
      TITLE,
      TICKET_CATEGORY,
      EMPLOYEE_NUMBER,
      RAISED_BY,
      RAISED_BY_JOB_TITLE,
      RAISED_ON,
      PRIORITY,
      ASSIGNED_TO,
      ESCALATION_REASON,
      EXPECTED_FIRST_RESPONSE,
      ACTUAL_FIRST_RESPONSE,
      TIME_SINCE_ESCALATION_MFRT,
      EXPECTED_RESOLUTION,
      ACTUAL_RESOLUTION,
      TIME_SINCE_ESCALATION_MRT,
      TICKET_STATUS,
      ON_HOLD_FOR,
      ON_HOLD_REASON,
      LAST_UPDATED,
      CLOSED_ON,
      CLOSED_BY,
    ],
    orderBy: 'tk.created_at DESC, tk.id',
  },
  {
    type: HelpdeskReportType.ARCHIVED_TICKETS,
    title: 'Archived Tickets',
    description:
      'Tickets closed more than 2 years ago, across all categories. Available as a download only.',
    filenameBase: 'Archived_Tickets',
    filters: ['date_range', 'search'],
    dateFilterLabel: 'Closed On',
    dateColumn: 'COALESCE(t.closed_at, t.resolved_at)',
    columns: [
      TICKET_NUMBER,
      TITLE,
      TICKET_CATEGORY,
      EMPLOYEE_NUMBER,
      RAISED_BY,
      RAISED_ON,
      PRIORITY,
      ASSIGNED_TO,
      CLOSING_REASON,
      ACTUAL_FIRST_RESPONSE,
      ACTUAL_RESOLUTION,
      CLOSED_ON,
      CLOSED_BY,
      CSAT_SCORE,
      CSAT_RESPONSE,
    ],
    where: [IS_CLOSED],
    orderBy: 'COALESCE(tk.closed_at, tk.resolved_at) DESC, tk.id',
    exportOnly: true,
    closedAtLeastYearsAgo: 2,
    schedulable: false,
  },
  {
    type: HelpdeskReportType.AVERAGE_FIRST_RESPONSE_TIME_BY_CATEGORY,
    title: 'Average First Response Time by Category',
    description:
      'Average time taken to first respond to tickets of each category, for tickets raised in the selected period.',
    filenameBase: 'Average_First_Response_Time_by_Category',
    filters: [...DATE_FILTERS],
    dateFilterLabel: 'Raised On',
    dateColumn: 't.created_at',
    columns: [
      CATEGORY_NAME,
      col(
        'average_first_response_time',
        'Average First Response Time',
        'duration',
        `AVG(${minutes('tk.first_responded_at', 'tk.created_at')})`,
      ),
    ],
    where: ['tk.first_responded_at IS NOT NULL'],
    groupBy: CATEGORY_GROUP,
    orderBy: CATEGORY_ORDER,
  },
  {
    type: HelpdeskReportType.AVERAGE_RESOLUTION_TIME_BY_CATEGORY,
    title: 'Average Resolution Time by Category',
    description:
      'Average time taken to resolve tickets of each category, for tickets resolved in the selected period.',
    filenameBase: 'Average_Resolution_Time_by_Category',
    filters: [...DATE_FILTERS],
    dateFilterLabel: 'Resolved On',
    dateColumn: 'COALESCE(t.resolved_at, t.closed_at)',
    columns: [
      CATEGORY_NAME,
      col(
        'average_resolution_time',
        'Average Resolution Time',
        'duration',
        `AVG(COALESCE(tk.resolution_minutes::numeric, ${minutes(
          'COALESCE(tk.resolved_at, tk.closed_at)',
          'tk.created_at',
        )}))`,
      ),
    ],
    where: [IS_CLOSED],
    groupBy: CATEGORY_GROUP,
    orderBy: CATEGORY_ORDER,
  },
  {
    type: HelpdeskReportType.CLOSED_TICKETS,
    title: 'Closed Tickets',
    description: 'Tickets closed in the selected period, with closing reason and CSAT feedback.',
    filenameBase: 'Closed_Tickets',
    filters: [...DATE_FILTERS, 'category_ids', 'priority', 'closing_reason_ids', 'search'],
    dateFilterLabel: 'Closed On',
    dateColumn: 'COALESCE(t.closed_at, t.resolved_at)',
    columns: [
      TICKET_NUMBER,
      TITLE,
      CLOSING_REASON,
      EMPLOYEE_NUMBER,
      RAISED_BY,
      RAISED_BY_JOB_TITLE,
      RAISED_ON,
      PRIORITY,
      ASSIGNED_TO,
      ESCALATION_REASON,
      EXPECTED_FIRST_RESPONSE,
      ACTUAL_FIRST_RESPONSE,
      TIME_SINCE_ESCALATION_MFRT,
      EXPECTED_RESOLUTION,
      ACTUAL_RESOLUTION,
      TIME_SINCE_ESCALATION_MRT,
      CLOSED_ON,
      CLOSED_BY,
      CSAT_SCORE,
      CSAT_RESPONSE,
    ],
    where: [IS_CLOSED],
    orderBy: 'COALESCE(tk.closed_at, tk.resolved_at) DESC, tk.id',
  },
  {
    type: HelpdeskReportType.MONTHLY_TRENDS_OF_TICKETS_CREATED,
    title: 'Monthly Trends of Tickets Created',
    description: 'Number of tickets created each month, by priority.',
    filenameBase: 'Monthly_Trends_of_Tickets_Created',
    filters: [],
    dateFilterLabel: null,
    columns: [
      col('month', 'Month', 'text', "to_char(tk.created_month, 'FMMonth')"),
      col('year', 'Year', 'number', 'EXTRACT(YEAR FROM tk.created_month)::int'),
      ...PRIORITY_BUCKETS.map(([priority, , label]) =>
        col(
          `total_${label.toLowerCase().replace(/ /g, '_')}_tickets_created`,
          `Total ${label} Tickets Created`,
          'count',
          `COUNT(*) FILTER (WHERE tk.priority_bucket = '${priority}')`,
        ),
      ),
    ],
    groupBy: 'tk.created_month',
    orderBy: 'tk.created_month DESC',
  },
  {
    type: HelpdeskReportType.ON_HOLD_STATS_BY_CATEGORY,
    title: 'Average On Hold Time of Ticket by Category',
    description:
      'Average time tickets of each category have been on hold, for tickets raised in the selected period.',
    filenameBase: 'On_Hold_Stats_by_Category',
    filters: [...DATE_FILTERS],
    dateFilterLabel: 'Raised On',
    dateColumn: 't.created_at',
    columns: [
      CATEGORY_NAME,
      col(
        'average_on_hold_time',
        'Average On Hold Time',
        'duration',
        `AVG(${minutes('now()', 'tk.updated_at')})`,
      ),
      col('total_tickets_on_hold', 'Total Tickets On Hold', 'count', 'COUNT(*)'),
    ],
    where: [`tk.status_bucket = 'ON_HOLD'`],
    groupBy: CATEGORY_GROUP,
    orderBy: CATEGORY_ORDER,
  },
  {
    type: HelpdeskReportType.TICKET_AGGREGATES_BY_ASSIGNEE,
    title: 'Ticket Aggregates by Assignee',
    description: 'Number of tickets assigned to each assignee, by status and priority.',
    filenameBase: 'Ticket_Aggregates_by_Assignee',
    filters: [],
    dateFilterLabel: null,
    columns: [
      col('assignee_employee_number', 'Assignee Employee Number', 'text', 'tk.assignee_number'),
      col('assignee_name', 'Assignee Name', 'text', 'tk.assignee_name', { fallback: 'Unassigned' }),
      col('assignee_job_title', 'Assignee Job Title', 'text', 'tk.assignee_job_title'),
      ...STATUS_PRIORITY_COUNTS,
    ],
    groupBy: 'tk.assignee_key, tk.assignee_number, tk.assignee_name, tk.assignee_job_title',
    orderBy: 'tk.assignee_name NULLS LAST, tk.assignee_key',
  },
  {
    type: HelpdeskReportType.TICKET_AGGREGATES_BY_CATEGORY,
    title: 'Ticket Aggregates by Category',
    description: 'Number of tickets in each category, by status and priority.',
    filenameBase: 'Ticket_Aggregates_by_Category',
    filters: [],
    dateFilterLabel: null,
    columns: [CATEGORY_NAME, ...STATUS_PRIORITY_COUNTS],
    groupBy: CATEGORY_GROUP,
    orderBy: CATEGORY_ORDER,
  },
];

export const HELPDESK_REPORT_DEFINITIONS: ReadonlyMap<
  HelpdeskReportType,
  HelpdeskReportDefinition
> = new Map(DEFINITIONS.map((definition) => [definition.type, definition]));

export function getHelpdeskReportDefinition(type: HelpdeskReportType): HelpdeskReportDefinition {
  const definition = HELPDESK_REPORT_DEFINITIONS.get(type);
  if (!definition) throw new NotFoundException(`Unknown helpdesk report "${type}".`);
  return definition;
}
