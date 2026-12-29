import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type {
  ReportColumnInfo,
  ReportProvider,
  ReportRequester,
  ReportTypeInfo,
} from './dto/report-platform.dto';

/**
 * Report modules register their provider here (in onModuleInit); the shared
 * exports, views, schedules and scheduler look providers up by module.
 */
@Injectable()
export class ReportProviderRegistry {
  private readonly providers = new Map<string, ReportProvider>();

  register(provider: ReportProvider): void {
    const existing = this.providers.get(provider.module);
    if (existing && existing !== provider)
      throw new Error(`Report module ${provider.module} is already registered.`);
    this.providers.set(provider.module, provider);
  }

  get(module: string): ReportProvider {
    const provider = this.providers.get(module);
    if (!provider) throw new NotFoundException(`Unknown report module: ${module}`);
    return provider;
  }

  all(): ReportProvider[] {
    return [...this.providers.values()];
  }
}

/** The report of a provider, or 404. */
export function reportInfo(provider: ReportProvider, type: string): ReportTypeInfo {
  const report = provider.reports().find((r) => r.type === type);
  if (!report) {
    throw new NotFoundException(
      `Unknown ${provider.module.toLowerCase()} report "${type}". Available: ${provider
        .reports()
        .map((r) => r.type)
        .join(', ')}`,
    );
  }
  return report;
}

/** The report as this requester may open it, or 404. */
export const findReport = async (
  provider: ReportProvider,
  type: string,
  requester: ReportRequester,
): Promise<ReportTypeInfo> => provider.reportFor?.(type, requester) ?? reportInfo(provider, type);

/** "Employee ID" -> "employee_id" */
export const columnKey = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

/** "employee_number" -> "Employee Number" */
export const columnLabel = (key: string) =>
  key
    .split('_')
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');

/**
 * Validates chosen column keys (display order) against a report's columns.
 * Empty or undefined means every column in default order.
 */
export function resolveColumns(
  title: string,
  columns: readonly ReportColumnInfo[],
  keys: readonly string[] | undefined,
): ReportColumnInfo[] {
  if (!keys?.length) return [...columns];
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const unknown = unique.filter((key) => !byKey.has(key));
  if (unknown.length)
    throw new BadRequestException(`Unknown column(s) for ${title}: ${unknown.join(', ')}`);
  return unique.map((key) => byKey.get(key)!);
}

/**
 * Validates a filters object with a report's filter DTO, rejecting unknown
 * properties; returns the typed instance.
 */
export async function validateFilterObject<T extends object>(
  dto: new () => T,
  filters: Record<string, unknown>,
): Promise<T> {
  const instance = plainToInstance(dto, filters, { enableImplicitConversion: true });
  const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) {
    const messages = errors.flatMap((error) =>
      Object.values(error.constraints ?? { [error.property]: `${error.property} is invalid` }),
    );
    throw new BadRequestException(messages);
  }
  return instance;
}

/** Only the filters that were provided, for storing on views/schedules/exports. */
export const definedFilters = (filters: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(filters).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    ),
  );
