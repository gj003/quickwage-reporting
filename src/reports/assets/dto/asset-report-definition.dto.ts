/**
 * Internal contracts for asset report definitions. Inventory reports select
 * from the `ast` CTE (one row per company asset) and Recovered Assets from
 * `rec` (one row per recovery); see asset-report.query.ts.
 */
import type { AssetReportFilterKey, AssetReportType } from './asset-report.dto';
import type { ReportFormat } from '../../report.types';

/**
 * How a column value is normalised.
 * - text: string; `fallback` when empty
 * - date: SQL gives YYYY-MM-DD; "16 Dec 2026" in files
 * - money: number (null when empty); files show the number or `fallback`
 */
export type AssetColumnKind = 'text' | 'date' | 'money';

export interface AssetReportColumn {
  /** JSON key; also the SQL alias. */
  key: string;
  /** Column header (matches the Keka report headings). */
  label: string;
  kind: AssetColumnKind;
  /** SQL over the report's CTE alias. Labels are computed in SQL; dates must be a `date`. */
  sql: string;
  fallback?: string;
  /** JSON-only companion of another column (e.g. a user id to link a name). */
  detailOf?: string;
}

/** A custom field of the selected asset types, shown as a column (By Asset Type). */
export interface AssetCustomColumn {
  /** `cf_<name>`; stable across types that share the attribute name. */
  key: string;
  /** Column header; suffixed " (Custom)" when it clashes with a standard heading. */
  label: string;
  /** Attribute name: the key in assets.custom_fields_json. */
  name: string;
}

export interface AssetReportDefinition {
  type: AssetReportType;
  title: string;
  description: string;
  /** Base file name (without date or extension). */
  filenameBase: string;
  /** `ast` (inventory) or `rec` (recoveries). */
  source: 'ast' | 'rec';
  /** Filters this report accepts; any other filter is rejected (400). */
  filters: readonly AssetReportFilterKey[];
  /** Filters that must be set ("Please select … and click run the report"). */
  requiredFilters: readonly AssetReportFilterKey[];
  columns: readonly AssetReportColumn[];
  /** ORDER BY clause body; must be deterministic for stable pagination. */
  orderBy: string;
  /** Download formats offered for the report. */
  formats: readonly ReportFormat[];
  /** Defaults to true. */
  schedulable?: boolean;
  /** Custom fields of the selected asset types become extra columns. */
  customFieldColumns?: boolean;
}

/** A parameterised SQL statement. */
export interface BuiltSqlQuery {
  sql: string;
  params: unknown[];
}

export interface BuiltAssetReportQuery {
  rows: BuiltSqlQuery;
  count: BuiltSqlQuery;
}

/** Normalised filters after parsing; date presets already resolved. */
export interface ParsedAssetReportFilters {
  category_ids: string[];
  type_ids: string[];
  asset_statuses: string[];
  location_ids: string[];
  employment_statuses: string[];
  warranty_statuses: string[];
  warranty_from?: string;
  warranty_to?: string;
  recovered_from?: string;
  recovered_to?: string;
  search?: string;
  /** "Contains" column filters in request order; keys validated. */
  column_filters: AssetColumnFilter[];
}

export interface AssetColumnFilter {
  key: string;
  text: string;
  /**
   * For custom-field columns: the attribute name, or null when the selected
   * types have no such field (nothing matches). Set by the service.
   */
  field?: string | null;
}

export type AssetReportRow = Record<string, string | number | null>;
