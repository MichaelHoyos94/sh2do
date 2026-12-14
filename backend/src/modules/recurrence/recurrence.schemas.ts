import { z } from 'zod';
import { isCalendarDate } from '../../shared/time.js';

export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly'] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

/** Fecha local `YYYY-MM-DD` con los mensajes del contrato (también la usa `tasks`). */
export const localDate = z
  .string({ error: 'La fecha debe ser texto con formato AAAA-MM-DD.' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Escribe la fecha con formato AAAA-MM-DD.')
  .refine(isCalendarDate, 'Esa fecha no existe en el calendario.');

export const recurrenceInputSchema = z.strictObject({
  frequency: z.enum(RECURRENCE_FREQUENCIES, { error: 'Elige una repetición válida.' }),
  endsBefore: localDate.nullable().optional(),
});
export type RecurrenceInput = z.output<typeof recurrenceInputSchema>;

export interface RecurrenceDto {
  frequency: RecurrenceFrequency;
  startsOn: string;
  endsBefore: string | null;
  nextDates: string[];
}
