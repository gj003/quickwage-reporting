import { runPageResponse } from '../../payroll-run/dto/payroll-run-report.dto';
import type { PayrollRunReportDefinition } from '../../payroll-run/dto/payroll-run-report-definition.dto';
import { runStaticColumns } from '../../payroll-run/payroll-run-report.definitions';
import { ESI_STATUTORY_REPORT_DEFINITIONS } from '../esi-statutory-report.definitions';

const EXAMPLE_BY_KIND: Record<string, unknown> = {
  money: 1800,
  number: 1,
  percent: 10,
  date: '2026-04-01',
};

/** Swagger row keys of a report: its standard columns (examples from the column kind). */
function response(definition: PayrollRunReportDefinition) {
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
  return runPageResponse(
    `EsiStatutory${name}`,
    columns.map((column) => column.key),
    undefined,
    false,
    examples,
  );
}

export const EsiStatutoryResponseDTOs = Object.fromEntries(
  [...ESI_STATUTORY_REPORT_DEFINITIONS.values()].map((definition) => [
    definition.type,
    response(definition),
  ]),
);
