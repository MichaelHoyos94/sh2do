import type { Plan, PlanState } from '@/api/types';

export const STATE_LABELS: Record<PlanState, string> = {
  active: 'Activo',
  cancelled: 'Cancelado',
  finished: 'Finalizado',
};

/** Por qué un plan que no está activo ya no se puede modificar (los mismos textos que da el servidor en el 409). */
export const CLOSED_MESSAGES: Record<Exclude<PlanState, 'active'>, string> = {
  cancelled: 'Este plan está cancelado y ya no se puede modificar.',
  finished: 'Este plan ya pasó y es de solo lectura.',
};

/**
 * El inicio se muestra en la zona del perfil de quien mira (constitución §8), a partir de `startsAt`.
 * Si la zona del plan es otra, `original` trae también la hora del plan: "18:30 (America/Bogota)".
 */
export function formatPlanStart(
  plan: Pick<Plan, 'startsAt' | 'startTime' | 'timezone'>,
  timeZone: string | undefined,
) {
  const local = new Intl.DateTimeFormat('es', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(plan.startsAt));
  const original = timeZone === plan.timezone ? null : `${plan.startTime} (${plan.timezone})`;
  return { local, original };
}

export const STATE_VARIANT = {
  active: 'success',
  cancelled: 'destructive',
  finished: 'neutral',
} as const satisfies Record<PlanState, 'success' | 'destructive' | 'neutral'>;
