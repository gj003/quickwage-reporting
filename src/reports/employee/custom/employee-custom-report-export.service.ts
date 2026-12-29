import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { EmployeeCustomReportEntity } from 'src/database/entities/employee-custom-report.entity';
import type {
  GeneratedReportFile,
  ReportExportRequest,
} from '../../platform/dto/report-export-job.dto';
import type {
  ReportColumnInfo,
  ReportRequester,
  ReportSelection,
  ReportTypeInfo,
} from '../../platform/dto/report-platform.dto';
import { ReportExportService } from '../../platform/report-export.service';
import { definedFilters, validateFilterObject } from '../../platform/report-provider.registry';
import { openRawQueryCursor } from '../../raw-query-cursor.js';
import type { ReportFormat } from '../../report.types';
import {
  CUSTOM_REPORT_FORMATS,
  EmployeeCustomReportFiltersDTO,
  type CustomReportField,
} from './dto/employee-custom-report.dto.js';
import { requireField, type FieldCatalogue } from './employee-custom-report.catalogue.js';
import { buildCustomReportQueries } from './employee-custom-report.query.js';
import { EmployeeCustomReportService, customReportType } from './employee-custom-report.service.js';

const CUSTOM_TYPE = /^custom-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

/** The report id in "custom-<id>", or undefined for any other report type. */
export const customReportId = (type: string): string | undefined => CUSTOM_TYPE.exec(type)?.[1];

/** "Sales & HR contacts" -> "sales-hr-contacts" */
const fileBase = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'custom-report';

/** Files, saved views and schedules of custom reports, for the shared report platform. */
@Injectable()
export class EmployeeCustomReportExportService {
  constructor(
    private readonly reports: EmployeeCustomReportService,
    private readonly exports: ReportExportService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async info(requester: ReportRequester, id: string): Promise<ReportTypeInfo> {
    const report = await this.reports.findVisible(requester, id);
    return {
      type: customReportType(id),
      title: report.name,
      description: report.description,
      formats: CUSTOM_REPORT_FORMATS,
    };
  }

  async columns(requester: ReportRequester, id: string): Promise<ReportColumnInfo[]> {
    const report = await this.reports.findVisible(requester, id);
    return fileFields(report, await this.reports.catalogue(requester)).map(
      ({ key, label, type }) => ({ key, label, kind: type }),
    );
  }

  async validateSelection(
    requester: ReportRequester,
    id: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<ReportSelection> {
    const report = await this.reports.findVisible(requester, id);
    const checked = await checkFilters(filters);
    const { fields } = await this.reports.queryInput(requester, report, checked);
    return {
      filters: definedFilters({ ...checked }),
      columns: columns?.length ? fileFields(report, fields, columns).map((field) => field.key) : [],
    };
  }

  async exportRequest(
    requester: ReportRequester,
    id: string,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<Omit<ReportExportRequest, 'module'>> {
    const report = await this.reports.findVisible(requester, id);
    if (!(CUSTOM_REPORT_FORMATS as string[]).includes(format))
      throw new BadRequestException(
        `${report.name} can be downloaded as: ${CUSTOM_REPORT_FORMATS.join(', ')}.`,
      );
    const checked = await checkFilters(filters);
    // Built now, so a filter or permission problem is reported instead of failing the file.
    const input = await this.reports.queryInput(requester, report, checked);
    const fields = fileFields(report, input.fields, columns);
    const { rows } = buildCustomReportQueries(input);
    return {
      report_type: customReportType(id),
      report_title: report.name,
      filename_base: fileBase(report.name),
      format,
      filters: definedFilters({ ...checked }),
      columns: fields.map((field) => field.key),
      rows: () =>
        openRawQueryCursor(this.dataSource, rows.sql, rows.params, {
          mapRow: (row) =>
            Object.fromEntries(fields.map(({ key, label }) => [label, row[key] ?? ''])),
        }),
    };
  }

  /** The whole report as a file, for a download that answers straight away. */
  async file(
    requester: ReportRequester,
    id: string,
    format: ReportFormat,
    filters: EmployeeCustomReportFiltersDTO,
  ): Promise<GeneratedReportFile> {
    const request = await this.exportRequest(requester, id, format, { ...filters });
    return this.exports.buildFile({ ...request, module: 'EMPLOYEES' });
  }
}

const checkFilters = (filters: Record<string, unknown>) =>
  validateFilterObject(EmployeeCustomReportFiltersDTO, definedFilters(filters));

/**
 * The file's columns: the group-by fields first (rows are sorted by them), then the report's own.
 * `keys` picks some of them. The report may have changed since the keys were stored, so a field it
 * no longer shows is left out; never everything instead, which would send more than was chosen.
 */
function fileFields(
  report: EmployeeCustomReportEntity,
  fields: FieldCatalogue,
  keys?: readonly string[],
): CustomReportField[] {
  const shown = [...new Set([...report.group_by, ...report.columns])];
  if (!keys?.length) return shown.map((key) => requireField(fields, key));
  const chosen = [...new Set(keys)]
    .map((key) => requireField(fields, key))
    .filter((field) => shown.includes(field.key));
  if (!chosen.length)
    throw new BadRequestException('The report no longer has any of the chosen columns.');
  return chosen;
}
