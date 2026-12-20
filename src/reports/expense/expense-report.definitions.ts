/**
 * The ten expense & advance reports (as listed under Org > Expenses > Reports).
 * Each definition is static SQL with no user input; all filter values are
 * bound by the query builder. `$1` is always the requester's company id.
 */
import {
  ExpenseReportStatus,
  ExpenseReportType,
  type ExpenseReportFilterKey,
} from './dto/expense-report.dto';
import type {
  ExpenseReportColumn,
  ExpenseReportDefinition,
} from './dto/expense-report-definition.dto';

export const NOT_AVAILABLE = 'Not Available';

const ORG_FILTERS: ExpenseReportFilterKey[] = [
  'business_unit_ids',
  'department_ids',
  'location_ids',
  'legal_entity_ids',
  'search',
];

/** Employee, job and org joins; `companySql` ties the employee to the row's company. */
function employeeJoins(employeeIdSql: string, companySql: string): string {
  return `JOIN "user" u ON u.user_id = ${employeeIdSql} AND u.company_id = ${companySql}
LEFT JOIN job_details j ON j.user_id = u.user_id AND j.deleted_at IS NULL
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
LEFT JOIN departments d ON d.id = j.department_id
LEFT JOIN business_units bu ON bu.id = j.business_unit_id
LEFT JOIN hrms_address loc ON loc.id = j.work_location_id`;
}

const personName = (alias: string) =>
  `NULLIF(TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

const EMPLOYEE_COLUMNS: ExpenseReportColumn[] = [
  { key: 'employee_number', label: 'Employee Number', kind: 'text', sql: 'u.emp_id' },
  { key: 'employee_name', label: 'Employee Name', kind: 'text', sql: personName('ui') },
  {
    key: 'business_unit',
    label: 'Business Unit',
    kind: 'text',
    sql: 'bu.name',
    fallback: NOT_AVAILABLE,
  },
  { key: 'department', label: 'Department', kind: 'text', sql: 'd.name', fallback: NOT_AVAILABLE },
  {
    key: 'location',
    label: 'Location',
    kind: 'text',
    sql: "COALESCE(NULLIF(loc.title, ''), loc.city)",
    fallback: NOT_AVAILABLE,
  },
];

// --- Claim building blocks ---------------------------------------------------

/*
 * HRMS has no index on the claim/item/advance/travel id columns of the log,
 * payment, custom-field, receipt, destination and approval tables. A per-row
 * LATERAL lookup would scan the whole table once per report row (quadratic),
 * so each join below reads the company's rows once (GROUP BY / DISTINCT ON)
 * and is hash-joined. `$1` is the company id in every expense query.
 */

/** First time the claim left DRAFT; falls back to its creation time. */
const CLAIM_SUBMITTED_JOIN = `LEFT JOIN (
  SELECT sl.expense_claim_id, MIN(sl.created_at) AS submitted_at
  FROM expense_claim_status_logs sl
  WHERE sl.company_id = $1 AND sl.from_status = 'DRAFT' AND sl.deleted_at IS NULL
  GROUP BY sl.expense_claim_id
) sub ON sub.expense_claim_id = c.expense_claim_id`;
const CLAIM_SUBMITTED_ON = 'COALESCE(sub.submitted_at, c.created_at)';

/** Latest approver action on the claim. */
const CLAIM_LAST_ACTION_JOIN = `LEFT JOIN (
  SELECT DISTINCT ON (al.expense_claim_id)
    al.expense_claim_id, al.approver_user_id, al.created_at, al.remarks
  FROM expense_claim_approval_logs al
  WHERE al.company_id = $1 AND al.deleted_at IS NULL
  ORDER BY al.expense_claim_id, al.created_at DESC
) act ON act.expense_claim_id = c.expense_claim_id
LEFT JOIN user_info aui ON aui.user_id = COALESCE(act.approver_user_id, c.action_taken_by)
  AND aui.deleted_at IS NULL`;

/** The claim's payment record (one per claim in HRMS; latest wins if more). */
const CLAIM_PAYMENT_JOIN = `LEFT JOIN (
  SELECT DISTINCT ON (p.expense_claim_id)
    p.expense_claim_id, p.payment_status, p.payment_mode, p.payment_date, p.payment_note
  FROM expense_claim_payments p
  WHERE p.company_id = $1 AND p.deleted_at IS NULL
  ORDER BY p.expense_claim_id, p.updated_at DESC
) pay ON pay.expense_claim_id = c.expense_claim_id`;

const CLAIM_STATUS_CODES: Partial<Record<ExpenseReportStatus, readonly string[]>> = {
  [ExpenseReportStatus.WAITING_FOR_APPROVAL]: ['SUBMITTED'],
  [ExpenseReportStatus.IN_APPROVAL]: ['IN_APPROVAL'],
  [ExpenseReportStatus.APPROVED]: ['APPROVED'],
  [ExpenseReportStatus.REJECTED]: ['REJECTED'],
  [ExpenseReportStatus.PAID]: ['PAID'],
  [ExpenseReportStatus.SETTLED]: ['SETTLED'],
};

const CLAIM_SEARCH = ['c.expense_claim_code', 'c.claim_title'];

const actionColumns = (prefix = ''): ExpenseReportColumn[] => [
  {
    key: `${prefix}action_taken_by`,
    label: prefix ? 'Claim Action Taken By' : 'Action Taken By',
    kind: 'text',
    sql: personName('aui'),
  },
  {
    key: `${prefix}action_taken_on`,
    label: prefix ? 'Claim Action Taken On' : 'Action Taken On',
    kind: 'date',
    sql: 'act.created_at',
    timestamp: true,
  },
];

// --- Expense item building blocks ---------------------------------------------

const ITEM_FROM = `FROM expense_claim_items i
JOIN expense_claims c ON c.expense_claim_id = i.expense_claim_id AND c.company_id = i.company_id
  AND c.deleted_at IS NULL
