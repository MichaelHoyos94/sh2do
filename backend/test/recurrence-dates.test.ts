import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import {
  datesUntil,
  horizonEnd,
  occurrenceDate,
} from '../src/modules/recurrence/recurrence.service.js';

const rule = (
  frequency: 'daily' | 'weekly' | 'monthly',
  startsOn: string,
  endsBefore: string | null = null,
) => ({
  frequency,
  startsOn: new Date(`${startsOn}T00:00:00Z`),
  endsBefore: endsBefore ? new Date(`${endsBefore}T00:00:00Z`) : null,
  anchorDayOfMonth: frequency === 'monthly' ? Number(startsOn.slice(8)) : null,
});

const dates = (r: ReturnType<typeof rule>, until: string, from = 1) =>
  datesUntil(r, from, until).map((o) => o.date);

describe('recurrence calendar (R-03)', () => {
  it('CA-01: daily gives consecutive days', () => {
    expect(dates(rule('daily', '2027-02-27'), '2027-03-02')).toEqual([
      '2027-02-27',
      '2027-02-28',
      '2027-03-01',
    ]);
  });

  it('CA-01 D-03: weekly always falls on the weekday of the start', () => {
    const result = dates(rule('weekly', '2027-01-07'), '2027-02-10');

    expect(result).toEqual(['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28', '2027-02-04']);
    expect(result.every((d) => DateTime.fromISO(d).weekday === 4)).toBe(true); // jueves
  });

  it('CA-01: monthly falls on the day of the start', () => {
    expect(dates(rule('monthly', '2027-01-15'), '2027-04-16')).toEqual([
      '2027-01-15',
      '2027-02-15',
      '2027-03-15',
      '2027-04-15',
    ]);
  });

  it('CA-03 D-04: from the 31st it clamps to month end and returns to the 31st', () => {
    expect(dates(rule('monthly', '2027-01-31'), '2027-06-01')).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
    ]);
  });

  it('CA-03: February has 29 days in a leap year', () => {
    expect(dates(rule('monthly', '2028-01-31'), '2028-03-01')).toEqual([
      '2028-01-31',
      '2028-02-29',
    ]);
  });

  it('CA-03: a series starting on the 30th never moves to the 31st', () => {
    expect(dates(rule('monthly', '2027-01-30'), '2027-06-01')).toEqual([
      '2027-01-30',
      '2027-02-28',
      '2027-03-30',
      '2027-04-30',
      '2027-05-30',
    ]);
  });

  it('CA-02 D-02: endsBefore is exclusive', () => {
    expect(dates(rule('daily', '2027-03-01', '2027-03-04'), '2028-01-01')).toEqual([
      '2027-03-01',
      '2027-03-02',
      '2027-03-03',
    ]);
  });

  it('resumes from a later sequence number with a stable numbering', () => {
    expect(datesUntil(rule('daily', '2027-03-01'), 3, '2027-03-05')).toEqual([
      { sequenceNo: 3, date: '2027-03-03' },
      { sequenceNo: 4, date: '2027-03-04' },
    ]);
    expect(occurrenceDate(rule('monthly', '2027-01-31'), 2)).toBe('2027-02-28');
  });

  it('R-04: the horizon is 180 days from the later of start and today', () => {
    expect(horizonEnd(new Date('2027-01-10T00:00:00Z'), '2027-01-01')).toBe('2027-07-09');
    expect(horizonEnd(new Date('2027-01-01T00:00:00Z'), '2027-01-10')).toBe('2027-07-09');
  });
});
