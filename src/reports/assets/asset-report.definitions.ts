/**
 * The three asset reports (Org > Assets > Reports). Columns are listed in
 * Keka's default order. Each definition is static SQL over the `ast` or
 * `rec` CTE built in asset-report.query.ts; every filter value is bound by
 * the query builder.
 */
import { NotFoundException } from '@nestjs/common';
import { AssetReportType, type AssetReportFilterKey } from './dto/asset-report.dto';
import type { AssetReportColumn, AssetReportDefinition } from './dto/asset-report-definition.dto';

export const NOT_AVAILABLE = 'Not Available';
export const NOT_APPLICABLE = 'Not Applicable';

const col = (
  key: string,
  label: string,
  kind: AssetReportColumn['kind'],
  sql: string,
  extra: Partial<AssetReportColumn> = {},
): AssetReportColumn => ({ key, label, kind, sql, ...extra });

/** Asset columns shared by every report; `x` is the CTE alias. */
const assetColumns = (x: 'ast' | 'rec') => ({
  id: col('asset_id', 'Asset Id', 'text', `${x}.asset_label`),
  name: col('asset_name', 'Asset Name', 'text', `${x}.asset_name`),
  description: col('asset_description', 'Asset Description', 'text', `${x}.asset_description`),
  category: col('asset_category', 'Asset Category', 'text', `${x}.category_name`),
  type: col('asset_type', 'Asset Type', 'text', `${x}.type_name`),
  location: col('asset_location', 'Asset Location', 'text', `${x}.location_name`),
});

// --- Inventory columns (over `ast`) -------------------------------------------------

const A = assetColumns('ast');
const PURCHASED_ON = col('purchased_on', 'Purchased On', 'date', 'ast.purchased_on');
const WARRANTY_EXPIRY_STATUS = col(
  'warranty_expiry_status',
  'Warranty expiry status',
  'text',
  `CASE ast.warranty_bucket WHEN 'ACTIVE' THEN 'Active' WHEN 'EXPIRED' THEN 'Expired' ELSE '${NOT_APPLICABLE}' END`,
);
const WARRANTY_EXPIRES_ON = col(
  'warranty_expires_on',
  'Warranty expires on',
  'date',
  'ast.warranty_expires_on',
);
const ASSET_CONDITION = col('asset_condition', 'Asset Condition', 'text', 'ast.condition_name');
const ASSET_STATUS = col(
  'asset_status',
  'Asset Status',
  'text',
  `CASE ast.status_bucket WHEN 'ASSIGNED' THEN 'Assigned' WHEN 'NOT_AVAILABLE' THEN 'Not Available' ELSE 'Available' END`,
);
const REASON_IF_NOT_AVAILABLE = col(
  'reason_if_not_available',
  'Reason, if Not Available',
  'text',
  `CASE WHEN ast.status_bucket = 'NOT_AVAILABLE' THEN ast.unavailable_reason END`,
);
/** Keka shows "Not Applicable" for assets nobody holds. */
const ACKNOWLEDGEMENT_STATUS = col(
  'acknowledgement_status',
  'Acknowledgement Status',
  'text',
  `CASE
     WHEN ast.assignee_user_id IS NULL THEN '${NOT_APPLICABLE}'
     WHEN ast.acknowledgement_required IS FALSE THEN 'Not Required'
     WHEN LOWER(ast.acknowledgement_status) IN ('completed', 'acknowledged') THEN 'Acknowledged'
     ELSE 'Pending' END`,
);
const ASSIGNED_TO_NUMBER = col(
  'assigned_to_employee_number',
  'Assigned To Employee Number',
  'text',
  'ast.assignee_number',
);
const EMPLOYEE_NAME = col(
  'employee_name_if_assigned',
  'Employee Name, if Assigned',
  'text',
  'ast.assignee_name',
);
const EMPLOYEE_USER_ID = col(
  'employee_user_id_if_assigned',
  'Employee User Id',
  'text',
  'ast.assignee_user_id',
  { detailOf: 'employee_name_if_assigned' },
);
const EMPLOYMENT_STATUS = col(
  'employment_status',
  'Employment status',
  'text',
  `CASE ast.employment_bucket WHEN 'WORKING' THEN 'Working' WHEN 'RELIEVED' THEN 'Relieved' END`,
);
const EMPLOYEE_DEPARTMENT = col(
  'employee_department_if_assigned',
  'Employee Department, if Assigned',
  'text',
  'ast.assignee_department',
  { fallback: NOT_AVAILABLE },
);
/** HRMS has no sub-departments; Keka shows "Not Available" when there is none. */
const EMPLOYEE_SUB_DEPARTMENT = col(
  'employee_sub_department_if_assigned',
  'Employee Sub Department, if Assigned',
  'text',
  'NULL::text',
  { fallback: NOT_AVAILABLE },
);
const DATE_OF_ASSIGNMENT = col(
  'date_of_asset_assignment',
  'Date of Asset Assignment',
  'date',
  'ast.assigned_on',
);