${employeeJoins('c.employee_id', 'c.company_id')}
LEFT JOIN expense_categories cat ON cat.expense_category_id = i.expense_category_id`;

/** Item custom fields as a JSON object keyed by normalised field name. */
const ITEM_CUSTOM_FIELDS_JOIN = `LEFT JOIN (
  SELECT cf.expense_claim_item_id, jsonb_object_agg(
    lower(trim(BOTH '_' FROM regexp_replace(cf.field_name, '[^A-Za-z0-9]+', '_', 'g'))),
    cf.field_value
  ) AS fields
  FROM expense_claim_custom_field_values cf
  WHERE cf.company_id = $1 AND cf.deleted_at IS NULL
    AND NULLIF(TRIM(cf.field_value), '') IS NOT NULL
  GROUP BY cf.expense_claim_item_id
) cfv ON cfv.expense_claim_item_id = i.expense_claim_item_id`;

const ITEM_WHERE = ['i.company_id = $1', 'i.deleted_at IS NULL', "c.status <> 'DRAFT'"];
const ITEM_SEARCH = [...CLAIM_SEARCH, 'i.expense_title'];
const ITEM_ORDER = 'u.emp_id ASC, i.expense_date DESC, i.expense_claim_item_id ASC';

/** Custom field names (normalised) that carry each item detail. */
export const CUSTOM_FIELD_ALIASES = {
  billing_number: [
    'billing_number',
    'bill_number',
    'bill_no',
    'invoice_number',
    'invoice_no',
    'receipt_number',
  ],
  merchant_name: ['merchant_name', 'merchant', 'vendor_name', 'vendor'],
  distance_km: ['distance_km', 'distance', 'distance_in_km', 'kms'],
  rate_per_km: ['rate_per_km', 'rate_km', 'rate'],
  accommodation_place: ['accommodation_place', 'accommodation', 'hotel_name', 'hotel'],
  trip_type: ['trip_type'],
  mode_of_travel: ['mode_of_travel', 'travel_mode', 'mode'],
  class_of_travel: ['class_of_travel', 'travel_class', 'class'],
  travel_from: ['travel_from', 'from_location', 'origin', 'source', 'from'],
  travel_to: ['travel_to', 'to_location', 'destination', 'to'],
  from_date: ['from_date', 'start_date', 'check_in_date', 'check_in', 'departure_date'],
  to_date: ['to_date', 'end_date', 'check_out_date', 'check_out', 'return_date'],
  project: ['project_name', 'project'],
  project_code: ['project_code'],
} as const;

const custom = (
  key: keyof typeof CUSTOM_FIELD_ALIASES,
  label: string,
  kind: 'text' | 'date' = 'text',
): ExpenseReportColumn => ({ key, label, kind, customFields: CUSTOM_FIELD_ALIASES[key] });

const ITEM = {
  claimNumber: {
    key: 'claim_number',
    label: 'Claim Number',
    kind: 'text',
    sql: 'c.expense_claim_code',
  },
  expenseTitle: {
    key: 'expense_title',
    label: 'Expense Title',
    kind: 'text',
    sql: 'i.expense_title',
  },
  dateOfExpense: {
    key: 'date_of_expense',
    label: 'Date of Expense',
    kind: 'date',
    sql: 'i.expense_date',
  },
  status: { key: 'status', label: 'Status', kind: 'status', sql: 'c.status' },
  category: {
    key: 'expense_category',
    label: 'Expense Category Name',
    kind: 'text',
    sql: 'cat.category_name',
    fallback: NOT_AVAILABLE,
  },
  code: { key: 'expense_code', label: 'Expense Code', kind: 'text', sql: 'cat.category_code' },
  submittedOn: {
    key: 'submitted_on',
    label: 'Submitted On',
    kind: 'date',
    sql: CLAIM_SUBMITTED_ON,
    timestamp: true,
  },
  amount: { key: 'amount_of_expense', label: 'Amount Of Expense', kind: 'money', sql: 'i.amount' },
  currency: {
    key: 'currency',
    label: 'Currency',
    kind: 'text',
    sql: 'i.currency',
    fileHidden: true,
  },
  comment: { key: 'comment', label: 'Comment', kind: 'text', sql: 'i.comment' },
} satisfies Record<string, ExpenseReportColumn>;

/** Billing number through amount and the travel details, in Keka's order. */
const itemDetailTail = (withTravelExtras: boolean): ExpenseReportColumn[] => [
  custom('billing_number', 'Billing Number'),
  custom('merchant_name', 'Merchant Name'),
  custom('distance_km', 'Distance (KM)'),
  custom('rate_per_km', 'Rate Per KM'),
  ITEM.amount,
  ITEM.currency,
  ITEM.comment,
  custom('accommodation_place', 'Accommodation Place'),
  ...(withTravelExtras
    ? [
        custom('trip_type', 'Trip Type'),
        custom('mode_of_travel', 'Mode of Travel'),
        custom('class_of_travel', 'Class of Travel'),
      ]
    : []),
  custom('travel_from', 'Travel From'),
  custom('travel_to', 'Travel To'),
  custom('from_date', 'From Date', 'date'),
  custom('to_date', 'To Date', 'date'),
];

// --- Advance building blocks ---------------------------------------------------

const ADVANCE_STATUS_CODES: Partial<Record<ExpenseReportStatus, readonly string[]>> = {
  [ExpenseReportStatus.WAITING_FOR_APPROVAL]: ['PENDING_APPROVAL', 'SUBMITTED'],
  [ExpenseReportStatus.IN_APPROVAL]: ['IN_APPROVAL'],
  [ExpenseReportStatus.APPROVED]: ['APPROVED'],
  [ExpenseReportStatus.REJECTED]: ['REJECTED'],
  [ExpenseReportStatus.PAID]: ['PAID'],
  [ExpenseReportStatus.SETTLED]: ['SETTLED'],
  [ExpenseReportStatus.CANCELLED]: ['CANCELLED'],
};

const SETTLEMENT_STATUS_CODES: Partial<Record<ExpenseReportStatus, readonly string[]>> = {
  [ExpenseReportStatus.WAITING_FOR_APPROVAL]: ['PENDING', 'SUBMITTED'],
  [ExpenseReportStatus.IN_APPROVAL]: ['IN_APPROVAL'],
  [ExpenseReportStatus.APPROVED]: ['APPROVED'],
  [ExpenseReportStatus.REJECTED]: ['REJECTED'],
  [ExpenseReportStatus.PAID]: ['PAID'],
  [ExpenseReportStatus.SETTLED]: ['SETTLED'],
};

const notAvailable = (key: string, label: string): ExpenseReportColumn => ({
  key,
  label,
  kind: 'text',
  sql: 'NULL',
  fallback: NOT_AVAILABLE,
});

/** Travel requests have no company column: they belong to the raiser's company. */
const COMPANY_TRAVEL_REQUEST_IDS = `SELECT tr.employee_travel_request_id FROM employee_travel_requests tr
    JOIN "user" tu ON tu.user_id = tr.user_id WHERE tu.company_id = $1`;

/**
 * Latest status log of the advance. `extraCondition` (on `act`) can only drop
 * it: "latest log at or after X" is the latest log when that one is at or
 * after X, and none otherwise.
 */
const advanceLastActionJoin = (extraCondition = '') => `LEFT JOIN (
  SELECT DISTINCT ON (sl.expense_advance_request_id)
    sl.expense_advance_request_id, sl.action_by, sl.created_at, sl.note
  FROM expense_advance_status_logs sl
  WHERE sl.company_id = $1 AND sl.deleted_at IS NULL
  ORDER BY sl.expense_advance_request_id, sl.created_at DESC
) act ON act.expense_advance_request_id = a.expense_advance_request_id${extraCondition}
LEFT JOIN user_info aui ON aui.user_id = act.action_by AND aui.deleted_at IS NULL`;

// --- Definitions --------------------------------------------------------------

const definitions: ExpenseReportDefinition[] = [
  {
    type: ExpenseReportType.TRAVEL_DESK_BOOKING_HISTORY,
    title: 'Travel Desk Booking History Report',
    description: 'The booking requests that were handled in the past.',
    filenameBase: 'travel-desk-booking-history',
    filters: ['date_range', ...ORG_FILTERS],
    dateFilterLabel: 'Submitted On',
    columns: [
      ...EMPLOYEE_COLUMNS,
      {
        key: 'advance_request_details',
        label: 'Advance Request Details',
        kind: 'text',
        sql: 't.travel_title',
      },
      { key: 'booking_amount', label: 'Booking Amount', kind: 'number', sql: 't.estimated_budget' },
      {
        key: 'confirmed_bookings',
        label: 'Confirmed Bookings',
        kind: 'text',
        sql: "CONCAT(CASE WHEN t.status = 'APPROVED' THEN COALESCE(dest.total, 0) ELSE 0 END, '/', COALESCE(dest.total, 0))",
      },
      { key: 'status', label: 'Status', kind: 'status', sql: 't.status' },
      {
        key: 'last_action_taken_by',
        label: 'Last Action Taken By',
        kind: 'text',
        sql: personName('aui'),
      },
      {
        key: 'last_action_taken_on',
        label: 'Last Action Taken On',
        kind: 'date',
        sql: 'COALESCE(act.actioned_at, t.updated_at)',
        timestamp: true,
      },
    ],
    source: {
      from: `FROM employee_travel_requests t
