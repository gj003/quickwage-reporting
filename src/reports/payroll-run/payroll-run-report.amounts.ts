/**
 * Money and attendance figures of finalized HRMS payroll calculations
 * (payroll_employee_calculations), the source of every payroll run report.
 *
 * HRMS stores per employee and run: gross_earnings, total_deductions,
 * net_pay, employer_contributions, the component_breakup lines
 * ({ component_code, component_name, prorated_amount, section_name }) and
 * calculation_json (taxAndStat, attendance, bonus/overtime/reimbursements).
 * One-time payments/deductions are lines ADHOC_PAYMENT_<run input id> /
 * ADHOC_DEDUCTION_<id>; LOP reversal arrears are LOP_REVERSAL_<id>.
 */
import { normaliseCode } from '../payroll/payroll-report.query';
import type { PayrollComponentColumn } from '../payroll/dto/payroll-report-definition.dto';

/** One calculation as the SQL sources return it (jsonb). */
export interface RunCalc {
  payroll_type?: string | null;
  gross_earnings?: unknown;
  total_deductions?: unknown;
  net_pay?: unknown;
  employer_contributions?: unknown;
  component_breakup?: unknown;
  calculation_json?: unknown;
}

/** A line of the breakup, grouped for reconciliations and the journal voucher. */
export interface RunLine {
  /** Grouping key: the company component column key, or a normalised name. */
  key: string;
  name: string;
  /** Company component code, for accounting codes. */
  code: string | null;
  amount: number;
}

export interface RunAmounts {
  /** Company component column key (comp_basic) -> amount. */
  components: Map<string, number>;
  earningLines: RunLine[];
  oneTimePaymentLines: RunLine[];
  oneTimeDeductionLines: RunLine[];
  other_earnings: number;
  one_time_payments: number;
  one_time_deductions: number;
  arrears: number;
  gross_a: number;
  total_deductions: number;
  total_net_pay: number;
  employer_contributions: number;
  pf_employee: number;
  esi_employee: number;
  professional_tax: number;
  lwf_employee: number;
  pf_employer: number;
  esi_employer: number;
  lwf_employer: number;
  total_income_tax: number;
  bonus: number;
  overtime: number;
  total_reimbursements_f: number;
  loan_recovery: number;
  asset_recovery: number;
  attendance_penalty: number;
  /** Null when no calculation has attendance (e.g. only F&F settlements). */
  payable_units: number | null;
  lop_days: number | null;
  lop_reversal_days: number | null;
  overtime_hours: number | null;
  calculated_overtime: number | null;
  remuneration_amount: number | null;
  /** Settlement lines (FNF_GRATUITY, FNF_LEAVE_ENCASHMENT, ...) by code. */
  settlement: Map<string, number>;
  /** Number of calculations summed. */
  calculations: number;
}

export const round2 = (value: number) => Math.round(value * 100) / 100;

