// src/common/utility.ts
import * as bcrypt from 'bcrypt';
import { ShifTime } from './interface';
import { FlowStages, PlanApplicabilityCriteriaType } from './enum';
import {
  LeavePlanApplicabilityRuleResponse,
  LeavePlanLeaveTypeApprovalResponse,
} from './classes';

const BCRYPT_SALT_ROUNDS = 10;

/**
 * Generates a numeric One-Time Password (OTP) of a given length.
 *
 * @param length - Length of the OTP (default: 6)
 * @returns A numeric OTP string
 */
export const generateOTP = (length: number = 6): string => {
  const min = Math.pow(10, length - 1);
  const max = Math.pow(10, length) - 1;
  return Math.floor(Math.random() * (max - min + 1) + min).toString();
};

/**
 * Hashes a string using bcrypt.
 *
 * @param str - Plain text string to hash
 * @returns Hashed string
 */
export const hashString = async (str: string): Promise<string> => {
  return await bcrypt.hash(str, BCRYPT_SALT_ROUNDS);
};

/**
 * Compares a plain string with a bcrypt hashed value.
 *
 * @param plainPassword - Plain text value
 * @param storedHashedPassword - Previously hashed value
 * @returns True if match, otherwise false
 */
export const compareHash = async (
  plainPassword: string,
  storedHashedPassword: string,
): Promise<boolean> => {
  return await bcrypt.compare(plainPassword, storedHashedPassword);
};

/**
 * Generates a random prefixed code.
 *
 * @example
 * generatePrefixedCode('EMP', 4) => EMP_0421
 *
 * @param prefix - Prefix string
 * @param digits - Number of random digits (default: 4)
 * @returns Prefixed random code
 */
export const generatePrefixedCode = (prefix: string, digits = 4): string => {
  const normalizedPrefix = prefix.trim().toUpperCase();
  const sanitizedDigits = Math.max(1, digits);
  const maxExclusive = Math.pow(10, sanitizedDigits);
  const randomNumber = Math.floor(Math.random() * maxExclusive);
  const formattedNumber = randomNumber
    .toString()
    .padStart(sanitizedDigits, '0');

  return `${normalizedPrefix}_${formattedNumber}`;
};

/**
 * Calculates the duration of a work shift in minutes.
 * Handles overnight shifts (e.g., 22:00 → 07:00).
 *
 * @param shift - Shift start and end time
 * @returns Shift duration in minutes
 */
export function shiftDuration(shift: ShifTime): number {
  const [startHours, startMinutes] = shift.start.split(':').map(Number);
  const [endHours, endMinutes] = shift.end.split(':').map(Number);

  const startDate = new Date();
  startDate.setHours(startHours, startMinutes, 0, 0);

  const endDate = new Date();
  endDate.setHours(endHours, endMinutes, 0, 0);

  // If overnight shift
  if (endDate <= startDate) {
    endDate.setDate(endDate.getDate() + 1);
  }

  const diffMs = endDate.getTime() - startDate.getTime();
  return Math.floor(diffMs / 60000); // Convert ms to minutes
}

export const DEFAULT_BUSINESS_TIME_ZONE = 'Asia/Kolkata';

/**
 * Returns the calendar date (YYYY-MM-DD) in the given time zone. Unlike
 * `new Date().toISOString().slice(0, 10)`, this does not lag a day behind
 * between local midnight and midnight UTC.
 */
export function getTodayDateString(
  timeZone: string = DEFAULT_BUSINESS_TIME_ZONE,
  now: Date = new Date(),
): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Returns the start and end timestamps of the current day.
 *
 * @returns Object containing start and end Date
 */
export function getTodayRange(): { start: Date; end: Date } {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  return { start, end };
}

/**
 * Replaces placeholders in a template string using provided parameters.
 *
 * @example
 * renderTemplate("Hello {{name}}", { name: "John" })
 *
 * @param templateHtml - Template containing {{KEY}} placeholders
 * @param params - Key-value pairs for replacement
 * @returns Rendered string
 */
export function renderTemplate(
  templateHtml: string,
  params: Record<string, string | number>,
): string {
  return templateHtml.replace(/\{\{?\s*(\w+)\s*\}\}?/g, (_, key) => {
    return params[key] !== undefined ? String(params[key]) : '';
  });
}

/**
 * Generates default flow stages with all values set to false.
 *
 * @returns Object containing all flow stages mapped to false
 */
