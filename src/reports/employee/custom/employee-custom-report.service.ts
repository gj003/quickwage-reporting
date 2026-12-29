import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ILike, Not, type DataSource, type FindOptionsWhere } from 'typeorm';
import { JobDetailEmpType } from 'src/common/enum';
import { DatabaseService } from 'src/database/database.service';
import type { CustomFieldEntity } from 'src/database/entities/custom-field.entity';
import type { EmployeeCustomReportEntity } from 'src/database/entities/employee-custom-report.entity';
import type { ReportRequester } from '../../platform/dto/report-platform.dto';
import { ReportGoneException } from '../../platform/report-gone.exception';
import type { EmployeeFilters, EmployeeQueryContext } from '../employee-query-base.js';
import { parseFilters } from '../employee-report-params.js';
import { viewerScope } from '../employee-report-scope.js';
import {
  CustomReportFieldType,
  CustomReportMatch,
  CustomReportVisibility,
  type CreateEmployeeCustomReportDTO,
  type CustomReportCondition,
  type CustomReportFieldValueDTO,
  type CustomReportFieldValuesPage,
  type CustomReportFieldValuesRequestDTO,
  type CustomReportQueryInput,
  type PageRequest,
  type EmployeeCustomReportDTO,
  type EmployeeCustomReportFieldDTO,
  type EmployeeCustomReportFiltersDTO,
  type EmployeeCustomReportListRequestDTO,
  type EmployeeCustomReportPage,
  type EmployeeCustomReportRowDTO,
  type EmployeeCustomReportRowsPage,
  type PreviewEmployeeCustomReportDTO,
  type RunEmployeeCustomReportDTO,
  type SqlQuery,
  type UpdateEmployeeCustomReportDTO,
} from './dto/employee-custom-report.dto.js';
import {
  buildCatalogue,
  requireField,
  seesFullIdNumbers,
  type FieldCatalogue,
} from './employee-custom-report.catalogue.js';
import {
  buildCustomReportQueries,
  buildFieldValuesQueries,
  buildFieldsWithDataQuery,
  isIsoDate,
  resolveDefinition,
} from './employee-custom-report.query.js';

const COLLECTION = 'EmployeeCustomReportEntity';
/** A custom report's type on exports, views and schedules. */
export const customReportType = (id: string) => `custom-${id}`;
const EMPLOYMENT_TYPES = Object.values(JobDetailEmpType) as string[];
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

const offsetOf = ({ page, limit }: PageRequest) => ({ limit, offset: (page - 1) * limit });
const pageOf = ({ page, limit }: PageRequest, total: number) => ({
  total,
  page,
  limit,
  pages: Math.max(1, Math.ceil(total / limit)),
});

/**
 * Employee reports users build themselves. Reports are private to their owner
 * or shared with the company; either way every run is limited to the employees
 * the person running it may see.
 */
@Injectable()
export class EmployeeCustomReportService {
  private readonly logger = new Logger(EmployeeCustomReportService.name);

