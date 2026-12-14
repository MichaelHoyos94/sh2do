import { DateTime } from 'luxon';
import type { Db } from '../../shared/db/prisma.js';
import { stringToDateColumn, stringToTimeColumn } from '../../shared/time.js';
import { recurrenceRepository } from './recurrence.repository.js';
import type { RecurrenceFrequency } from './recurrence.schemas.js';

/** Días por delante de hoy (o del inicio) que se materializan (R-04). */
export const HORIZON_DAYS = 180;

interface DateRule {
  frequency: RecurrenceFrequency;
  startsOn: Date;
  endsBefore: Date | null;
  anchorDayOfMonth: number | null;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' });

/** Fecha local de la ocurrencia `n` (n ≥ 1), según R-03. */
export function occurrenceDate(rule: DateRule, n: number): string {
  const start = asDate(iso(rule.startsOn));
  if (rule.frequency === 'daily') return start.plus({ days: n - 1 }).toISODate()!;
  if (rule.frequency === 'weekly') return start.plus({ days: 7 * (n - 1) }).toISODate()!;
  // Desde el ancla fija, no desde la fecha anterior: 31-ene → 28-feb → 31-mar (D-04).
  const month = start.startOf('month').plus({ months: n - 1 });
  return month.set({ day: Math.min(rule.anchorDayOfMonth!, month.daysInMonth!) }).toISODate()!;
}

/** Ocurrencias desde `fromSeq` con fecha anterior a `until` y a `endsBefore` (ambos exclusivos). */
export function datesUntil(rule: DateRule, fromSeq: number, until: string) {
  const end = rule.endsBefore && iso(rule.endsBefore);
  const limit = end && end < until ? end : until;
  const out: { sequenceNo: number; date: string }[] = [];
  for (let n = fromSeq; ; n++) {
    const date = occurrenceDate(rule, n);
    if (date >= limit) return out;
    out.push({ sequenceNo: n, date });
  }
}

/** Primera fecha que ya no se materializa: `max(inicio, hoy)` + 180 días. */
export const horizonEnd = (startsOn: Date, today: string) => {
  const start = iso(startsOn);
  return asDate(start > today ? start : today)
    .plus({ days: HORIZON_DAYS })
    .toISODate()!;
};

export const recurrenceService = {
  createRule: (
    db: Db,
    data: {
      taskId: number;
      frequency: RecurrenceFrequency;
      startsOn: string;
      endsBefore: string | null;
      timeOfDay: string | null;
      timezone: string;
    },
  ) =>
    recurrenceRepository.create(db, {
      taskId: data.taskId,
      frequency: data.frequency,
      startsOn: stringToDateColumn(data.startsOn)!,
      endsBefore: stringToDateColumn(data.endsBefore),
      anchorDayOfMonth: data.frequency === 'monthly' ? Number(data.startsOn.slice(8)) : null,
      timeOfDay: stringToTimeColumn(data.timeOfDay),
      timezone: data.timezone,
    }),

  async findByTaskIds(taskIds: number[]) {
    const rules = taskIds.length ? await recurrenceRepository.findByTaskIds(taskIds) : [];
    return new Map(rules.map((r) => [r.taskId, r]));
  },

  /** `today` con un día de margen: las zonas van de UTC-12 a UTC+14, y cada regla recalcula con la suya. */
  listOpenRules: (now: Date) =>
    recurrenceRepository.listOpen(
      stringToDateColumn(
        DateTime.fromJSDate(now, { zone: 'utc' }).minus({ days: 1 }).toISODate()!,
      )!,
    ),
};
