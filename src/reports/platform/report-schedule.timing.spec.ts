import { describe, expect, it } from 'vitest';
import { ReportScheduleFrequency } from './dto/report-schedule.dto';
import {
  dayOfMonthOptions,
  nextRunAt,
  offsetMinutes,
  scheduleSummary,
  timeLabel,
  timeOptions,
  timeZoneOptions,
  zonedTimeToUtc,
} from './report-schedule.timing';

const daily = {
  frequency: ReportScheduleFrequency.DAILY,
  run_time: '00:00',
  time_zone: 'Asia/Kolkata',
};

describe('schedule timing', () => {
  it('converts local wall time in a zone to UTC', () => {
    expect(zonedTimeToUtc(2026, 12, 17, 0, 0, 'Asia/Kolkata').toISOString()).toBe(
      '2026-12-16T18:30:00.000Z',
    );
    expect(offsetMinutes(new Date('2026-12-16T00:00:00Z'), 'Asia/Kolkata')).toBe(330);
  });

  it('daily: next local midnight in the schedule zone, strictly after now', () => {
    // 16 Dec 14:15 IST -> 17 Dec 00:00 IST (matches "Next triggers on 17 Dec, 2026 12:00 am").
    expect(nextRunAt(daily, new Date('2026-12-16T08:45:00Z')).toISOString()).toBe(
      '2026-12-16T18:30:00.000Z',
    );
    expect(nextRunAt(daily, new Date('2026-12-16T18:30:00Z')).toISOString()).toBe(
      '2026-12-17T18:30:00.000Z',
    );
  });

  it('weekly: the next matching weekday', () => {
    const monday = {
      ...daily,
      frequency: ReportScheduleFrequency.WEEKLY,
      run_time: '09:30',
      day_of_week: 1,
    };
    // Wed 16 Dec 2026 -> Mon 21 Dec 09:30 IST
    expect(nextRunAt(monday, new Date('2026-12-16T08:00:00Z')).toISOString()).toBe(
      '2026-12-21T04:00:00.000Z',
    );
  });

  it('monthly: clamps day 31 to the last day of short months', () => {
    const lastDay = {
      frequency: ReportScheduleFrequency.MONTHLY,
      run_time: '08:00',
      time_zone: 'UTC',
      day_of_month: 31,
    };
    expect(nextRunAt(lastDay, new Date('2027-02-01T00:00:00Z')).toISOString()).toBe(
      '2027-02-28T08:00:00.000Z',
    );
    expect(nextRunAt(lastDay, new Date('2027-02-28T08:00:00Z')).toISOString()).toBe(
      '2027-03-31T08:00:00.000Z',
    );
  });

  it('follows daylight saving changes', () => {
    const ny = {
      frequency: ReportScheduleFrequency.DAILY,
      run_time: '09:00',
      time_zone: 'America/New_York',
    };
    expect(nextRunAt(ny, new Date('2027-01-10T00:00:00Z')).toISOString()).toBe(
      '2027-01-10T14:00:00.000Z',
    );
    expect(nextRunAt(ny, new Date('2027-07-10T00:00:00Z')).toISOString()).toBe(
      '2027-07-10T13:00:00.000Z',
    );
  });

  it('builds the panel options and summary text', () => {
    expect(timeOptions()).toHaveLength(48);
    expect(timeOptions()[0]).toEqual({ value: '00:00', label: '12:00 AM' });
    expect(timeLabel('13:30')).toBe('01:30 PM');
    expect(dayOfMonthOptions()[30]).toEqual({ value: 31, label: '31st (or last day)' });
    expect(timeZoneOptions(new Date('2026-12-16T00:00:00Z'))).toContainEqual({
      value: 'Asia/Kolkata',
      label: '(UTC+05:30) Asia/Kolkata',
      offset_minutes: 330,
    });
    expect(scheduleSummary(daily, new Date('2026-12-16T18:30:00Z'))).toBe(
      'This report will be sent every day at 12:00 AM (Asia/Kolkata) starting December 17',
    );
    expect(
      scheduleSummary(
        { ...daily, frequency: ReportScheduleFrequency.WEEKLY, day_of_week: 1 },
        null,
      ),
    ).toBe('This report will be sent every Monday at 12:00 AM (Asia/Kolkata)');
  });
});

describe('schedule timing: several weekdays and nth weekday of the month', () => {
  // Fri 18 Dec 2026, 10:00 IST
  const now = new Date('2026-12-18T04:30:00Z');

  it('weekly on several days: the next selected weekday', () => {
    const monWedFri = {
      ...daily,
      frequency: ReportScheduleFrequency.WEEKLY,
      days_of_week: [5, 1, 3],
    };
    // Friday 00:00 has passed -> Monday 21 Dec 00:00 IST.
    expect(nextRunAt(monWedFri, now).toISOString()).toBe('2026-12-20T18:30:00.000Z');
    expect(scheduleSummary(monWedFri, null)).toBe(
      'This report will be sent every Monday, Wednesday and Friday at 12:00 AM (Asia/Kolkata)',
    );
  });

  it('weekly falls back to day_of_week when days_of_week is empty', () => {
    const tuesday = {
      ...daily,
      frequency: ReportScheduleFrequency.WEEKLY,
      day_of_week: 2,
      days_of_week: [],
    };
    expect(nextRunAt(tuesday, now).toISOString()).toBe('2026-12-21T18:30:00.000Z');
  });

  it('monthly on the first Monday', () => {
    const firstMonday = {
      ...daily,
      frequency: ReportScheduleFrequency.MONTHLY,
      week_of_month: 1,
      day_of_week: 1,
    };
    // December's first Monday (7 Dec) has passed -> Mon 4 Jan 2027.
    expect(nextRunAt(firstMonday, now).toISOString()).toBe('2027-01-03T18:30:00.000Z');
    expect(scheduleSummary(firstMonday, null)).toBe(
      'This report will be sent on the first Monday of every month at 12:00 AM (Asia/Kolkata)',
    );
  });

  it('monthly on the last Friday (week_of_month 5)', () => {
    const lastFriday = {
      ...daily,
      frequency: ReportScheduleFrequency.MONTHLY,
      week_of_month: 5,
      day_of_week: 5,
    };
    expect(nextRunAt(lastFriday, now).toISOString()).toBe('2026-12-24T18:30:00.000Z');
    // After 25 Dec: January 2027's last Friday is the 29th.
    expect(nextRunAt(lastFriday, new Date('2026-12-25T00:00:00Z')).toISOString()).toBe(
      '2027-01-28T18:30:00.000Z',
    );
  });

  it('monthly on the fourth Thursday', () => {
    const fourthThursday = {
      ...daily,
      frequency: ReportScheduleFrequency.MONTHLY,
      week_of_month: 4,
      day_of_week: 4,
    };
    // Thursdays in Dec 2026: 3, 10, 17, 24.
    expect(nextRunAt(fourthThursday, now).toISOString()).toBe('2026-12-23T18:30:00.000Z');
  });
});