  constructor(
    private readonly db: DatabaseService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  // --- fields --------------------------------------------------------------------

  /** The fields this user can use, with ID numbers in full only when they may see them. */
  async catalogue(requester: ReportRequester): Promise<FieldCatalogue> {
    const companyFields = await this.db.find<CustomFieldEntity>('CustomFieldEntity', {
      where: { company_id: requester.company_id, entity: 'employee' },
    });
    return buildCatalogue(companyFields, { fullIdNumbers: seesFullIdNumbers(requester) });
  }

  async fields(requester: ReportRequester): Promise<EmployeeCustomReportFieldDTO[]> {
    const fields = [...(await this.catalogue(requester)).values()];
    const [hasData] = await this.query<Record<string, boolean>>(
      buildFieldsWithDataQuery(this.context(requester), fields),
    );
    return fields.map(({ key, label, group, type, sensitive, fullSql }) => ({
      key,
      label,
      group,
      type,
      groupable: type === CustomReportFieldType.CHOICE,
      sensitive: sensitive ?? false,
      presence_only: Boolean(fullSql),
      has_data: hasData?.[key] ?? false,
    }));
  }

  async fieldValues(
    requester: ReportRequester,
    key: string,
    dto: CustomReportFieldValuesRequestDTO,
  ): Promise<CustomReportFieldValuesPage> {
    const field = requireField(await this.catalogue(requester), key);
    if (field.type !== CustomReportFieldType.CHOICE)
      throw new BadRequestException(`${field.label} has no list of values.`);
    const queries = buildFieldValuesQueries(
      this.context(requester),
      field,
      dto.search,
      offsetOf(dto),
    );
    return this.page<CustomReportFieldValueDTO>(queries, dto);
  }

  // --- running -------------------------------------------------------------------

  /** Runs an unsaved definition, for the builder's preview. */
  async preview(
    requester: ReportRequester,
    dto: PreviewEmployeeCustomReportDTO,
  ): Promise<EmployeeCustomReportRowsPage> {
    const fields = await this.catalogue(requester);
    const definition = resolveDefinition(dto, fields);
    return this.runQuery(
      { ...this.context(requester), fields, definition, search: dto.search },
      dto,
    );
  }

  async run(
    requester: ReportRequester,
    id: string,
    dto: RunEmployeeCustomReportDTO,
  ): Promise<EmployeeCustomReportRowsPage> {
    const report = await this.findVisible(requester, id);
    const input = { ...(await this.queryInput(requester, report, dto)), search: dto.search };
    const result = await this.runQuery(input, dto);
    this.log('employee_custom_report.run', requester, report, { total: result.total });
    return result;
  }

  /** A saved report, its filters and whose rows the requester may see, for the query builder. */
  async queryInput(
    requester: ReportRequester,
    report: EmployeeCustomReportEntity,
    dto: EmployeeCustomReportFiltersDTO,
  ): Promise<CustomReportQueryInput> {
    const { status, department_id, business_unit_id, legal_entity_id, location_id } = dto;
    const filters = parseFilters({
      // Unlike the standard reports, no status means everyone: the report's own conditions decide.
      status: status || 'ALL',
      department_id,
      business_unit_id,
      legal_entity_id,
      location_id,
    });
    const fields = await this.catalogue(requester);
    return {
      ...this.context(requester, filters),
      fields,
      definition: resolveDefinition(toDefinition(report), fields),
      employmentTypes: parseEmploymentTypes(dto.employment_type),
      joinedFrom: parseDate('joined_from', dto.joined_from),
      joinedTo: parseDate('joined_to', dto.joined_to),
    };
  }

  // --- saved reports -------------------------------------------------------------

  /** The user's own reports and the ones shared with the company, A to Z. */
  async list(
    requester: ReportRequester,
    dto: EmployeeCustomReportListRequestDTO,
  ): Promise<EmployeeCustomReportPage> {
    const search = dto.search?.trim();
    const filters: FindOptionsWhere<EmployeeCustomReportEntity> = {
      ...(dto.category ? { category: dto.category } : {}),
      ...(search ? { name: ILike(`%${escapeLike(search)}%`) } : {}),
    };
    const where = this.visibleTo(requester)
      .filter(({ visibility }) => !visibility || !dto.visibility || visibility === dto.visibility)
      .map((visible) => ({
        ...filters,
        ...(dto.visibility ? { visibility: dto.visibility } : {}),
        ...visible,
      }));
    const [reports, total] = await Promise.all([
      this.db.find<EmployeeCustomReportEntity>(COLLECTION, {
        where,
        order: { name: 'ASC', employee_custom_report_id: 'ASC' },
        skip: offsetOf(dto).offset,
        take: dto.limit,
      }),
      this.db.count<EmployeeCustomReportEntity>(COLLECTION, { where }),
    ]);
    return { list: reports.map((report) => toDTO(report, requester)), ...pageOf(dto, total) };
  }

  async get(requester: ReportRequester, id: string): Promise<EmployeeCustomReportDTO> {
    return toDTO(await this.findVisible(requester, id), requester);
  }

  async create(
    requester: ReportRequester,
    dto: CreateEmployeeCustomReportDTO,
  ): Promise<EmployeeCustomReportDTO> {
    const { match, ...definition } = resolveDefinition(dto, await this.catalogue(requester));
    const name = dto.name.trim();
    await this.assertNameFree(requester, name);
    const report = await this.db.create<EmployeeCustomReportEntity>(COLLECTION, {
      company_id: requester.company_id,
      user_id: requester.user_id,
      name,
      description: dto.description?.trim() ?? '',
      category: dto.category.trim(),
      visibility: dto.visibility ?? CustomReportVisibility.PRIVATE,
      ...definition,
      conditions: definition.conditions.map((condition) => ({ ...condition })),
      match_mode: match,
    });
    this.log('employee_custom_report.created', requester, report);
    return toDTO(report, requester);
  }

  async update(
    requester: ReportRequester,
    id: string,
    dto: UpdateEmployeeCustomReportDTO,
  ): Promise<EmployeeCustomReportDTO> {
    const report = await this.findOwned(requester, id);
    // Its numbers would point at other conditions without anyone noticing.
    if (report.formula && dto.formula === undefined && (dto.conditions || dto.match))
      throw new BadRequestException(
        'This report has a formula: send formula too (or null) when changing conditions or match.',
      );
    const name = dto.name?.trim();
    if (name !== undefined) await this.assertNameFree(requester, name, id);

    const changed = {
      ...(dto.columns ? { columns: dto.columns } : {}),
      ...(dto.conditions ? { conditions: dto.conditions } : {}),
      ...(dto.match ? { match: dto.match } : {}),
      // Null goes back to all or any.
      ...(dto.formula !== undefined ? { formula: dto.formula } : {}),
      ...(dto.group_by ? { group_by: dto.group_by } : {}),
    };
    const { match, ...definition } = resolveDefinition(
      { ...toDefinition(report), ...changed },
      await this.catalogue(requester),
    );
    const patch = {
      ...(name !== undefined ? { name } : {}),
      ...(dto.description != null ? { description: dto.description.trim() } : {}),
      ...(dto.category ? { category: dto.category.trim() } : {}),
      ...(dto.visibility ? { visibility: dto.visibility } : {}),
      ...definition,
      conditions: definition.conditions.map((condition) => ({ ...condition })),
      match_mode: match,
    };
    const updated = await this.db.updateOne<EmployeeCustomReportEntity>(
      COLLECTION,
      { where: this.ownedBy(requester, id) },
      patch,
    );
    if (!updated) throw new NotFoundException('Custom report not found.');
    if (updated.name !== report.name || updated.visibility !== report.visibility)
      await this.updateScheduleTitles(requester, updated);
    this.log('employee_custom_report.updated', requester, updated, {
      fields: Object.keys(dto).filter((key) => dto[key as keyof typeof dto] !== undefined),
    });
    return toDTO(updated, requester);
  }

  async remove(requester: ReportRequester, id: string) {
    const report = await this.findOwned(requester, id);
    await this.db.softDelete<EmployeeCustomReportEntity>(COLLECTION, this.ownedBy(requester, id));
    this.log('employee_custom_report.deleted', requester, report);
    return { employee_custom_report_id: id, deleted: true };
  }

  // --- helpers -------------------------------------------------------------------

  /**
   * Schedules keep a copy of the title for their list. Someone else's schedule on a report that is
   * now private keeps the title they knew.
   */
  private async updateScheduleTitles(
    requester: ReportRequester,
    report: EmployeeCustomReportEntity,
  ) {
    const isShared = report.visibility === CustomReportVisibility.COMPANY;
    await this.dataSource.query(
      `UPDATE report_schedules SET report_title = $1::varchar
        WHERE company_id = $2 AND report_type = $3 AND report_title <> $1::varchar
          AND ($4::boolean OR created_by = $5)`,
      [
        report.name,
        requester.company_id,
        customReportType(report.employee_custom_report_id),
        isShared,
        requester.user_id,
      ],
    );
  }

  /** Whose rows this user may see; 403 when their roles don't cover employee reports. */
  private context(requester: ReportRequester, filters: EmployeeFilters = {}): EmployeeQueryContext {
    return {
      companyId: requester.company_id,
      viewerUserId: requester.user_id,
      scope: viewerScope(requester.user ?? {}),
      filters,
    };
  }

  private runQuery(input: CustomReportQueryInput, page: PageRequest) {
    return this.page<EmployeeCustomReportRowDTO>(
      buildCustomReportQueries(input, offsetOf(page)),
      page,
    );
  }

  private async page<Row>(queries: { rows: SqlQuery; count: SqlQuery }, page: PageRequest) {
    const [list, [count]] = await Promise.all([
      this.query<Row>(queries.rows),
      this.query<{ total: number }>(queries.count),
    ]);
    return { list, ...pageOf(page, count?.total ?? 0) };
  }

  private query<Row>({ sql, params }: SqlQuery): Promise<Row[]> {
    return this.dataSource.query(sql, params);
  }

  private ownedBy(requester: ReportRequester, id: string) {
    return {
      employee_custom_report_id: id,
      company_id: requester.company_id,
      user_id: requester.user_id,
    };
  }

  private visibleTo({ company_id, user_id }: ReportRequester): {
    company_id: string;
    user_id?: string;
    visibility?: CustomReportVisibility;
  }[] {
    return [
      { company_id, user_id },
      { company_id, visibility: CustomReportVisibility.COMPANY },
    ];
  }

  /** The report when it is the requester's own or shared with their company; 404 otherwise. */
  async findVisible(requester: ReportRequester, id: string) {
    const report = await this.db.findOne<EmployeeCustomReportEntity>(COLLECTION, {
      where: this.visibleTo(requester).map((visible) => ({
        employee_custom_report_id: id,
        ...visible,
      })),
    });
    if (!report) throw new ReportGoneException('Custom report not found.');
    return report;
  }

  private async findOwned(requester: ReportRequester, id: string) {
    const report = await this.findVisible(requester, id);
    if (report.user_id !== requester.user_id)
      throw new ForbiddenException('Only the person who created this report can change it.');
    return report;
  }

  private async assertNameFree(requester: ReportRequester, name: string, exceptId?: string) {
    const clash = await this.db.findOne<EmployeeCustomReportEntity>(COLLECTION, {
      where: {
        company_id: requester.company_id,
        user_id: requester.user_id,
        name: ILike(escapeLike(name)),
        ...(exceptId ? { employee_custom_report_id: Not(exceptId) } : {}),
      },
    });
    if (clash) throw new ConflictException(`You already have a custom report named "${name}".`);
  }

  private log(
    event: string,
    requester: ReportRequester,
    report: EmployeeCustomReportEntity,
    extra: Record<string, unknown> = {},
  ) {
    this.logger.log(
      {
        event,
        employee_custom_report_id: report.employee_custom_report_id,
        visibility: report.visibility,
        company_id: requester.company_id,
        user_id: requester.user_id,
        ...extra,
      },
      'Employee custom report',
    );
  }
}

function parseEmploymentTypes(value: string | undefined): string[] | undefined {
  const types = (value ?? '')
    .split(',')
    .map((type) => type.trim().toUpperCase())
    .filter(Boolean);
  if (types.some((type) => !EMPLOYMENT_TYPES.includes(type)))
    throw new BadRequestException(`employment_type must be any of: ${EMPLOYMENT_TYPES.join(', ')}`);
  return types.length ? types : undefined;
}

function parseDate(name: string, value: string | undefined): string | undefined {
  if (value !== undefined && !isIsoDate(value))
    throw new BadRequestException(`${name} must be a real date in YYYY-MM-DD format`);
  return value;
}

const toDefinition = (report: EmployeeCustomReportEntity) => ({
  columns: report.columns,
  conditions: report.conditions as unknown as CustomReportCondition[],
  match: report.match_mode as CustomReportMatch,
  formula: report.formula ?? null,
  group_by: report.group_by,
});

function toDTO(
  report: EmployeeCustomReportEntity,
  requester: ReportRequester,
): EmployeeCustomReportDTO {
  return {
    employee_custom_report_id: report.employee_custom_report_id,
    employee_custom_report_code: report.employee_custom_report_code,
    name: report.name,
    description: report.description,
    category: report.category,
    visibility: report.visibility as CustomReportVisibility,
    ...toDefinition(report),
    is_owner: report.user_id === requester.user_id,
    created_at: report.created_at,
    updated_at: report.updated_at,
  };
}
