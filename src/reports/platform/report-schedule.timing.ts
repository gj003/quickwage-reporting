/**
 * Schedule timing in the schedule's own IANA time zone, using only Intl
 * (no extra dependency). DST gaps resolve to the next valid local time.
 */
import { ReportScheduleFrequency, type ReportScheduleTiming } from './dto/report-schedule.dto';

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function localParts(date: Date, timeZone: string): LocalParts {
  const parts = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(date)
      .map((p) => [p.type, Number(p.value)]),
  );
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
  };
}

/** Offset of `timeZone` from UTC at `date`, in minutes (e.g. +330 for India). */
export function offsetMinutes(date: Date, timeZone: string): number {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return Math.round((asUtc - Math.floor(date.getTime() / 60_000) * 60_000) / 60_000);
}

/** The instant a local wall-clock time occurs in `timeZone`. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - offsetMinutes(new Date(guess), timeZone) * 60_000;
  const second = guess - offsetMinutes(new Date(first), timeZone) * 60_000;
  return new Date(second);
}

const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The first run strictly after `after`. */
export function nextRunAt(timing: ReportScheduleTiming, after: Date): Date {
  const [hour, minute] = timing.run_time.split(':').map(Number);
  const start = localParts(after, timing.time_zone);
  for (let i = 0; i < 400; i++) {
    const day = new Date(Date.UTC(start.year, start.month - 1, start.day + i));
    const year = day.getUTCFullYear();
    const month = day.getUTCMonth() + 1;
    const date = day.getUTCDate();
    if (
      timing.frequency === ReportScheduleFrequency.WEEKLY &&
      day.getUTCDay() !== timing.day_of_week
    )
      continue;
    if (
      timing.frequency === ReportScheduleFrequency.MONTHLY &&
      date !== Math.min(timing.day_of_month ?? 1, daysInMonth(year, month))
    )
      continue;
    const candidate = zonedTimeToUtc(year, month, date, hour, minute, timing.time_zone);
    if (candidate.getTime() > after.getTime()) return candidate;
  }
  throw new Error('Could not compute the next schedule run.');
}

/** "00:30" -> "12:30 AM" */
export function timeLabel(value: string): string {
  const [hour, minute] = value.split(':').map(Number);
  const suffix = hour < 12 ? 'AM' : 'PM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${suffix}`;
}

/** Every 30 minutes, as in the Time dropdown. */
export function timeOptions() {
  return Array.from({ length: 48 }, (_, i) => {
    const value = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
    return { value, label: timeLabel(value) };
  });
}

const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

export function dayOfMonthOptions() {
  return Array.from({ length: 31 }, (_, i) => ({
    value: i + 1,
    label: i + 1 > 28 ? `${ordinal(i + 1)} (or last day)` : ordinal(i + 1),
  }));
}

const offsetLabel = (minutes: number) => {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
};

/** ICU still lists some zones under legacy names; show the current IANA names. */
const CURRENT_ZONE_NAMES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'America/Godthab': 'America/Nuuk',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
};

/** All IANA zones the runtime knows, sorted by current offset, labelled like "(UTC+05:30) Asia/Kolkata". */
export function timeZoneOptions(now = new Date()) {
  const zones = (Intl as unknown as { supportedValuesOf(key: string): string[] }).supportedValuesOf(
    'timeZone',
  );
  return [...new Set(zones.map((zone) => CURRENT_ZONE_NAMES[zone] ?? zone))]
    .map((value) => {
      const offset_minutes = offsetMinutes(now, value);
      return { value, label: `(${offsetLabel(offset_minutes)}) ${value}`, offset_minutes };
    })
    .sort((a, b) => a.offset_minutes - b.offset_minutes || a.value.localeCompare(b.value));
}

/** "This report will be sent every day at 12:00 AM (Asia/Kolkata) starting December 17" */
export function scheduleSummary(
  timing: ReportScheduleTiming,
  next: Date | null | undefined,
): string {
  const when =
    timing.frequency === ReportScheduleFrequency.WEEKLY
      ? `every ${WEEKDAYS[timing.day_of_week ?? 0]}`
      : timing.frequency === ReportScheduleFrequency.MONTHLY
        ? `on the ${ordinal(timing.day_of_month ?? 1)} of every month${(timing.day_of_month ?? 1) > 28 ? ' (or its last day)' : ''}`
        : 'every day';
  const base = `This report will be sent ${when} at ${timeLabel(timing.run_time)} (${timing.time_zone})`;
  if (!next) return base;
  const local = localParts(next, timing.time_zone);
  return `${base} starting ${MONTHS[local.month - 1]} ${local.day}`;
}
