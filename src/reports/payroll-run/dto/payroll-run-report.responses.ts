import { runPageResponse } from './payroll-run-report.dto';
import type { PayrollRunReportDefinition } from './payroll-run-report-definition.dto';
import { runStaticColumns } from '../payroll-run-report.definitions';

const EXAMPLE_BY_KIND: Record<string, unknown> = {
  money: 1250,
  number: 3,
  percent: 5.83,
  date: '2026-04-01',
};

/**
 * Swagger page responses of reports on the payroll run engine, keyed by report
 * type: the row keys are the reports' standard column keys.
 */
export function runReportResponses(
  prefix: string,
  definitions: Iterable<PayrollRunReportDefinition>,
): Record<string, ReturnType<typeof runPageResponse>> {
  return Object.fromEntries(
    [...definitions].map((definition) => {
      const columns = runStaticColumns(definition);
      const examples = Object.fromEntries(
        columns.map((column) => [
          column.key,
          { example: EXAMPLE_BY_KIND[column.kind] ?? column.label, description: column.label },
        ]),
      );
      const name = definition.type
        .split('-')
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join('');
      return [
        definition.type,
        runPageResponse(
          `${prefix}${name}`,
          columns.map((column) => column.key),
          undefined,
          false,
          examples,
        ),
      ];
    }),
  );
}