${employeeJoins('t.user_id', '$1')}
LEFT JOIN (
  SELECT dst.employee_travel_request_id, COUNT(*)::int AS total
  FROM employee_travel_destinations dst
  WHERE dst.deleted_at IS NULL AND dst.employee_travel_request_id IN (${COMPANY_TRAVEL_REQUEST_IDS})
  GROUP BY dst.employee_travel_request_id
) dest ON dest.employee_travel_request_id = t.employee_travel_request_id
LEFT JOIN (
  SELECT DISTINCT ON (ap.employee_travel_request_id)
    ap.employee_travel_request_id, ap.approver_user_id, ap.actioned_at
  FROM employee_travel_approvals ap
  WHERE ap.deleted_at IS NULL AND ap.actioned_at IS NOT NULL
    AND ap.employee_travel_request_id IN (${COMPANY_TRAVEL_REQUEST_IDS})
  ORDER BY ap.employee_travel_request_id, ap.actioned_at DESC
) act ON act.employee_travel_request_id = t.employee_travel_request_id
LEFT JOIN user_info aui ON aui.user_id = act.approver_user_id AND aui.deleted_at IS NULL`,
      where: ['t.deleted_at IS NULL', "t.status IN ('APPROVED', 'REJECTED', 'CANCELLED')"],
      dateColumn: 't.created_at',
      dateColumnIsTimestamp: true,
      searchColumns: ['t.travel_title', 't.purpose_of_travel'],
      orderBy: 'u.emp_id ASC, t.created_at DESC, t.employee_travel_request_id ASC',
    },
  },
  {
    type: ExpenseReportType.ADVANCE_REQUESTS,
    title: 'Advance Request Report',
    description: 'The advance requests that were submitted in a given time range.',
    filenameBase: 'advance-requests',
    filters: ['date_range', 'status', 'payment_mode', ...ORG_FILTERS],
    dateFilterLabel: 'Submitted On',
    columns: [
      ...EMPLOYEE_COLUMNS,
      {
        key: 'claim_number',
        label: 'Claim Number',
        kind: 'text',
        sql: 'a.expense_advance_request_code',
      },
      notAvailable('advance_request_title', 'Advance Request Title'),
      { key: 'note_or_comment', label: 'Note or Comment', kind: 'text', sql: 'a.remarks' },
      { key: 'status', label: 'Status', kind: 'status', sql: 'a.status' },
      {
        key: 'submitted_on',
        label: 'Submitted On',
        kind: 'date',
        sql: 'a.created_at',
        timestamp: true,
      },
      notAvailable('advance_category', 'Advance Category'),
      notAvailable('expense_code', 'Expense Code'),
      notAvailable('project', 'Project'),
      notAvailable('cost_center', 'Cost Center'),
      {
        key: 'requested_amount',
        label: 'Requested Amount',
        kind: 'money',
        sql: 'a.requested_amount',
      },
      { key: 'currency', label: 'Currency', kind: 'text', sql: 'a.currency', fileHidden: true },
      notAvailable('accommodation_place', 'Accommodation Place'),
      notAvailable('travel_from', 'Travel From'),
      notAvailable('travel_to', 'Travel To'),
      { key: 'from_date', label: 'From Date', kind: 'date', sql: 'NULL' },
      { key: 'to_date', label: 'To Date', kind: 'date', sql: 'NULL' },
      { key: 'action_taken_by', label: 'Action Taken By', kind: 'text', sql: personName('aui') },
      {
        key: 'action_taken_on',
        label: 'Action Taken On',
        kind: 'date',
        sql: 'act.created_at',
        timestamp: true,
      },
      { key: 'reason', label: 'Reason', kind: 'text', sql: 'act.note' },
      { key: 'payment_mode', label: 'Payment Mode', kind: 'payment_mode', sql: 'a.payment_mode' },
      { key: 'pay_date', label: 'Pay Date', kind: 'date', sql: 'a.payment_date' },
      { key: 'payment_note', label: 'Payment Note', kind: 'text', sql: 'NULL' },
    ],
    source: {
      from: `FROM expense_advance_requests a