const num = (value: unknown): number => {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const optionalNum = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asText = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

const ADHOC_PAYMENT = /^ADHOC_PAYMENT_/i;
const ADHOC_DEDUCTION = /^ADHOC_DEDUCTION_/i;
const LOP_REVERSAL = /^LOP_REVERSAL_/i;
const SETTLEMENT = /^FNF_/i;

function sumLine(lines: RunLine[], line: RunLine) {
  const existing = lines.find((l) => l.key === line.key);
  if (existing) existing.amount += line.amount;
  else lines.push({ ...line });
}

/** Empty totals, to add calculations to. */
export function emptyAmounts(): RunAmounts {
  return {
    components: new Map(),
    earningLines: [],
    oneTimePaymentLines: [],
    oneTimeDeductionLines: [],
    other_earnings: 0,
    one_time_payments: 0,
    one_time_deductions: 0,
    arrears: 0,
    gross_a: 0,
    total_deductions: 0,
    total_net_pay: 0,
    employer_contributions: 0,
    pf_employee: 0,
    esi_employee: 0,
    professional_tax: 0,
    lwf_employee: 0,
    pf_employer: 0,
    esi_employer: 0,
    lwf_employer: 0,
    total_income_tax: 0,
    bonus: 0,
    overtime: 0,
    total_reimbursements_f: 0,
    loan_recovery: 0,
    asset_recovery: 0,
    attendance_penalty: 0,
    payable_units: null,
    lop_days: null,
    lop_reversal_days: null,
    overtime_hours: null,
    calculated_overtime: null,
    remuneration_amount: null,
    settlement: new Map(),
    calculations: 0,
  };
}

const addNullable = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : a + b;

/** Adds one calculation to the totals (components matched to the company's columns). */
export function addCalculation(
  totals: RunAmounts,
  calc: RunCalc,
  componentColumns: readonly PayrollComponentColumn[],
): RunAmounts {
  const json = obj(calc.calculation_json);
  const taxAndStat = obj(json.taxAndStat);
  const effective = obj(taxAndStat.effective);
  const attendance = obj(json.attendance);
  const employee = obj(obj(json.input).employee);
  totals.calculations += 1;

  const lines = Array.isArray(calc.component_breakup) ? (calc.component_breakup as unknown[]) : [];
  for (const entry of lines) {
    const line = obj(entry);
    const code = asText(line.component_code).trim();
    const name = asText(line.component_name).trim() || code;
    const amount = num(line.prorated_amount ?? line.amount);
    const section = normaliseCode(line.section_name);
    if (!code && !name) continue;
    if (ADHOC_PAYMENT.test(code)) {
      totals.one_time_payments += amount;
      sumLine(totals.oneTimePaymentLines, { key: normaliseCode(name), name, code: null, amount });
      continue;
    }
    if (ADHOC_DEDUCTION.test(code)) {
      totals.one_time_deductions += amount;
      sumLine(totals.oneTimeDeductionLines, { key: normaliseCode(name), name, code: null, amount });
      continue;
    }
    if (LOP_REVERSAL.test(code)) {
      totals.arrears += amount;
      continue;
    }
    if (SETTLEMENT.test(code)) {
      const key = code.toUpperCase();
      totals.settlement.set(key, (totals.settlement.get(key) ?? 0) + amount);
      continue;
    }
    if (section && section !== 'EARNINGS') continue;
    const codes = [normaliseCode(code), normaliseCode(name)].filter(Boolean);
    const column = componentColumns.find(
      (c) => codes.includes(c.code) || (!!c.nameCode && codes.includes(c.nameCode)),
    );
    if (column) {
      totals.components.set(column.key, (totals.components.get(column.key) ?? 0) + amount);
      sumLine(totals.earningLines, {
        key: column.key,
        name: column.label,
        code: column.code,
        amount,
      });
    } else {
      totals.other_earnings += amount;
      sumLine(totals.earningLines, {
        key: normaliseCode(name) || normaliseCode(code),
        name,
        code: normaliseCode(code) || null,
        amount,
      });
    }
  }

  totals.gross_a += num(calc.gross_earnings);
  totals.total_deductions += num(calc.total_deductions);
  totals.total_net_pay += num(calc.net_pay);
  totals.employer_contributions += num(calc.employer_contributions);
  totals.pf_employee += num(effective.pf);
  totals.esi_employee += num(effective.esiEmployee);
  totals.professional_tax += num(effective.pt);
  totals.lwf_employee += num(effective.lwfEmployee);
  totals.pf_employer += num(effective.pfEmployer);
  totals.esi_employer += num(effective.esiEmployer);
  totals.lwf_employer += num(effective.lwfEmployer);
  totals.total_income_tax += num(taxAndStat.tax);
  totals.bonus += num(json.bonus_payout);
  totals.overtime += num(json.overtime_earning);
  totals.total_reimbursements_f +=
    num(json.expense_reimbursement) +
    num(json.travel_reimbursement) +
    num(json.reimbursement_amount);
  totals.loan_recovery += num(json.loan_recovery);
  totals.asset_recovery += num(json.asset_recovery);
  totals.attendance_penalty += num(json.attendance_penalty);
  totals.payable_units = addNullable(totals.payable_units, optionalNum(attendance.payable_days));
  totals.lop_days = addNullable(totals.lop_days, optionalNum(attendance.lop_days));
  totals.lop_reversal_days = addNullable(
    totals.lop_reversal_days,
    optionalNum(attendance.lop_reversal_days),
  );
  totals.overtime_hours = addNullable(
    totals.overtime_hours,
    optionalNum(attendance.overtime_hours),
  );
  totals.calculated_overtime = addNullable(
    totals.calculated_overtime,
    optionalNum(attendance.overtime_amount),
  );
  const annual = optionalNum(employee.annual_ctc);
  totals.remuneration_amount = addNullable(
    totals.remuneration_amount,
    annual === null ? null : annual / 12,
  );
  return totals;
}

/** Totals of several calculations. */
export function sumCalculations(
  calcs: unknown,
  componentColumns: readonly PayrollComponentColumn[],
): RunAmounts {
  const totals = emptyAmounts();
  if (Array.isArray(calcs))
    for (const calc of calcs) if (calc) addCalculation(totals, calc as RunCalc, componentColumns);
  return totals;
}

/** Employee statutory contributions withheld: PF, ESI, PT and LWF (employee share). */
export const contributionsB = (a: RunAmounts) =>
  a.pf_employee + a.esi_employee + a.professional_tax + a.lwf_employee;

/**
 * Deductions other than the employee contributions: income tax, one-time
 * deductions, loan/asset recoveries and attendance penalties (HRMS's
 * total_deductions less B).
 */
export const deductionsC = (a: RunAmounts) => a.total_deductions - contributionsB(a);

/**
 * Paid outside gross: employer contributions, bonuses, overtime and
 * reimbursements (Keka: "Expenses, Bonus, Cash Advance, Employer share").
 */
export const outsideG = (a: RunAmounts) =>
  a.employer_contributions + a.bonus + a.overtime + a.total_reimbursements_f;

export const totalCost = (a: RunAmounts) => a.gross_a + outsideG(a);
