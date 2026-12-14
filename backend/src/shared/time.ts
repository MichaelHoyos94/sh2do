import { DateTime } from 'luxon';

/**
 * Instante UTC de una fecha y hora locales en una zona IANA.
 * Sin fecha o sin hora no hay instante: devuelve `null`.
 *
 * Si la hora no existe en esa zona (salto de cambio de horario, p. ej. 02:30 el día
 * que los relojes pasan de 02:00 a 03:00), Luxon la adelanta a la primera hora válida.
 * Se acepta ese comportamiento a propósito: nunca se rechaza un pendiente por un salto
 * del calendario, y los recordatorios (STD-15) parten de este mismo instante.
 */
export function toUtcInstant(date: string | null, time: string | null, zone: string): Date | null {
  if (!date || !time) return null;
  const local = DateTime.fromISO(`${date}T${time}`, { zone });
  if (!local.isValid) throw new Error(`Invalid local date/time or zone: ${local.invalidReason}`);
  return local.toUTC().toJSDate();
}

/** `YYYY-MM-DD` que existe en el calendario (rechaza 2026-02-30). */
export const isCalendarDate = (value: string) => {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

/** `YYYY-MM-DD` de una columna DATE de Prisma (medianoche UTC). */
export const dateColumnToString = (value: Date | null): string | null =>
  value ? value.toISOString().slice(0, 10) : null;

/** `HH:mm` de una columna TIME de Prisma (1970-01-01 a esa hora, en UTC). */
export const timeColumnToString = (value: Date | null): string | null =>
  value ? value.toISOString().slice(11, 16) : null;

/** Valor para una columna DATE de Prisma a partir de `YYYY-MM-DD`. */
export const stringToDateColumn = (value: string | null): Date | null =>
  value ? new Date(`${value}T00:00:00.000Z`) : null;

/** Valor para una columna TIME de Prisma a partir de `HH:mm`. */
export const stringToTimeColumn = (value: string | null): Date | null =>
  value ? new Date(`1970-01-01T${value}:00.000Z`) : null;

const MINUTES_PER_DAY = 1440;

/**
 * Instante de un recordatorio (STD-15 R-06). Un múltiplo de 1440 min resta días de calendario
 * en la zona de la ocurrencia ("1 día antes" conserva la hora local aunque cambie el horario);
 * el resto resta minutos reales.
 */
export function reminderInstant(scheduledAtUtc: Date, zone: string, minutesBefore: number): Date {
  const at = DateTime.fromJSDate(scheduledAtUtc, { zone });
  const before =
    minutesBefore % MINUTES_PER_DAY === 0
      ? at.minus({ days: minutesBefore / MINUTES_PER_DAY })
      : at.minus({ minutes: minutesBefore });
  return before.toJSDate();
}

/** Un aviso con más de 2 h de retraso ya es obsoleto y no se entrega ni se envía (D-12, RN-REM-3). */
export const REMINDER_MAX_LATE_MS = 2 * 60 * 60 * 1000;

/** Fecha y hora legibles en español, en la zona indicada: "5 de diciembre de 2026" y "10:00". */
export function formatLocalDateTime(instant: Date, zone: string): { date: string; time: string } {
  const local = DateTime.fromJSDate(instant, { zone }).setLocale('es');
  return { date: local.toFormat("d 'de' MMMM 'de' yyyy"), time: local.toFormat('HH:mm') };
}

/** `YYYY-MM-DD` de "hoy" en la zona dada. */
export const todayIn = (zone: string, now: Date): string =>
  DateTime.fromJSDate(now, { zone }).toISODate()!;