${employeeJoins('a.employee_id', 'a.company_id')}
${advanceLastActionJoin()}`,
      where: ['a.company_id = $1', 'a.deleted_at IS NULL'],
      dateColumn: 'a.created_at',
      dateColumnIsTimestamp: true,
      statusColumn: 'a.status',
      statusCodes: ADVANCE_STATUS_CODES,
      paymentModeColumn: 'a.payment_mode',
      searchColumns: ['a.expense_advance_request_code', 'a.remarks'],
      orderBy: 'u.emp_id ASC, a.created_at DESC, a.expense_advance_request_id ASC',
    },
  },
  {
    type: ExpenseReportType.ADVANCE_SETTLEMENTS,
    title: 'Advance Settlement Request Report',
    description: 'The advance settlement requests that were submitted in a given time range.',
    filenameBase: 'advance-settlements',
    filters: ['date_range', 'status', 'payment_mode', ...ORG_FILTERS],
    dateFilterLabel: 'Submitted On',
    columns: [
      ...EMPLOYEE_COLUMNS,
      {
        key: 'claim_number',
        label: 'Claim Number',
        kind: 'text',
        sql: 'a.expense_advance_request_code',
      },
      notAvailable('expense_claim_title', 'Expense Claim Title'),
      {
        key: 'submitted_on',
        label: 'Submitted On',
        kind: 'date',
        sql: 's.created_at',
        timestamp: true,
      },
      {
        key: 'requested_amount',
        label: 'Requested Amount',
        kind: 'money',
        sql: 'a.requested_amount',
      },
      { key: 'currency', label: 'Currency', kind: 'text', sql: 'a.currency', fileHidden: true },
      { key: 'paid_mode', label: 'Paid Mode', kind: 'payment_mode', sql: 'a.payment_mode' },
      { key: 'paid_on', label: 'Paid On', kind: 'date', sql: 'a.payment_date' },
      {
        key: 'amount_on_receipts',
        label: 'Amount On Receipts',
        kind: 'money',
        sql: 's.settled_amount',
      },
      {
        key: 'balance_amount',
        label: 'Balance Amount',
        kind: 'money',
        sql: '(a.requested_amount - s.settled_amount)',
      },
      { key: 'status', label: 'Status', kind: 'status', sql: 's.status' },
      {
        key: 'action_taken_by',
        label: 'Action Taken By',
        kind: 'text',
        sql: personName('aui'),
        fallback: NOT_AVAILABLE,
      },
      {
        key: 'action_taken_on',
        label: 'Action Taken On',
        kind: 'date',
        sql: 'act.created_at',
        timestamp: true,
      },
      { key: 'reason', label: 'Reason', kind: 'text', sql: 'act.note', fallback: NOT_AVAILABLE },
      { key: 'payment_mode', label: 'Payment Mode', kind: 'payment_mode', sql: 'NULL' },
      { key: 'pay_date', label: 'Pay Date', kind: 'date', sql: 'NULL' },
      { key: 'payment_note', label: 'Payment Note', kind: 'text', sql: 'NULL' },
    ],
    source: {
      from: `FROM expense_advance_settlements s
