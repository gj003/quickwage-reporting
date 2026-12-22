/**
 * Income tax figures from HRMS data:
 *
 * - employee_finance_declarations (investment declarations, rent, home loan,
 *   previous employment, other income, tax regime choice), read the way the
 *   HRMS tax engine reads them (india-income-tax.adapter.ts): rejected and
 *   cancelled rows are ignored and the approved amount counts (0 until approved);
 * - the income tax snapshot HRMS stores on every payroll calculation
 *   (calculation_json.taxAndStat.incomeTax: regime, projected annual gross,
 *   taxable income, annual tax, standard deduction, Chapter VI-A, rebate,
 *   surcharge, cess) and the tax withheld each month (taxAndStat.tax).
 */
import { normaliseCode } from '../payroll/payroll-report.query';
import type { RunRowData } from '../payroll-run/dto/payroll-run-report-definition.dto';
import { round2 } from '../payroll-run/payroll-run-report.amounts';

export type Regime = 'OLD' | 'NEW';
export const REGIME_LABELS: Record<Regime, string> = {
  OLD: 'Old Regime',
  NEW: 'New Regime (Section 115BAC)',
};

/** HRMS india-income-tax-rules.config.ts (HRA exemption and 80C pool). */
const HRA = { metroPct: 0.5, nonMetroPct: 0.4, rentOverSalaryPct: 0.1 };
const METRO_CITIES = ['delhi', 'mumbai', 'kolkata', 'chennai'];
export const SEC_80C_LIMIT = 150000;
const BASIC_CODES = ['BASIC', 'BASIC_SALARY', 'DA', 'DEARNESS_ALLOWANCE'];
const HRA_CODES = ['HRA', 'HOUSE_RENT_ALLOWANCE'];

export interface Declaration {
  key: string;
  section: string;
  category: string;
  declared: number;
  approved: number | null;
  status: string;
  regime: string | null;
  details: Record<string, unknown>;
  proofs: number;
}

const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};
const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
/** A JSON scalar as text ('' for objects and nulls). */
const str = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : '';
const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** Not investment claims: the regime choice and previous employer income. */
const NOT_CLAIMS = new Set(['tax_regime_selection', 'previous_employment']);
const INACTIVE = new Set(['REJECTED', 'CANCELLED']);

export function declarations(row: RunRowData): Declaration[] {
  const list = Array.isArray(row.src.decls) ? (row.src.decls as unknown[]) : [];
  return list.map((raw) => {
    const d = obj(raw);
    return {
      key: str(d.key),
      section: str(d.section),
      category: str(d.category),
      declared: num(d.declared),
      approved: d.approved === null || d.approved === undefined ? null : num(d.approved),
      status: str(d.status).toUpperCase(),
      regime: text(d.regime),
      details: obj(d.details),
      proofs: num(d.proofs),
    };
  });
}

/** Investment claims the employee submitted (drafts excluded). */
export const claims = (row: RunRowData) =>
  declarations(row).filter((d) => !NOT_CLAIMS.has(d.key) && d.status !== 'DRAFT');

const isActive = (d: Declaration) => !INACTIVE.has(d.status) && d.status !== 'DRAFT';
/** As the HRMS tax engine: approved amount (0 until approved) of a non-rejected row. */
export const approvedOf = (d: Declaration) => (isActive(d) ? (d.approved ?? 0) : 0);
const isPending = (d: Declaration) => d.status === 'SUBMITTED' || d.status === 'PENDING';

export const claimTotals = (row: RunRowData) => {
  const list = claims(row);
  const sum = (pick: (d: Declaration) => number) => round2(list.reduce((t, d) => t + pick(d), 0));
  return {
    requested: sum((d) => d.declared),
    approved: sum(approvedOf),
    rejected: sum((d) => (d.status === 'REJECTED' ? d.declared : 0)),
    pending: sum((d) => (isPending(d) ? d.declared : 0)),
    documents: list.reduce((t, d) => t + d.proofs, 0),
  };
};

/** "80C: Declared 150000, Approved 100000; HRA: Declared 240000, Approved 0". */
export function claimDetails(row: RunRowData): string | null {
  const bySection = new Map<string, { declared: number; approved: number }>();
  for (const d of claims(row)) {
    const name = d.section || d.key;
    const entry = bySection.get(name) ?? { declared: 0, approved: 0 };
    entry.declared += d.declared;
    entry.approved += approvedOf(d);
    bySection.set(name, entry);
  }
  return bySection.size
    ? [...bySection]
        .map(
          ([name, v]) => `${name}: Declared ${round2(v.declared)}, Approved ${round2(v.approved)}`,
        )
        .join('; ')
    : null;
}

