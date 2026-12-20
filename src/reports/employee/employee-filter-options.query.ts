/**
 * Options for the report filter dropdowns (as in Keka): the company's business
 * units, departments, locations and legal entities. One query, one bound value.
 */
export const FILTER_OPTIONS_SQL = `
SELECT 'businessUnits' AS kind, id::text AS id, name AS label FROM business_units
  WHERE company_id::text = $1 AND deleted_at IS NULL
UNION ALL
SELECT 'departments', id::text, name FROM departments
  WHERE company_id::text = $1 AND deleted_at IS NULL
UNION ALL
SELECT 'locations', id::text, NULLIF(CONCAT_WS(', ', title, city), '') FROM hrms_address
  WHERE company_id::text = $1 AND address_type = 'COMPANY' AND deleted_at IS NULL
UNION ALL
SELECT 'legalEntities', legal_entity_id::text, registered_company_name FROM legal_entity
  WHERE organization_id::text = $1 AND deleted_at IS NULL
ORDER BY 1, 3`;

export const FILTER_KINDS = ['businessUnits', 'departments', 'locations', 'legalEntities'] as const;
export type FilterKind = (typeof FILTER_KINDS)[number];

export interface FilterOption {
  id: string;
  label: string;
}

export type FilterOptions = Record<FilterKind, FilterOption[]>;

export function toFilterOptions(
  rows: readonly { kind: string; id: string; label: string | null }[],
): FilterOptions {
  const options = Object.fromEntries(
    FILTER_KINDS.map((k) => [k, [] as FilterOption[]]),
  ) as FilterOptions;
  for (const row of rows) {
    const list = options[row.kind as FilterKind];
    if (list) list.push({ id: row.id, label: row.label || `#${row.id}` });
  }
  return options;
}