JOIN expense_advance_requests a ON a.expense_advance_request_id = s.expense_advance_request_id
  AND a.company_id = s.company_id AND a.deleted_at IS NULL
${employeeJoins('a.employee_id', 'a.company_id')}
${advanceLastActionJoin(' AND act.created_at >= s.created_at')}`,
      where: ['s.company_id = $1', 's.deleted_at IS NULL'],
      dateColumn: 's.created_at',
      dateColumnIsTimestamp: true,
      statusColumn: 's.status',
      statusCodes: SETTLEMENT_STATUS_CODES,
      paymentModeColumn: 'a.payment_mode',
      searchColumns: ['a.expense_advance_request_code', 'a.remarks'],
      orderBy: 'u.emp_id ASC, s.created_at DESC, s.expense_advance_settlement_id ASC',
    },
  },
  {
    type: ExpenseReportType.COST_CENTER_WISE_EXPENSES,
    title: 'Cost Center-wise Expenses Report',
    description: 'Expenses that are linked to cost centers in a given time range.',
    filenameBase: 'cost-center-wise-expenses',
    filters: ['date_range', 'status', 'cost_center_ids', ...ORG_FILTERS],
    dateFilterLabel: 'Submitted On',
    columns: [
      ...EMPLOYEE_COLUMNS,
      {
        key: 'cost_center',
        label: 'Cost Center',
        kind: 'text',
        sql: 'COALESCE(cc.name, i.cost_center_id)',
      },
      ITEM.claimNumber,
      ITEM.expenseTitle,
      ITEM.dateOfExpense,
      ITEM.status,
      ITEM.category,
      ITEM.code,
      ITEM.submittedOn,
      ...itemDetailTail(false),
    ],
    source: {
      from: `${ITEM_FROM}