// --- Recovery columns (over `rec`) --------------------------------------------------

const R = assetColumns('rec');
const ASSIGNED_TO = col('assigned_to', 'Assigned To', 'text', 'rec.assignee_name');
const ASSIGNED_TO_USER_ID = col(
  'assigned_to_user_id',
  'Assigned To User Id',
  'text',
  'rec.assignee_user_id',
  {
    detailOf: 'assigned_to',
  },
);
const ASSIGNED_DEPARTMENT = col(
  'assigned_employee_department',
  'Assigned Employee Department',
  'text',
  'rec.assignee_department',
  { fallback: NOT_AVAILABLE },
);
const ASSIGNED_SUB_DEPARTMENT = col(
  'assigned_employee_sub_department',
  'Assigned Employee Sub Department',
  'text',
  'NULL::text',
  { fallback: NOT_AVAILABLE },
);
const ASSIGNED_ON = col('assigned_on', 'Assigned On', 'date', 'rec.assigned_on');
/** HRMS does not keep the asset condition at assignment time. */
const CONDITION_DURING_ASSIGNMENT = col(
  'condition_during_assignment',
  'Condition During Assignment',
  'text',
  'NULL::text',
  { fallback: NOT_AVAILABLE },
);
const RECOVERED_BY = col('recovered_by', 'Recovered By', 'text', 'rec.recovered_by_name');
const RECOVERED_BY_USER_ID = col(
  'recovered_by_user_id',
  'Recovered By User Id',
  'text',
  'rec.recovered_by_user_id',
  {
    detailOf: 'recovered_by',
  },
);
const RECOVERED_ON = col('recovered_on', 'Recovered On', 'date', 'rec.recovered_on');
const CONDITION_DURING_RECOVERY = col(
  'condition_during_recovery',
  'Condition During Recovery',
  'text',
  'rec.recovery_condition',
  { fallback: NOT_AVAILABLE },
);
/** HRMS collection_source, e.g. "collect from payroll" -> "Collect from payroll". */
const DAMAGE_RECOVERY_MODE = col(
  'asset_damage_recovery_mode',
  'Asset damage recovery mode',
  'text',
  `NULLIF(CONCAT(UPPER(LEFT(TRIM(rec.damage_collection_source), 1)), SUBSTRING(TRIM(rec.damage_collection_source) FROM 2)), '')`,
  { fallback: NOT_AVAILABLE },
);
const DAMAGE_CHARGE = col(
  'asset_damage_charge',
  'Asset damage charge',
  'money',
  'rec.damage_amount',
  {
    fallback: NOT_AVAILABLE,
  },
);
const DAMAGE_COMMENT = col(
  'asset_damage_comment',
  'Asset damage comment',
  'text',
  'rec.damage_note',
  {
    fallback: NOT_AVAILABLE,
  },
);
/** HRMS does not track whether a damage charge was collected yet. */
const DAMAGE_RECOVERY_STATUS = col(
  'damage_recovery_status',
  'Damage recovery status',
  'text',
  'NULL::text',
  { fallback: NOT_AVAILABLE },
);

// --- Definitions --------------------------------------------------------------------

const INVENTORY_ORDER =
  'ast.category_name ASC NULLS LAST, ast.type_name ASC NULLS LAST, ast.asset_label ASC NULLS LAST, ast.id ASC';

const INVENTORY_FILTERS: AssetReportFilterKey[] = [
  'category_ids',
  'type_ids',
  'asset_status',
  'location_ids',
  'warranty_status',
  'warranty_expires_on',
  'search',
  'column_filters',
];

