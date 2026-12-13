import { z } from 'zod';
import type { Plan } from '../../generated/prisma/client.js';
import { dateColumnToString, isCalendarDate, timeColumnToString } from '../../shared/time.js';

export const TITLE_MAX = 200;
export const LOCATION_MAX = 255;
export const TEXT_MAX = 5000;
const MAX_INT = 2_147_483_647; // el id es INT en MySQL

const title = z
  .string({ error: 'El título es obligatorio.' })
  .trim()
  .min(1, 'El título es obligatorio.')
  .max(TITLE_MAX, `El título no puede superar los ${TITLE_MAX} caracteres.`);

// Un opcional vacío tras recortar se guarda como null (R-03).
const optionalText = (label: string, max: number) =>
  z
    .string({ error: `${label} debe ser texto.` })
    .trim()
    .max(max, `${label} no puede superar los ${max} caracteres.`)
    .nullable()
    .transform((v) => (v === '' ? null : v))
    .optional();

const startDate = z
  .string({ error: 'La fecha es obligatoria, con formato AAAA-MM-DD.' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'Escribe la fecha con formato AAAA-MM-DD.', abort: true })
  .refine(isCalendarDate, 'Esa fecha no existe en el calendario.');

const startTime = z
  .string({ error: 'La hora es obligatoria, con formato HH:mm.' })
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Escribe la hora con formato HH:mm (24 horas).');

const optionalFields = {
  locationText: optionalText('La ubicación', LOCATION_MAX),
  description: optionalText('La descripción', TEXT_MAX),
  notes: optionalText('Las notas', TEXT_MAX),
};

export const createPlanSchema = z.strictObject({ title, startDate, startTime, ...optionalFields });
export type CreatePlanInput = z.output<typeof createPlanSchema>;

// R-11: todo opcional; título, fecha y hora no aceptan null.
export const updatePlanSchema = z.strictObject({
  title: title.optional(),
  startDate: startDate.optional(),
  startTime: startTime.optional(),
  ...optionalFields,
});
export type UpdatePlanInput = z.output<typeof updatePlanSchema>;

export const planIdParamSchema = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number)
  .pipe(z.number().max(MAX_INT));

export type PlanState = 'active' | 'cancelled' | 'finished';

/** Derivado, sin job de archivado (R-08, D-11): cancelado gana a finalizado. */
export const planState = (plan: Pick<Plan, 'status' | 'startsAtUtc'>, now: Date): PlanState =>
  plan.status === 'cancelled' ? 'cancelled' : now >= plan.startsAtUtc ? 'finished' : 'active';

/** Lista blanca para quien llega por el enlace: sin ids, creador ni participantes. `details` solo con sesión. */
export function toSharedPlanDto(plan: Plan, now: Date, withDetails: boolean) {
  return {
    title: plan.title,
    startDate: dateColumnToString(plan.startLocalDate)!,
    startTime: timeColumnToString(plan.startLocalTime)!,
    timezone: plan.timezone,
    startsAt: plan.startsAtUtc.toISOString(),
    locationText: plan.locationText,
    state: planState(plan, now),
    details: withDetails ? { description: plan.description, notes: plan.notes } : null,
  };
}

const cursorMessage = 'El cursor no es válido.';
const limitMessage = 'El límite debe ser un entero entre 1 y 100.';

const pagination = {
  cursor: z
    .string()
    .regex(/^[1-9]\d{0,9}$/, cursorMessage)
    .transform(Number)
    .pipe(z.number().max(MAX_INT, cursorMessage))
    .optional(),
  limit: z
    .string()
    .regex(/^\d+$/, limitMessage)
    .transform(Number)
    .pipe(z.number().min(1, limitMessage).max(100, limitMessage))
    .default(20),
};

export const listMyPlansQuerySchema = z.strictObject({
  role: z
    .enum(['all', 'created', 'attending'], { error: 'Elige «all», «created» o «attending».' })
    .default('all'),
  ...pagination,
});
export type ListMyPlansQuery = z.output<typeof listMyPlansQuerySchema>;

export const listPlanHistoryQuerySchema = z.strictObject(pagination);
export type ListPlanHistoryQuery = z.output<typeof listPlanHistoryQuerySchema>;

export function toMyPlanItemDto(plan: Plan, isCreator: boolean) {
  return {
    id: plan.id,
    title: plan.title,
    startDate: dateColumnToString(plan.startLocalDate)!,
    startTime: timeColumnToString(plan.startLocalTime)!,
    timezone: plan.timezone,
    startsAt: plan.startsAtUtc.toISOString(),
    locationText: plan.locationText,
    isCreator,
  };
}

export function toPlanHistoryItemDto(plan: Plan, isCreator: boolean, now: Date) {
  return {
    ...toMyPlanItemDto(plan, isCreator),
    state: planState(plan, now) as 'cancelled' | 'finished',
  };
}

export function toPlanDto(plan: Plan, now: Date, isCreator: boolean) {
  return {
    id: plan.id,
    title: plan.title,
    description: plan.description,
    notes: plan.notes,
    locationText: plan.locationText,
    startDate: dateColumnToString(plan.startLocalDate)!,
    startTime: timeColumnToString(plan.startLocalTime)!,
    timezone: plan.timezone,
    startsAt: plan.startsAtUtc.toISOString(),
    state: planState(plan, now),
    cancelledAt: plan.cancelledAt?.toISOString() ?? null,
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
    isCreator,
  };
}