LEFT JOIN cost_centers cc ON cc.id::text = i.cost_center_id AND cc.company_id = i.company_id
${CLAIM_SUBMITTED_JOIN}
${ITEM_CUSTOM_FIELDS_JOIN}`,
      where: [...ITEM_WHERE, "NULLIF(i.cost_center_id, '') IS NOT NULL"],
      dateColumn: CLAIM_SUBMITTED_ON,
      dateColumnIsTimestamp: true,
      statusColumn: 'c.status',
      statusCodes: CLAIM_STATUS_CODES,
      costCenterColumn: 'i.cost_center_id',
      searchColumns: [...ITEM_SEARCH, 'cc.name'],
      orderBy: ITEM_ORDER,
    },
  },
  {
    type: ExpenseReportType.EXPENSE_CATEGORY_SUMMARY,
    title: 'Expense Category Summary Report',
    description: 'Amount paid to employees for each expense category in the specified time range.',
    filenameBase: 'expense-category-summary',
    filters: ['date_range', 'currency', ...ORG_FILTERS],
    dateFilterLabel: 'Paid On Date',
    grouped: true,
    columns: [
      ...EMPLOYEE_COLUMNS,
      ITEM.category,
      ITEM.code,
      {
        key: 'total_amount',
        label: 'Total Amount',
        kind: 'money',
        sql: 'COALESCE(SUM(i.payable_amount), 0)',
        aggregate: true,
      },
      ITEM.currency,
      {
        key: 'total_expenses',
        label: 'Total Expenses',
        kind: 'number',
        sql: 'COUNT(*)::int',
        aggregate: true,
      },
    ],
    source: {
      from: `${ITEM_FROM}
${CLAIM_PAYMENT_JOIN}`,
      where: [...ITEM_WHERE, "(pay.payment_status = 'PAID' OR c.status IN ('PAID', 'SETTLED'))"],
      dateColumn: 'COALESCE(pay.payment_date, c.updated_at::date)',
      currencyColumn: 'i.currency',
      searchColumns: ['cat.category_name', 'cat.category_code'],
      orderBy: 'u.emp_id ASC, cat.category_name ASC, i.currency ASC',
    },
  },
  {
    type: ExpenseReportType.EXPENSE_CLAIMS,
    title: 'Expense Claim Report',
    description: 'Claims that are submitted by employees in a given time range.',
    filenameBase: 'expense-claims',
    filters: ['date_range', 'status', 'payment_mode', ...ORG_FILTERS],
    dateFilterLabel: 'Submitted On',
    columns: [
      ...EMPLOYEE_COLUMNS,
      ITEM.claimNumber,
      { key: 'expense_title', label: 'Expense Title', kind: 'text', sql: 'c.claim_title' },
      { key: 'status', label: 'Status', kind: 'status', sql: 'c.status' },
      ITEM.submittedOn,
      { key: 'total_amount', label: 'Total Amount', kind: 'money', sql: 'c.total_amount' },
      {
        key: 'currency',
        label: 'Currency',
        kind: 'text',
        sql: 'c.claim_currency',
        fileHidden: true,
      },
      { key: 'description', label: 'Description', kind: 'text', sql: 'c.description' },
      ...actionColumns(),
      { key: 'reason', label: 'Reason', kind: 'text', sql: 'act.remarks' },
      { key: 'payment_mode', label: 'Payment Mode', kind: 'payment_mode', sql: 'pay.payment_mode' },
      { key: 'pay_date', label: 'Pay Date', kind: 'date', sql: 'pay.payment_date' },
      { key: 'payment_note', label: 'Payment Note', kind: 'text', sql: 'pay.payment_note' },
    ],
    source: {
      from: `FROM expense_claims c
