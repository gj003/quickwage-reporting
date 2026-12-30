/**
 * Test helper (not a test file; excluded from the build by its *spec.ts name):
 * an in-memory stand-in for the DatabaseService wrappers, understanding the
 * TypeORM find operators the services use (In, Not, ILike, LessThan).
 */
import { faker } from '@faker-js/faker';
import { FindOperator } from 'typeorm';
import { vi } from 'vitest';

type Row = Record<string, any>;

const PRIMARY_KEYS: Record<string, string> = {
  ReportSavedViewEntity: 'report_saved_view_id',
  ReportScheduleEntity: 'report_schedule_id',
  ReportScheduleRunEntity: 'report_schedule_run_id',
  ReportExportJobEntity: 'report_export_job_id',
  EmployeeCustomReportEntity: 'employee_custom_report_id',
  EmployeeReportShortcutEntity: 'employee_report_shortcut_id',
  UserEntity: 'user_id',
};

/** SQL LIKE pattern (backslash escapes) -> regex source. */
function likeToRegex(pattern: string): string {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length)
      out += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (ch === '%') out += '.*';
    else if (ch === '_') out += '.';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return out;
}

function matchValue(actual: unknown, expected: unknown): boolean {
  if (expected instanceof FindOperator) {
    const value = expected.value;
    switch (expected.type) {
      case 'in':
        return (value as unknown[]).includes(actual);
      case 'not':
        return !matchValue(actual, value);
      case 'ilike':
        return new RegExp(`^${likeToRegex(String(value))}$`, 'i').test(
          typeof actual === 'string' ? actual : '',
        );
      case 'lessThan':
        return actual != null && (actual as number) < (value as number);
      case 'isNull':
        return actual == null;
      default:
        throw new Error(`Fake database: unsupported operator ${expected.type}`);
    }
  }
  if (expected !== null && typeof expected === 'object' && !(expected instanceof Date))
    return typeof actual === 'object' && actual !== null
      ? Object.entries(expected).every(([k, v]) => matchValue((actual as Row)[k], v))
      : false;
  return actual === expected;
}

export function fakeDatabase(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = Object.fromEntries(
    Object.entries(seed).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]),
  );
  const table = (name: string) => (tables[name] ??= []);
  const matches = (row: Row, where: Row | Row[] = {}) =>
    (Array.isArray(where) ? where : [where]).some((clause) =>
      Object.entries(clause).every(([key, value]) => matchValue(row[key], value)),
    );
  const visible = (name: string, where?: Row | Row[]) =>
    table(name).filter((row) => !row.deleted_at && matches(row, where));

  const db = {
    tables,
    create: vi.fn(async (name: string, params: Row) => {
      const now = new Date();
      const row = {
        [PRIMARY_KEYS[name] ?? 'id']: faker.string.uuid(),
        created_at: now,
        updated_at: now,
        deleted_at: null,
        ...params,
      };
      table(name).push(row);
      return { ...row };
    }),
    findOne: vi.fn(async (name: string, options: Row = {}) => {
      const row = visible(name, options.where)[0];
      return row ? { ...row } : null;
    }),
    find: vi.fn(async (name: string, options: Row = {}) => {
      let rows = visible(name, options.where);
      if (options.order) {
        const [[key, dir]] = Object.entries(options.order as Row);
        rows = [...rows].sort(
          (a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * (dir === 'DESC' ? -1 : 1),
        );
      }
      const start = options.skip ?? 0;
      return rows
        .slice(start, options.take ? start + options.take : undefined)
        .map((r) => ({ ...r }));
    }),
    count: vi.fn(async (name: string, options: Row = {}) => visible(name, options.where).length),
    updateOne: vi.fn(async (name: string, options: Row, params: Row) => {
      const row = visible(name, options.where)[0];
      if (!row) return null;
      Object.assign(row, params, { updated_at: new Date() });
      return { ...row };
    }),
    update: vi.fn(async (name: string, options: Row, params: Row) => {
      const rows = visible(name, options.where);
      for (const row of rows) Object.assign(row, params, { updated_at: new Date() });
      return rows.map((r) => ({ ...r }));
    }),
    softDelete: vi.fn(async (name: string, where: Row) => {
      const rows = visible(name, where);
      for (const row of rows) row.deleted_at = new Date();
      return { affected: rows.length };
    }),
    acquireTransactionLock: vi.fn(async (_key: string) => undefined),
    runInTransaction: vi.fn(async (work: (trx: unknown) => Promise<unknown>) => work(db)),
  };
  return db;
}

export type FakeDatabase = ReturnType<typeof fakeDatabase>;
