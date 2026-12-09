import type { Plan, UpdatePlanRequest } from '@/api/types';

/** Valores ya normalizados (recortados, `null` en lo opcional vacío) que el formulario entrega a la página. */
export type PlanValues = {
  title: string;
  startDate: string;
  startTime: string;
  locationText: string | null;
  description: string | null;
  notes: string | null;
};

export const TITLE_MAX = 200;
export const LOCATION_MAX = 255;
export const TEXT_MAX = 5000;

/** PATCH parcial: solo los campos que cambiaron (`null` borra un opcional). */
export function diffPlan(initial: Plan, values: PlanValues): UpdatePlanRequest {
  const changes: UpdatePlanRequest = {};
  for (const key of Object.keys(values) as (keyof PlanValues)[]) {
    if (values[key] !== initial[key]) Object.assign(changes, { [key]: values[key] });
  }
  return changes;
}
