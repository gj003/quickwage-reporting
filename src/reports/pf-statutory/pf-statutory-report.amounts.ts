/**
 * PF figures of finalized payroll, the way EPFO's ECR splits them.
 *
 * HRMS stores per payslip only the employee PF share (taxAndStat.effective.pf)
 * and the employer PF share (effective.pfEmployer), worked out from the pay
 * group's PF setting (payroll_contribution_setting: rates, wage ceiling). The
 * rest is derived with the statutory rates:
 *
 * - EPF wages: employee share / employee rate (employer share / employer rate
 *   when the employee pays nothing);
 * - EPS and EDLI wages: EPF wages capped at the ₹15,000 ceiling (EPS only for
 *   EPS members, user_payroll.eps_member);
 * - EPS (A/C 10): 8.33% of EPS wages, out of the employer share; the rest of
 *   the employer share is EPF (A/C 1);
 * - EDLI (A/C 21): 0.5% of EDLI wages, unless the pay group is EDLI exempted;
 * - EPF admin charges (A/C 2): 0.5% of EPF wages (₹500 minimum per
 *   establishment and month); EDLI admin charges (A/C 22) are nil since 2017.
 *
 * Amounts are whole rupees, as EPFO accepts them.
 */
import type { RunAmounts } from '../payroll-run/payroll-run-report.amounts';
import type { RunPeriod, RunRowData } from '../payroll-run/dto/payroll-run-report-definition.dto';

export const PF_WAGE_CEILING = 15000;
export const EPS_RATE = 0.0833;
export const EDLI_RATE = 0.005;
export const EPF_ADMIN_RATE = 0.005;
/** Minimum EPF administration charges per establishment and month. */
export const EPF_ADMIN_MINIMUM = 500;
const DEFAULT_RATE = 12;

/** The employee's PF membership and the pay group's PF setting (from the source row). */
export interface PfMember {
  epsMember: boolean;
  employeeRate: number;
  employerRate: number;
  edliExempted: boolean;
}

export interface PfFigures {
  gross: number;
  epfWages: number;
  epsWages: number;
  edliWages: number;
  /** Employee share (EE). */
  employee: number;
  /** Employer share (ER), EPF and EPS together. */
  employer: number;
  /** Employer share to EPS (A/C 10). */
  eps: number;
  /** Employer share to EPF (A/C 1, "EPF difference"). */
  employerEpf: number;
  /** EDLI contribution (A/C 21). */
  edli: number;
  /** EPF administration charges (A/C 2). */
  epfAdmin: number;
  /** EDLI administration charges (A/C 22). */
  edliAdmin: number;
  /** Non contributing (LOP) days. */
  ncp: number;
  contributing: boolean;
}

const num = (value: unknown, fallback = 0) => {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const flag = (value: unknown) => value === true || value === 'true' || value === 't';

export function pfMember(src: Record<string, unknown>): PfMember {
  const rate = (value: unknown) => {
    const n = num(value, DEFAULT_RATE);
    return n > 0 ? n : DEFAULT_RATE;
  };
  return {
    epsMember: flag(src.eps_member),
    employeeRate: rate(src.pf_ee_rate),
    employerRate: rate(src.pf_er_rate),
    edliExempted: flag(src.edli_exempted),
  };
}

/** PF figures of one month's payroll (the calculations summed). */
export function pfFigures(a: RunAmounts, member: PfMember): PfFigures {
  const employee = Math.round(a.pf_employee);
  const employer = Math.round(a.pf_employer);
  const contributing = employee + employer > 0;
  const epfWages = !contributing
    ? 0
    : employee > 0
      ? Math.round((a.pf_employee * 100) / member.employeeRate)
      : Math.round((a.pf_employer * 100) / member.employerRate);
  const capped = Math.min(epfWages, PF_WAGE_CEILING);
  const epsWages = member.epsMember ? capped : 0;
  const eps = Math.min(Math.round(epsWages * EPS_RATE), employer);
  return {
    gross: Math.round(a.gross_a),
    epfWages,
    epsWages,
    edliWages: capped,
    employee,
    employer,
    eps,
    employerEpf: employer - eps,
    edli: member.edliExempted ? 0 : Math.round(capped * EDLI_RATE),
    epfAdmin: Math.round(epfWages * EPF_ADMIN_RATE),
    edliAdmin: 0,
    ncp: num(a.lop_days),
    contributing,
  };
}

const KEYS = [
  'gross',
  'epfWages',
  'epsWages',
  'edliWages',
  'employee',
  'employer',
  'eps',
  'employerEpf',
  'edli',
  'epfAdmin',
  'edliAdmin',
] as const;

/**
 * The part of the month's PF on arrears. HRMS computes PF on the whole
 * month (arrears included), so the arrear part is the arrears' share of the
 * month's gross (LOP reversal lines / gross).
 */
export function arrearFigures(a: RunAmounts, member: PfMember): PfFigures {
  const full = pfFigures(a, member);
  const share = a.gross_a > 0 ? Math.min(1, Math.max(0, a.arrears / a.gross_a)) : 0;
  const scaled = { ...full, ncp: 0 };
  for (const key of KEYS) scaled[key] = Math.round(full[key] * share);
  scaled.employerEpf = scaled.employer - scaled.eps;
  scaled.contributing = full.contributing && share > 0;
  return scaled;
}

/** Figures of several months added (each month with its own ceiling). */
export function addFigures(list: PfFigures[]): PfFigures {
  const total: PfFigures = {
    gross: 0,
    epfWages: 0,
    epsWages: 0,
    edliWages: 0,
    employee: 0,
    employer: 0,
    eps: 0,
    employerEpf: 0,
    edli: 0,
    epfAdmin: 0,
    edliAdmin: 0,
    ncp: 0,
    contributing: false,
  };
  for (const f of list) {
    for (const key of KEYS) total[key] += f[key];
    total.ncp += f.ncp;
    total.contributing ||= f.contributing;
  }
  return total;
}

const cache = new WeakMap<RunRowData, PfFigures>();
/** The row's PF figures (its calculations of the month), cached per row. */
export function rowFigures(row: RunRowData): PfFigures {
  let hit = cache.get(row);
  if (!hit) {
    hit = pfFigures(row.a, pfMember(row.src));
    cache.set(row, hit);
  }
  return hit;
}

/** The months of the financial year up to the selected month (Form 6A). */
export function yearToMonth(period: RunPeriod): RunPeriod[] {
  const startYear = period.month < 4 ? period.year - 1 : period.year;
  const months: RunPeriod[] = [];
  for (let index = startYear * 12 + 3; index <= period.year * 12 + period.month - 1; index++)
    months.push({ year: Math.floor(index / 12), month: (index % 12) + 1 });
  return months;
}