const DEFINITIONS: AssetReportDefinition[] = [
  {
    type: AssetReportType.ALL_ASSETS,
    title: 'All Assets',
    description: 'List of all assets grouped by category & asset type.',
    filenameBase: 'all-assets',
    source: 'ast',
    filters: [...INVENTORY_FILTERS, 'employment_status'],
    requiredFilters: ['category_ids', 'type_ids'],
    columns: [
      A.id,
      A.name,
      A.description,
      A.category,
      A.type,
      PURCHASED_ON,
      WARRANTY_EXPIRY_STATUS,
      WARRANTY_EXPIRES_ON,
      ASSET_CONDITION,
      ASSET_STATUS,
      REASON_IF_NOT_AVAILABLE,
      ACKNOWLEDGEMENT_STATUS,
      ASSIGNED_TO_NUMBER,
      EMPLOYEE_NAME,
      EMPLOYEE_USER_ID,
      EMPLOYMENT_STATUS,
      EMPLOYEE_DEPARTMENT,
      EMPLOYEE_SUB_DEPARTMENT,
      DATE_OF_ASSIGNMENT,
      A.location,
    ],
    orderBy: INVENTORY_ORDER,
    formats: ['xlsx'],
  },
  {
    type: AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE,
    title: 'All Assets in Each Asset Type',
    description: 'List of all assets in each asset type with all fields (standard & custom).',
    filenameBase: 'all-assets-in-each-asset-type',
    source: 'ast',
    filters: INVENTORY_FILTERS,
    requiredFilters: ['category_ids', 'type_ids'],
    columns: [
      A.id,
      A.name,
      A.description,
      A.location,
      A.category,
      A.type,
      PURCHASED_ON,
      WARRANTY_EXPIRY_STATUS,
      WARRANTY_EXPIRES_ON,
      ASSET_CONDITION,
      ASSET_STATUS,
      REASON_IF_NOT_AVAILABLE,
      ACKNOWLEDGEMENT_STATUS,
      ASSIGNED_TO_NUMBER,
      EMPLOYEE_NAME,
      EMPLOYEE_USER_ID,
      EMPLOYEE_DEPARTMENT,
      EMPLOYEE_SUB_DEPARTMENT,
      DATE_OF_ASSIGNMENT,
    ],
    orderBy: INVENTORY_ORDER,
    formats: ['xlsx'],
    customFieldColumns: true,
  },
  {
    type: AssetReportType.RECOVERED_ASSETS,
    title: 'Recovered Assets',
    description: 'List of all assets that have been recovered from employees.',
    filenameBase: 'recovered-assets',
    source: 'rec',
    filters: [
      'recovered_on',
      'category_ids',
      'type_ids',
      'location_ids',
      'search',
      'column_filters',
    ],
    requiredFilters: ['recovered_on'],
    columns: [
      R.id,
      R.name,
      R.description,
      R.location,
      R.category,
      R.type,
      ASSIGNED_TO,
      ASSIGNED_TO_USER_ID,
      ASSIGNED_DEPARTMENT,
      ASSIGNED_SUB_DEPARTMENT,
      ASSIGNED_ON,
      CONDITION_DURING_ASSIGNMENT,
      RECOVERED_BY,
      RECOVERED_BY_USER_ID,
      RECOVERED_ON,
      CONDITION_DURING_RECOVERY,
      DAMAGE_RECOVERY_MODE,
      DAMAGE_CHARGE,
      DAMAGE_COMMENT,
      DAMAGE_RECOVERY_STATUS,
    ],
    orderBy: 'rec.recovered_on DESC, rec.created_at DESC, rec.id ASC',
    formats: ['xlsx', 'pdf'],
    // Keka offers no Schedule control on this report.
    schedulable: false,
  },
];

export const ASSET_REPORT_DEFINITIONS: ReadonlyMap<AssetReportType, AssetReportDefinition> =
  new Map(DEFINITIONS.map((definition) => [definition.type, definition]));

export function getAssetReportDefinition(type: AssetReportType): AssetReportDefinition {
  const definition = ASSET_REPORT_DEFINITIONS.get(type);
  if (!definition) throw new NotFoundException(`Unknown asset report "${type}"`);
  return definition;
}