${employeeJoins('c.employee_id', 'c.company_id')}
${CLAIM_SUBMITTED_JOIN}
${CLAIM_LAST_ACTION_JOIN}
${CLAIM_PAYMENT_JOIN}`,
      where: ['c.company_id = $1', 'c.deleted_at IS NULL', "c.status <> 'DRAFT'"],
      dateColumn: CLAIM_SUBMITTED_ON,
      dateColumnIsTimestamp: true,
      statusColumn: 'c.status',
      statusCodes: CLAIM_STATUS_CODES,
      paymentModeColumn: 'pay.payment_mode',
      searchColumns: CLAIM_SEARCH,
      orderBy: `u.emp_id ASC, ${CLAIM_SUBMITTED_ON} DESC, c.expense_claim_id ASC`,
    },
  },
  {
    type: ExpenseReportType.EXPENSE_CLAIM_BREAKUP,
    title: 'Expense Claim Breakup Report',
    description:
      'Expenses that are a part of the claims submitted by employees in a given time range.',
    filenameBase: 'expense-claim-breakup',
    filters: ['date_range', 'status', ...ORG_FILTERS],
    dateFilterLabel: 'Submitted On',
    columns: [
      ...EMPLOYEE_COLUMNS,
      ITEM.claimNumber,
      { key: 'claim_title', label: 'Claim Title', kind: 'text', sql: 'c.claim_title' },
      ITEM.submittedOn,
      ITEM.status,
      ...actionColumns('claim_'),
      ITEM.expenseTitle,
      ITEM.dateOfExpense,
      ITEM.category,
      ITEM.code,
      ...itemDetailTail(true),
      {
        key: 'number_of_receipts',
        label: 'Number of Receipts',
        kind: 'number',
        sql: 'COALESCE(rc.receipts, 0)',
      },
    ],
    source: {
      from: `${ITEM_FROM}
${CLAIM_SUBMITTED_JOIN}
${CLAIM_LAST_ACTION_JOIN}
${ITEM_CUSTOM_FIELDS_JOIN}
LEFT JOIN (
  SELECT r.expense_claim_item_id, COUNT(*)::int AS receipts
  FROM expense_claim_receipts r
  WHERE r.company_id = $1 AND r.deleted_at IS NULL
  GROUP BY r.expense_claim_item_id
) rc ON rc.expense_claim_item_id = i.expense_claim_item_id`,
      where: ITEM_WHERE,
      dateColumn: CLAIM_SUBMITTED_ON,
      dateColumnIsTimestamp: true,
      statusColumn: 'c.status',
      statusCodes: CLAIM_STATUS_CODES,
      searchColumns: ITEM_SEARCH,
      orderBy: ITEM_ORDER,
    },
  },
  {
    type: ExpenseReportType.EXPENSE_CLAIMS_PAID_OUTSIDE_PAYROLL,
    title: 'Expense Claim Paid Outside Payroll',
    description: 'Expense claims that are paid outside payroll in a given time range.',
    filenameBase: 'expense-claims-paid-outside-payroll',
    filters: ['date_range', ...ORG_FILTERS],
    dateFilterLabel: 'Paid On Date',
    columns: [
      ...EMPLOYEE_COLUMNS,
      ITEM.claimNumber,
      { key: 'expense_title', label: 'Expense Title', kind: 'text', sql: 'c.claim_title' },
      ITEM.submittedOn,
      { key: 'claimed_amount', label: 'Claimed Amount', kind: 'money', sql: 'c.total_amount' },
      {
        key: 'approved_amount',
        label: 'Approved Amount',
        kind: 'money',
        sql: 'c.total_payable_amount',
      },
      {
        key: 'disallowed_amount',
        label: 'Disallowed Amount',
        kind: 'money',
        sql: 'GREATEST(c.total_amount - c.total_payable_amount, 0)',
      },
      {
        key: 'currency',
        label: 'Currency',
        kind: 'text',
        sql: 'c.claim_currency',
        fileHidden: true,
      },
      ...actionColumns(),
      { key: 'reason', label: 'Reason', kind: 'text', sql: 'act.remarks' },
      { key: 'pay_date', label: 'Pay Date', kind: 'date', sql: 'pay.payment_date' },
      { key: 'payment_note', label: 'Payment Note', kind: 'text', sql: 'pay.payment_note' },
    ],
    source: {
      from: `FROM expense_claims c