export function generateDefaultStages(): Record<string, boolean> {
  // stage as auto complete stages
  const completedStages = [FlowStages.AADHAAR_CARD];
  return Object.values(FlowStages).reduce(
    (acc, stage) => {
      acc[stage] = completedStages.includes(stage);
      return acc;
    },
    {} as Record<FlowStages, boolean>,
  );
}

/**
 * Calculates the number of days in the current month.
 *
 * @param date - Reference date (default: current date)
 * @returns Total number of days in the month
 */
export function getDaysInCurrentMonth(date = new Date()): number {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

export function generateAlphanumericCode(length = 6): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function formatLeavePlanElagibilitiesResponse(
  applicabilityRules: {
    criteria_type: PlanApplicabilityCriteriaType;
    criteria_value_id: string | number;
  }[],
): LeavePlanApplicabilityRuleResponse[] {
  const obj: Record<string, (string | number)[]> = {};

  applicabilityRules.forEach((rule) => {
    if (!obj[rule.criteria_type]) {
      obj[rule.criteria_type] = [];
    }
    obj[rule.criteria_type].push(rule.criteria_value_id);
  });

  return Object.entries(obj).map(([criteria_type, criteria_value_ids]) => ({
    criteria_type: criteria_type as PlanApplicabilityCriteriaType,
    criteria_value_ids,
  }));
}

export function formatLeavePlanApprovalResponse(
  applicabilityRules: {
    criteria_type: PlanApplicabilityCriteriaType;
    criteria_value_id: string | number;
  }[],
): LeavePlanLeaveTypeApprovalResponse[] {
  const approval_role_ids: string[] = [];
  const approver_user_ids: string[] = [];

  applicabilityRules.forEach((rule) => {
    if (rule.criteria_type === PlanApplicabilityCriteriaType.ROLE) {
      approval_role_ids.push(String(rule.criteria_value_id));
    } else if (rule.criteria_type === PlanApplicabilityCriteriaType.USER) {
      approver_user_ids.push(String(rule.criteria_value_id));
    }
  });

  return [
    {
      approval_role_ids,
      approver_user_ids,
    },
  ];
}

export function calculateLeaveDays(startDate: Date, endDate: Date): number {
  return (
    Math.round(
      (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24),
    ) + 1
  );
}

/**
 * Builds a minimal single-page PDF (as a Buffer) containing the given lines of
 * plain text. Not a full PDF renderer - intended for lightweight, dependency-free
 * document generation (e.g. payslips) where a real templated PDF isn't required.
 *
 * @param lines - Lines of text to render top-to-bottom on the page
 * @returns PDF file contents as a Buffer
 */
export function createSimplePdf(lines: string[]): Buffer {
  const escapePdfText = (value: string) =>
    value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content = [
    'BT',
    '/F1 12 Tf',
    '50 790 Td',
    ...lines.flatMap((line, index) => [
      index === 0 ? '' : '0 -18 Td',
      `(${escapePdfText(line)}) Tj`,
    ]),
    'ET',
  ]
    .filter(Boolean)
    .join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];

  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return Buffer.from(pdf);
}
/**
 * Strips the IPv4-mapped IPv6 prefix (e.g. "::ffff:127.0.0.1" -> "127.0.0.1")
 * that Node/Express commonly report for IPv4 connections.
 */
function normalizeIp(ip: string): string {
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

function ipv4ToLong(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;

  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    result = (result << 8) + octet;
  }
  return result >>> 0;
}

/**
 * Checks whether a client IP matches any entry in a list of allowed IPv4
 * addresses/CIDR ranges (e.g. "203.0.113.10" or "203.0.113.0/24").
 */
export function isIpAllowedByRestrictions(
  clientIp: string | undefined | null,
  allowedEntries: string[],
): boolean {
  if (!clientIp || !allowedEntries?.length) return false;

  const ip = normalizeIp(clientIp.trim());
  const ipLong = ipv4ToLong(ip);

  for (const raw of allowedEntries) {
    const entry = normalizeIp((raw ?? '').trim());
    if (!entry) continue;

    if (!entry.includes('/')) {
      if (entry === ip) return true;
      continue;
    }

    const [network, prefixStr] = entry.split('/');
    const prefix = Number(prefixStr);
    const networkLong = ipv4ToLong(network);
    if (
      ipLong === null ||
      networkLong === null ||
      !Number.isInteger(prefix) ||
      prefix < 0 ||
      prefix > 32
    ) {
      continue;
    }

    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    if ((ipLong & mask) === (networkLong & mask)) return true;
  }

  return false;
}
