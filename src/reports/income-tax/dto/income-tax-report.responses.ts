import { runPageResponse } from '../../payroll-run/dto/payroll-run-report.dto';
import type { PayrollRunReportDefinition } from '../../payroll-run/dto/payroll-run-report-definition.dto';
import { isComponentSlot } from '../../payroll-run/dto/payroll-run-report-definition.dto';
import { runStaticColumns } from '../../payroll-run/payroll-run-report.definitions';
import {
  INCOME_TAX_REPORT_DEFINITIONS,
  PAYROLL_AUDIT_REPORT_DEFINITIONS,
} from '../income-tax-report.definitions';

const COMPONENT_NOTE =
  'Earning salary components of the company appear as extra keys `comp_<code>` (e.g. comp_basic), listed by GET /reports/income-tax/{type}/columns.';

const EXAMPLE_BY_KIND: Record<string, unknown> = {
  money: 12000,
  number: 3,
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
    `IncomeTax${name}`,
    columns.map((column) => column.key),
    definition.columns.some(isComponentSlot) ? COMPONENT_NOTE : undefined,
    false,
    examples,
  );
}

export const IncomeTaxResponseDTOs = Object.fromEntries(
  [...INCOME_TAX_REPORT_DEFINITIONS.values(), ...PAYROLL_AUDIT_REPORT_DEFINITIONS.values()].map(
    (definition) => [definition.type, response(definition)],
  ),
);