${employeeJoins('c.employee_id', 'c.company_id')}
${CLAIM_SUBMITTED_JOIN}
${CLAIM_LAST_ACTION_JOIN}
${CLAIM_PAYMENT_JOIN}`,
      where: [
        'c.company_id = $1',
        'c.deleted_at IS NULL',
        "pay.payment_mode = 'OUTSIDE_PAYROLL'",
        "pay.payment_status = 'PAID'",
      ],
      dateColumn: 'pay.payment_date',
      searchColumns: CLAIM_SEARCH,
      orderBy: 'u.emp_id ASC, pay.payment_date DESC, c.expense_claim_id ASC',
    },
  },
  {
    type: ExpenseReportType.EXPENSE_CLAIMS_YET_TO_BE_PAID_OUTSIDE_PAYROLL,
    title: 'Expense Claim Yet To Be Paid Outside Payroll',
    description: 'Expense claims that are yet to be paid outside payroll in a given time range.',
    filenameBase: 'expense-claims-yet-to-be-paid-outside-payroll',
    filters: ['date_range', ...ORG_FILTERS],
    dateFilterLabel: 'Paid On Date',
    columns: [
      ...EMPLOYEE_COLUMNS,
      { key: 'bank_account', label: 'Bank Account', kind: 'text', sql: 'bank.account_number' },
      { key: 'ifsc_code', label: 'IFSC Code', kind: 'text', sql: 'bank.ifsc_code' },
      ITEM.claimNumber,
      { key: 'expense_title', label: 'Expense Title', kind: 'text', sql: 'c.claim_title' },
      ITEM.submittedOn,
      { key: 'total_amount', label: 'Total Amount', kind: 'money', sql: 'c.total_payable_amount' },
      {
        key: 'currency',
        label: 'Currency',
        kind: 'text',
        sql: 'c.claim_currency',
        fileHidden: true,
      },
      { key: 'description', label: 'Description', kind: 'text', sql: 'c.description' },
      ...actionColumns(),
      { key: 'reason', label: 'Reason', kind: 'text', sql: 'act.remarks' },
      { key: 'pay_date', label: 'Pay Date', kind: 'date', sql: 'pay.payment_date' },
    ],
    source: {
      from: `FROM expense_claims c
${employeeJoins('c.employee_id', 'c.company_id')}
${CLAIM_SUBMITTED_JOIN}
${CLAIM_LAST_ACTION_JOIN}
${CLAIM_PAYMENT_JOIN}
LEFT JOIN LATERAL (
  SELECT b.account_number, b.ifsc_code FROM "bank-details" b
  WHERE b.user_id = u.user_id AND b.deleted_at IS NULL
  ORDER BY b.updated_at DESC LIMIT 1
) bank ON TRUE`,
      where: [
        'c.company_id = $1',
        'c.deleted_at IS NULL',
        "c.status = 'APPROVED'",
        "pay.payment_mode = 'OUTSIDE_PAYROLL'",
        "COALESCE(pay.payment_status, 'PENDING') <> 'PAID'",
      ],
      dateColumn: `COALESCE(pay.payment_date, ${CLAIM_SUBMITTED_ON}::date)`,
      searchColumns: CLAIM_SEARCH,
      orderBy: `u.emp_id ASC, ${CLAIM_SUBMITTED_ON} DESC, c.expense_claim_id ASC`,
    },
  },
  {
    type: ExpenseReportType.PROJECT_WISE_EXPENSES,
    title: 'Project-wise Expenses Report',
    description: 'Expenses that are linked to projects in a given time range.',
    filenameBase: 'project-wise-expenses',
    filters: ['date_range', 'status', 'project_ids', ...ORG_FILTERS],
    dateFilterLabel: 'Submitted On',
    columns: [
      ...EMPLOYEE_COLUMNS,
      ITEM.claimNumber,
      { ...custom('project', 'Project'), sql: 'i.project_id::text' },
      { ...custom('project_code', 'Project Code'), fallback: NOT_AVAILABLE },
      ITEM.expenseTitle,
      ITEM.dateOfExpense,
      ITEM.status,
      ITEM.category,
      ITEM.code,
      ITEM.submittedOn,
      ...itemDetailTail(false),
    ],
    source: {
      from: `${ITEM_FROM}
${CLAIM_SUBMITTED_JOIN}
${ITEM_CUSTOM_FIELDS_JOIN}`,
      where: [...ITEM_WHERE, 'i.project_id IS NOT NULL'],
      dateColumn: CLAIM_SUBMITTED_ON,
      dateColumnIsTimestamp: true,
      statusColumn: 'c.status',
      statusCodes: CLAIM_STATUS_CODES,
      projectColumn: 'i.project_id',
      searchColumns: ITEM_SEARCH,
      orderBy: ITEM_ORDER,
    },
  },
];

export const EXPENSE_REPORT_DEFINITIONS: ReadonlyMap<ExpenseReportType, ExpenseReportDefinition> =
  new Map(definitions.map((definition) => [definition.type, definition]));

export function getExpenseReportDefinition(type: ExpenseReportType): ExpenseReportDefinition {
  const definition = EXPENSE_REPORT_DEFINITIONS.get(type);
  if (!definition) throw new Error(`Unknown expense report type: ${type}`);
  return definition;
}