// --- Payroll tax snapshot --------------------------------------------------------------

export interface TaxSnapshot {
  regime: string | null;
  annualGross: number;
  taxableIncome: number;
  annualTax: number;
  standardDeduction: number;
  chapterVIA: number;
  rebate: number;
  surcharge: number;
  cess: number;
}

interface Calc {
  period?: unknown;
  gross_earnings?: unknown;
  component_breakup?: unknown;
  calculation_json?: { taxAndStat?: Record<string, unknown> };
}
const calcsOf = (row: RunRowData): Calc[] =>
  (Array.isArray(row.src.calcs) ? (row.src.calcs as Calc[]) : []).filter(Boolean);

/** The latest finalized calculation of the year that carries an income tax snapshot. */
export function taxSnapshot(row: RunRowData): TaxSnapshot | null {
  const calcs = [...calcsOf(row)].sort((a, b) => num(b.period) - num(a.period));
  for (const calc of calcs) {
    const tax = obj(obj(calc.calculation_json?.taxAndStat).incomeTax);
    if (!Object.keys(tax).length) continue;
    return {
      regime: text(tax.regime),
      annualGross: num(tax.annualGross),
      taxableIncome: num(tax.taxableIncome),
      annualTax: num(tax.annualTax),
      standardDeduction: num(tax.standardDeduction),
      chapterVIA: num(tax.chapterVIA),
      rebate: num(tax.rebate),
      surcharge: num(tax.surcharge),
      cess: num(tax.cess),
    };
  }
  return null;
}

/** Income tax withheld in the finalized payroll of the row. */
export const taxWithheld = (row: RunRowData) =>
  round2(calcsOf(row).reduce((t, calc) => t + num(calc.calculation_json?.taxAndStat?.tax), 0));

/** Gross paid in the finalized payroll of the row. */
export const grossPaid = (row: RunRowData) =>
  round2(calcsOf(row).reduce((t, calc) => t + num(calc.gross_earnings), 0));

const normaliseRegime = (value: string | null): Regime | null =>
  value ? (value.toUpperCase().includes('OLD') ? 'OLD' : 'NEW') : null;

/** The employee's regime: their choice for the year, else the payroll's, else HRMS's default (NEW). */
export function regimeOf(row: RunRowData): Regime {
  const choice = declarations(row)
    .filter((d) => d.key === 'tax_regime_selection' && !INACTIVE.has(d.status))
    .at(-1);
  return (
    normaliseRegime(choice ? (text(choice.details.taxRegime) ?? choice.regime) : null) ??
    normaliseRegime(taxSnapshot(row)?.regime ?? null) ??
    'NEW'
  );
}

export const regimeLabel = (row: RunRowData) => REGIME_LABELS[regimeOf(row)];

// --- Salary lines and HRA ---------------------------------------------------------------

/** Earnings lines of the row's calculations whose code is one of `codes`. */
function lineTotal(row: RunRowData, codes: string[]): number {
  let total = 0;
  for (const calc of calcsOf(row)) {
    const lines = Array.isArray(calc.component_breakup) ? calc.component_breakup : [];
    for (const raw of lines) {
      const line = obj(raw);
      const section = (str(line.section_name) || 'EARNINGS').toUpperCase();
      if (section !== 'EARNINGS') continue;
      const code = normaliseCode(line.component_code ?? line.component_name).toUpperCase();
      if (codes.includes(code)) total += num(line.prorated_amount ?? line.amount);
    }
  }
  return total;
}

/** Months (1-12) a rented-house declaration covers (all year when not given). */
function rentedMonths(d: Declaration): number[] {
  const period = obj(d.details.rentalPeriod);
  const from = Number(period.fromMonth);
  const to = Number(period.toMonth);
  if (![from, to].every((m) => Number.isInteger(m) && m >= 1 && m <= 12))
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const months: number[] = [];
  for (let month = from, i = 0; i < 12; i++, month = (month % 12) + 1) {
    months.push(month);
    if (month === to) break;
  }
  return months;
}

