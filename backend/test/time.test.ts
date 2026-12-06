import { describe, expect, it } from 'vitest';
import {
  dateColumnToString,
  formatLocalDateTime,
  reminderInstant,
  stringToDateColumn,
  stringToTimeColumn,
  timeColumnToString,
  toUtcInstant,
} from '../src/shared/time.js';

describe('toUtcInstant', () => {
  it('converts a local date and time to UTC with a negative offset (America/Bogota, UTC-5)', () => {
    expect(toUtcInstant('2026-11-28', '18:30', 'America/Bogota')?.toISOString()).toBe(
      '2026-11-28T23:30:00.000Z',
    );
  });

  it('converts with a positive offset and a different day (Asia/Tokyo, UTC+9)', () => {
    expect(toUtcInstant('2026-11-28', '03:00', 'Asia/Tokyo')?.toISOString()).toBe(
      '2026-11-27T18:00:00.000Z',
    );
  });

  it('uses the offset in force on that date (daylight saving time)', () => {
    expect(toUtcInstant('2026-01-15', '12:00', 'America/New_York')?.toISOString()).toBe(
      '2026-01-15T17:00:00.000Z',
    );
    expect(toUtcInstant('2026-07-15', '12:00', 'America/New_York')?.toISOString()).toBe(
      '2026-07-15T16:00:00.000Z',
    );
  });

  it('moves a time skipped by the clock change forward to the first valid hour', () => {
    // 2026-03-08 02:30 no existe en Nueva York: los relojes saltan de 02:00 a 03:00 (UTC-4).
    expect(toUtcInstant('2026-03-08', '02:30', 'America/New_York')?.toISOString()).toBe(
      '2026-03-08T07:30:00.000Z',
    );
  });

  it('returns null without a date or without a time', () => {
    expect(toUtcInstant(null, null, 'America/Bogota')).toBeNull();
    expect(toUtcInstant('2026-11-28', null, 'America/Bogota')).toBeNull();
    expect(toUtcInstant(null, '18:30', 'America/Bogota')).toBeNull();
  });

  it('fails loudly on an invalid zone instead of guessing', () => {
    expect(() => toUtcInstant('2026-11-28', '18:30', 'Not/AZone')).toThrow();
  });
});

describe('DATE and TIME column helpers', () => {
  it('round-trips YYYY-MM-DD and HH:mm through the Prisma representation', () => {
    expect(dateColumnToString(stringToDateColumn('2026-02-28'))).toBe('2026-02-28');
    expect(timeColumnToString(stringToTimeColumn('07:05'))).toBe('07:05');
  });

  it('keeps null as null', () => {
    expect(stringToDateColumn(null)).toBeNull();
    expect(stringToTimeColumn(null)).toBeNull();
    expect(dateColumnToString(null)).toBeNull();
    expect(timeColumnToString(null)).toBeNull();
  });
});

describe('reminderInstant', () => {
  // 2027-03-14 es el cambio de horario en Nueva York: 02:00 -> 03:00 (UTC-5 -> UTC-4).
  const scheduled = new Date('2027-03-14T13:00:00Z'); // 09:00 locales (UTC-4)

  it('keeps the local hour for whole days across a clock change', () => {
    expect(reminderInstant(scheduled, 'America/New_York', 1440).toISOString()).toBe(
      '2027-03-13T14:00:00.000Z', // 09:00 locales del día anterior (UTC-5)
    );
  });

  it('subtracts exact minutes for anything that is not whole days', () => {
    expect(reminderInstant(scheduled, 'America/New_York', 60).toISOString()).toBe(
      '2027-03-14T12:00:00.000Z',
    );
    // 20 h antes cruza el cambio: son 20 h reales, no 20 h de reloj.
    expect(reminderInstant(scheduled, 'America/New_York', 1200).toISOString()).toBe(
      '2027-03-13T17:00:00.000Z',
    );
    expect(reminderInstant(scheduled, 'America/New_York', 0)).toEqual(scheduled);
  });

  it('subtracts calendar days across a month end', () => {
    // 01-03-2027 09:00 en Bogotá; 2027 no es bisiesto.
    const first = new Date('2027-03-01T14:00:00Z');
    expect(reminderInstant(first, 'America/Bogota', 1440).toISOString()).toBe(
      '2027-02-28T14:00:00.000Z',
    );
    // 01-03-2028 (bisiesto) -> 29-02.
    expect(
      reminderInstant(new Date('2028-03-01T14:00:00Z'), 'America/Bogota', 1440).toISOString(),
    ).toBe('2028-02-29T14:00:00.000Z');
  });
});

describe('formatLocalDateTime', () => {
  it('formats the date in Spanish and the time in the given zone, crossing the day', () => {
    const instant = new Date('2026-12-05T20:00:00Z');
    expect(formatLocalDateTime(instant, 'America/Bogota')).toEqual({
      date: '5 de diciembre de 2026',
      time: '15:00',
    });
    expect(formatLocalDateTime(instant, 'Asia/Tokyo')).toEqual({
      date: '6 de diciembre de 2026',
      time: '05:00',
    });
  });
});
