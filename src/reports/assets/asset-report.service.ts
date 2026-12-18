import { BadRequestException, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { openRawQueryCursor } from '../raw-query-cursor.js';
import type { ReportFormat } from '../report.types';
import type { ReportExportRequest } from '../platform/dto/report-export-job.dto';
import type {
  ReportColumnInfo,
  ReportProvider,
  ReportRequester,
  ReportSelection,
  ReportTypeInfo,
} from '../platform/dto/report-platform.dto';
import {
  ReportProviderRegistry,
  reportInfo,
  validateFilterObject,
} from '../platform/report-provider.registry';
import {
  ASSET_REPORT_PERMISSION,
  AssetEmploymentStatus,
  AssetRecoveredPreset,
  AssetReportFiltersDTO,
  AssetReportType,
  AssetStatusFilter,
  AssetWarrantyExpiryPreset,
  AssetWarrantyStatus,
  REPORT_MODULE_ASSETS,
  type AssetReportCatalogItemDTO,
  type AssetReportCatalogRequestDTO,
  type AssetReportFilterOptionsDTO,
  type AssetReportPage,
  type AssetReportRequestDTO,
} from './dto/asset-report.dto';
import type {
  AssetCustomColumn,
  AssetReportDefinition,
  ParsedAssetReportFilters,
} from './dto/asset-report-definition.dto';
import { ASSET_REPORT_DEFINITIONS, getAssetReportDefinition } from './asset-report.definitions';
import {
  ASSET_REPORT_MAX_PAGE_SIZE,
  buildAssetReportQuery,
  customColumns,
  filtersForStorage,
  outputColumns,
  parseAssetReportFilters,
  resolveColumnKeys,
  selectableColumns,
  toFileRow,
  toJsonRow,
  withCustomFilterNames,
} from './asset-report.query';

/** Categories, types and company locations of the company ($1). */
const ASSET_FILTER_OPTIONS_SQL = `
SELECT 'categories' AS kind, asset_category_id::text AS id,
  CONCAT(category_name, CASE WHEN is_active THEN '' ELSE ' (inactive)' END) AS label,
  NULL::text AS category_id
  FROM asset_categories
  WHERE company_id = $1::uuid AND deleted_at IS NULL
UNION ALL
SELECT 'types', asset_type_id::text,
  CONCAT(type_name, CASE WHEN is_active THEN '' ELSE ' (inactive)' END),
  asset_category_id::text
  FROM asset_types
  WHERE company_id = $1::uuid AND deleted_at IS NULL
UNION ALL
SELECT 'locations', id::text, COALESCE(NULLIF(TRIM(title), ''), NULLIF(TRIM(city), ''), '#' || id), NULL
  FROM hrms_address
  WHERE company_id = $1::uuid AND address_type = 'COMPANY' AND deleted_at IS NULL
ORDER BY 1, 3`;

/** Active custom attributes of the company's types; `$2` limits to some types (NULL = all). */
const CUSTOM_ATTRIBUTES_SQL = `
SELECT at.asset_type_attribute_id::text AS id, at.attribute_name AS name, at.asset_type_id::text AS type_id
FROM asset_type_attributes at
JOIN asset_types t ON t.asset_type_id = at.asset_type_id AND t.company_id = at.company_id
WHERE at.company_id = $1::uuid AND at.deleted_at IS NULL AND at.is_active
  AND t.deleted_at IS NULL
  AND ($2::text[] IS NULL OR at.asset_type_id::text = ANY($2::text[]))
ORDER BY t.type_name, at.created_at, at.attribute_name`;

const LABELS = {
  assetStatuses: { AVAILABLE: 'Available', NOT_AVAILABLE: 'Not Available', ASSIGNED: 'Assigned' },
  employmentStatuses: { WORKING: 'Working', RELIEVED: 'Relieved' },
  warrantyStatuses: { NOT_APPLICABLE: 'Not Applicable', ACTIVE: 'Active', EXPIRED: 'Expired' },
  warrantyExpiryPresets: {
    NEXT_7_DAYS: 'Next 7 days',
    NEXT_30_DAYS: 'Next 30 days',
    NEXT_90_DAYS: 'Next 90 days',
    CUSTOM: 'Custom Range',
  },
  recoveredPresets: {
    LAST_7_DAYS: 'Last 7 days',
    LAST_14_DAYS: 'Last 14 days',
    LAST_30_DAYS: 'Last 30 days',
    CUSTOM: 'Custom Range',
  },
} as const;

const options = <T extends string>(values: T[], labels: Record<T, string>) =>
  values.map((id) => ({ id, label: labels[id] }));

/** Asset reports; also the module's ReportProvider for the shared platform. */
@Injectable()
export class AssetReportService implements ReportProvider, OnModuleInit {
  readonly module = REPORT_MODULE_ASSETS;
  readonly basePath = 'reports/assets';
  readonly permission = ASSET_REPORT_PERMISSION;
  private readonly logger = new Logger(AssetReportService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry?: ReportProviderRegistry,
  ) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  reports(): ReportTypeInfo[] {
    return [...ASSET_REPORT_DEFINITIONS.values()].map((definition) => ({
      type: definition.type,
      title: definition.title,
      description: definition.description,
      schedulable: definition.schedulable !== false,
      formats: [...definition.formats],
    }));
  }

  /** The report catalog shown on Assets > Reports, with search and pagination. */
  catalog(dto: AssetReportCatalogRequestDTO) {
    const search = dto.search?.trim().toLowerCase();
    const all: AssetReportCatalogItemDTO[] = [...ASSET_REPORT_DEFINITIONS.values()]
      .map((definition) => ({
        type: definition.type,
        title: definition.title,
        description: definition.description,
        filters: [...definition.filters],
        required_filters: [...definition.requiredFilters],
        columns: selectableColumns(definition).map((column) => column.label),
        formats: [...definition.formats],
        schedulable: definition.schedulable !== false,
        custom_field_columns: !!definition.customFieldColumns,
      }))
      .filter(
        (item) =>
          !search ||
          item.title.toLowerCase().includes(search) ||
          item.description.toLowerCase().includes(search),
      )
      .sort((a, b) => a.title.localeCompare(b.title));
    return {
      list: all.slice(dto.skip, dto.skip + dto.limit),
      total: all.length,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(all.length / dto.limit)),
    };
  }

  /** Standard columns; custom-field columns depend on the selected types (see filterOptions). */
  columns(type: string): ReportColumnInfo[] {
    reportInfo(this, type);
    return selectableColumns(getAssetReportDefinition(type as AssetReportType)).map((column) => ({
      key: column.key,
      label: column.label,
      kind: column.kind,
    }));
  }

  async validateSelection(
    type: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<ReportSelection> {
    reportInfo(this, type);
    const definition = getAssetReportDefinition(type as AssetReportType);
    const dto = await validateFilterObject(AssetReportFiltersDTO, filters);
    parseAssetReportFilters(definition, dto);
    const chosen = columns?.length ? resolveColumnKeys(definition, columns) : [];
    return { filters: filtersForStorage(dto), columns: chosen };
  }

  async filterOptions(companyId: string): Promise<AssetReportFilterOptionsDTO> {
    const [rows, attributes] = await Promise.all([
      this.dataSource.query(ASSET_FILTER_OPTIONS_SQL, [companyId]) as Promise<
        {
          kind: 'categories' | 'types' | 'locations';
          id: string;
          label: string;
          category_id: string | null;
        }[]
      >,
      this.customAttributes(companyId),
    ]);
    const byType = new Map<string, { id: string; name: string }[]>();
    for (const attribute of attributes)
      byType.set(attribute.type_id, [...(byType.get(attribute.type_id) ?? []), attribute]);
    const byTypeDefinition = getAssetReportDefinition(
      AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE,
    );

    const result: AssetReportFilterOptionsDTO = {
      categories: [],
      types: [],
      locations: [],
      assetStatuses: options(Object.values(AssetStatusFilter), LABELS.assetStatuses),
      employmentStatuses: options(Object.values(AssetEmploymentStatus), LABELS.employmentStatuses),
      warrantyStatuses: options(Object.values(AssetWarrantyStatus), LABELS.warrantyStatuses),
      warrantyExpiryPresets: options(
        Object.values(AssetWarrantyExpiryPreset),
        LABELS.warrantyExpiryPresets,
      ),
      recoveredPresets: options(Object.values(AssetRecoveredPreset), LABELS.recoveredPresets),
    };
    for (const row of rows) {
      if (row.kind === 'types')
        result.types.push({
          id: row.id,
          label: row.label,
          category_id: row.category_id ?? '',
          custom_fields: customColumns(byTypeDefinition, byType.get(row.id) ?? []).map(
            ({ key, label }) => ({ key, label }),
          ),
        });
      else result[row.kind].push({ id: row.id, label: row.label });
    }
    return result;
  }

  /** Runs a report and returns one page of rows. */
  async run(
    type: AssetReportType,
    companyId: string,
    dto: AssetReportRequestDTO,
  ): Promise<AssetReportPage> {
    const definition = getAssetReportDefinition(type);
    const parsed = parseAssetReportFilters(definition, dto);
    const columns = dto.columns ? resolveColumnKeys(definition, dto.columns.split(',')) : undefined;
    const custom = await this.customColumnsFor(definition, companyId, parsed);
    const filters = withCustomFilterNames(parsed, custom);
    const limit = Math.min(dto.limit, ASSET_REPORT_MAX_PAGE_SIZE);
    const offset = (dto.page - 1) * limit;
    const query = buildAssetReportQuery(definition, companyId, filters, { limit, offset });

    const startedAt = Date.now();
    const [rows, [{ total }]] = await Promise.all([
      this.dataSource.query(query.rows.sql, query.rows.params) as Promise<
        Record<string, unknown>[]
      >,
      this.dataSource.query(query.count.sql, query.count.params) as Promise<{ total: number }[]>,
    ]);
    this.logger.log(
      {
        event: 'asset_report.run',
        report_type: type,
        company_id: companyId,
        page: dto.page,
        limit,
        rows: rows.length,
        total,
        filters: Object.keys(filtersForStorage(dto)),
        duration_ms: Date.now() - startedAt,
      },
      'Asset report run',
    );

    return {
      list: rows.map((raw) => toJsonRow(definition, raw, columns, custom)),
      total,
      page: dto.page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  /**
   * Validates the filters and format now (so bad requests fail before a job
   * exists) and returns what the export runner needs to build the file later.
   * Custom-field columns are those of the selected types at this moment; date
   * presets are resolved when the rows are read, so a scheduled run covers the
   * period around its run date.
   */
  async exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columnKeys?: readonly string[],
  ): Promise<ReportExportRequest> {
    reportInfo(this, type);
    const definition = getAssetReportDefinition(type as AssetReportType);
    if (!definition.formats.includes(format))
      throw new BadRequestException(
        `${definition.title} can be downloaded as: ${definition.formats.join(', ')}.`,
      );
    const dto = await validateFilterObject(AssetReportFiltersDTO, filters);
    const parsed = parseAssetReportFilters(definition, dto);
    const chosen = columnKeys?.length ? resolveColumnKeys(definition, columnKeys) : undefined;
    const custom = await this.customColumnsFor(definition, requester.company_id, parsed);
    const columns = outputColumns(definition, chosen, custom).map((column) => column.key);
    return {
      module: this.module,
      report_type: type,
      report_title: definition.title,
      filename_base: definition.filenameBase,
      format,
      filters: filtersForStorage(dto),
      columns,
      rows: () => {
        const current = withCustomFilterNames(parseAssetReportFilters(definition, dto), custom);
        const query = buildAssetReportQuery(definition, requester.company_id, current);
        return openRawQueryCursor(this.dataSource, query.rows.sql, query.rows.params, {
          mapRow: (raw) => toFileRow(definition, raw, columns, custom),
        });
      },
    };
  }

  /** Custom-field columns of the selected types, for reports that show them. */
  private async customColumnsFor(
    definition: AssetReportDefinition,
    companyId: string,
    filters: ParsedAssetReportFilters,
  ): Promise<AssetCustomColumn[]> {
    if (!definition.customFieldColumns) return [];
    return customColumns(definition, await this.customAttributes(companyId, filters.type_ids));
  }

  private async customAttributes(companyId: string, typeIds?: string[]) {
    return (await this.dataSource.query(CUSTOM_ATTRIBUTES_SQL, [
      companyId,
      typeIds?.length ? typeIds : null,
    ])) as { id: string; name: string; type_id: string }[];
  }
}