/** Rented-house declarations of the row that count (not rejected or drafts). */
export const rentDeclarations = (row: RunRowData) =>
  declarations(row).filter((d) => d.key === 'house_property_rented' && isActive(d));

/**
 * HRA exempt under section 10(13A), as the HRMS tax engine works it out, on
 * the HRA and basic (+ DA) actually paid in the year: the least of HRA for the
 * rented months, rent - 10% of basic and 50% (metro) / 40% of basic. Only the
 * old regime allows it.
 */
export function hraExempted(row: RunRowData): number {
  if (regimeOf(row) !== 'OLD') return 0;
  const rents = rentDeclarations(row);
  const rent = rents.reduce((t, d) => t + approvedOf(d), 0);
  const hra = lineTotal(row, HRA_CODES);
  if (!(rent > 0 && hra > 0)) return 0;
  const months = new Set(rents.flatMap(rentedMonths)).size;
  const fraction = Math.min(12, months) / 12;
  const basic = lineTotal(row, BASIC_CODES) * fraction;
  const metro = rents.some((d) => {
    const city = (str(obj(d.details.address).city) || str(d.details.city)).toLowerCase();
    return d.details.metroCity === true || METRO_CITIES.some((m) => city.includes(m));
  });
  return round2(
    Math.min(
      hra * fraction,
      Math.max(0, rent - HRA.rentOverSalaryPct * basic),
      (metro ? HRA.metroPct : HRA.nonMetroPct) * basic,
    ),
  );
}

// --- Declared income and deductions ----------------------------------------------------

const sumWhere = (
  row: RunRowData,
  pick: (d: Declaration) => number,
  keep: (d: Declaration) => boolean,
) =>
  round2(
    declarations(row)
      .filter((d) => keep(d) && isActive(d))
      .reduce((t, d) => t + pick(d), 0),
  );

/** Gross from the previous employer this year (previous employment declaration). */
export const previousEmployerGross = (row: RunRowData) =>
  sumWhere(
    row,
    (d) => d.declared,
    (d) => d.key === 'previous_employment',
  );

const isOwned = (d: Declaration) => d.key === 'house_property_owned';
const isLetOut = (d: Declaration) =>
  (str(d.details.occupancyType) || str(d.details.occupancy_type)).toUpperCase().includes('LET');

/** Annual rent received from let-out houses. */
export const rentReceived = (row: RunRowData) =>
  sumWhere(
    row,
    (d) => {
      const value = obj(d.details.propertyValue);
      return num(value.annualLettableValue ?? d.details.annualRent ?? d.details.rent_received);
    },
    (d) => isOwned(d) && isLetOut(d),
  );

/** Home loan interest claimed (section 24(b)), approved amounts. */
export const homeLoanInterest = (row: RunRowData) => sumWhere(row, approvedOf, isOwned);

const isOtherIncome = (d: Declaration) =>
  d.key === 'income_other_sources' || d.section.toUpperCase() === 'OTHER_SOURCES';

/** Income from other sources (interest, commission, ...), approved amounts. */
export const otherIncome = (row: RunRowData) => sumWhere(row, approvedOf, isOtherIncome);

/** TDS / TCS on other income the employee declared. */
export const otherIncomeTds = (row: RunRowData) =>
  sumWhere(
    row,
    (d) =>
      num(
        d.details.tdsDeductedOnOtherIncome ?? d.details.taxDeductedFromOtherIncome ?? d.details.tds,
      ),
    isOtherIncome,
  );
export const otherIncomeTcs = (row: RunRowData) =>
  sumWhere(
    row,
    (d) =>
      num(
        d.details.tcsCollectedOnHighValueTransactions ??
          d.details.taxCollectedFromOtherIncome ??
          d.details.tcs,
      ),
    isOtherIncome,
  );

/** 80C / 80CCC / 80CCD(1) claims, capped at ₹1.5 lakh (old regime only). */
export function group80C(row: RunRowData): number {
  if (regimeOf(row) !== 'OLD') return 0;
  const inPool = (d: Declaration) =>
    ['80C', '80CCC', '80CCD1'].includes(d.section.toUpperCase().replace(/[^A-Z0-9]/g, '')) ||
    /(^|_)(80c|80ccc|80ccd1)$/i.test(d.key);
  return round2(Math.min(SEC_80C_LIMIT, sumWhere(row, approvedOf, inPool)));
}
