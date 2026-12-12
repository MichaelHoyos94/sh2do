import { z } from 'zod';
import { reminderInstant } from '../../shared/time.js';

export const MAX_REMINDERS = 3;
export const MAX_MINUTES_BEFORE = 43_200; // 30 días (D-07)

const INVALID_MESSAGE = 'Indica una anticipación válida.';
const RANGE_MESSAGE = 'La anticipación debe estar entre 0 minutos y 30 días.';

const minutesBefore = z
  .number({ error: INVALID_MESSAGE })
  .int(INVALID_MESSAGE)
  .min(0, RANGE_MESSAGE)
  .max(MAX_MINUTES_BEFORE, RANGE_MESSAGE);

/** `noun` solo cambia el mensaje del máximo: "por pendiente" / "por plan". */
export const remindersBodySchema = (noun: 'pendiente' | 'plan') =>
  z.strictObject({
    reminders: z
      .array(z.strictObject({ minutesBefore }), { error: 'Los recordatorios deben ser una lista.' })
      .check((ctx) => {
        const list = ctx.value;
        const message =
          list.length > MAX_REMINDERS
            ? `Máximo ${MAX_REMINDERS} recordatorios por ${noun}.`
            : new Set(list.map((r) => r.minutesBefore)).size !== list.length
              ? 'No repitas la misma anticipación.'
              : null;
        if (message) ctx.issues.push({ code: 'custom', input: list, message });
      }),
  });
export type SetRemindersInput = z.output<ReturnType<typeof remindersBodySchema>>;

/** Lo que `reminders` necesita de la ocurrencia: no conoce el módulo `tasks`. */
export interface ReminderOccurrence {
  id: number;
  scheduledAtUtc: Date | null;
  timezone: string;
  status: 'pending' | 'in_progress' | 'completed';
}

/** Lo que `reminders` necesita para revalidar un aviso (R-05). */
export type ReminderTargetState = Pick<
  ReminderOccurrence,
  'status' | 'scheduledAtUtc' | 'timezone'
>;

/** Lo que `reminders` necesita del plan: no conoce el módulo `plans`. */
export interface ReminderPlanTarget {
  status: 'active' | 'cancelled';
  startsAtUtc: Date;
  timezone: string;
}

export interface ReminderDto {
  minutesBefore: number;
  remindAt: string;
}

/** Solo los activos, de menor a mayor anticipación. Sin instante del pendiente no hay recordatorios. */
export function toReminderDtos(
  settings: { minutesBefore: number; enabled: boolean }[],
  occurrence: Pick<ReminderOccurrence, 'scheduledAtUtc' | 'timezone'>,
): ReminderDto[] {
  const { scheduledAtUtc, timezone } = occurrence;
  if (!scheduledAtUtc) return [];
  return settings
    .filter((s) => s.enabled)
    .map((s) => s.minutesBefore)
    .sort((a, b) => a - b)
    .map((m) => ({
      minutesBefore: m,
      remindAt: reminderInstant(scheduledAtUtc, timezone, m).toISOString(),
    }));
}
