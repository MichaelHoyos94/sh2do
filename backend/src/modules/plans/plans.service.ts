import type { Plan } from '../../generated/prisma/client.js';
import { clock } from '../../shared/clock.js';
import { runInTransaction, type Db } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import {
  dateColumnToString,
  stringToDateColumn,
  stringToTimeColumn,
  timeColumnToString,
  toUtcInstant,
} from '../../shared/time.js';
import { participationService } from '../participation/participation.service.js';
import type { ListParticipantsQuery } from '../participation/participation.schemas.js';
import { usersService } from '../users/users.service.js';
import { plansRepository } from './plans.repository.js';
import {
  planState,
  toPlanDto,
  toSharedPlanDto,
  type CreatePlanInput,
  type UpdatePlanInput,
} from './plans.schemas.js';

const notFound = () => new AppError('NOT_FOUND', 'Este plan no existe.');

/** Instante de inicio en la zona del plan; debe ser posterior a `now` (R-05). */
function futureStart(date: string, time: string, timezone: string, now: Date) {
  const startsAtUtc = toUtcInstant(date, time, timezone)!;
  if (startsAtUtc <= now) {
    throw new AppError('VALIDATION_ERROR', 'Revisa los campos marcados.', {
      errors: [{ field: 'startTime', message: 'Elige una fecha y hora futuras.' }],
    });
  }
  return startsAtUtc;
}

/** Plan propio o 404. Con `tx` bloquea la fila (FOR UPDATE) hasta que termine la transacción. */
async function requireOwned(userId: number, planId: number, tx?: Db) {
  const plan = tx
    ? await plansRepository.findOwnedForUpdate(tx, planId, userId)
    : await plansRepository.findOwned(planId, userId);
  if (!plan) throw notFound();
  return plan;
}

export const plansService = {
  requireOwned,

  findById: (planId: number) => plansRepository.findById(planId),

  /** Bloquea la fila (`FOR UPDATE`) para serializar respuestas y cancelación (STD-22 R-04). Entidad o `null`. */
  lockById: (planId: number, tx: Db) => plansRepository.findByIdForUpdate(tx, planId),

  /** Un plan cancelado o pasado es de solo lectura; cancelado tiene prioridad (R-09). STD-22 lo reutiliza para las respuestas. */
  assertOpen(plan: Pick<Plan, 'status' | 'startsAtUtc'>, now: Date) {
    const state = planState(plan, now);
    if (state === 'cancelled') {
      throw new AppError('PLAN_CANCELLED', 'Este plan está cancelado y ya no se puede modificar.');
    }
    if (state === 'finished') {
      throw new AppError('PLAN_FINISHED', 'Este plan ya pasó y es de solo lectura.');
    }
  },

  async create(userId: number, input: CreatePlanInput) {
    const timezone = await usersService.getTimezone(userId);
    if (!timezone) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
    const now = clock.now();
    const startsAtUtc = futureStart(input.startDate, input.startTime, timezone, now);

    // El plan y la participación `voy` del creador, o ninguno (R-06).
    const plan = await runInTransaction(async (tx) => {
      const created = await plansRepository.create(tx, {
        createdByUserId: userId,
        title: input.title,
        description: input.description ?? null,
        notes: input.notes ?? null,
        locationText: input.locationText ?? null,
        startLocalDate: stringToDateColumn(input.startDate)!,
        startLocalTime: stringToTimeColumn(input.startTime)!,
        timezone,
        startsAtUtc,
        now,
      });
      await participationService.addCreator(created.id, userId, now, tx);
      return created;
    });
    return toPlanDto(plan, now);
  },

  async getOwned(userId: number, planId: number) {
    return toPlanDto(await requireOwned(userId, planId), clock.now());
  },

  /**
   * Vista de quien llega por el enlace (STD-21): la autoriza el token, que valida `share-links`.
   * Sin plan devuelve `null`, para que `share-links` responda su propio 404 uniforme (R-05).
   */
  async getSharedView(planId: number, { withDetails }: { withDetails: boolean }) {
    const plan = await plansRepository.findById(planId);
    if (!plan) return null;
    return toSharedPlanDto(plan, clock.now(), withDetails);
  },

  async update(userId: number, planId: number, input: UpdatePlanInput) {
    const plan = await requireOwned(userId, planId);
    const now = clock.now();
    plansService.assertOpen(plan, now);

    const currentDate = dateColumnToString(plan.startLocalDate)!;
    const currentTime = timeColumnToString(plan.startLocalTime)!;
    const startDate = input.startDate ?? currentDate;
    const startTime = input.startTime ?? currentTime;
    const next = {
      title: input.title ?? plan.title,
      description: input.description !== undefined ? input.description : plan.description,
      notes: input.notes !== undefined ? input.notes : plan.notes,
      locationText: input.locationText !== undefined ? input.locationText : plan.locationText,
    };
    const scheduleChanged = startDate !== currentDate || startTime !== currentTime;

    // Sin cambios reales (p. ej. body vacío): no se escribe nada ni se toca updated_at (R-11).
    if (
      !scheduleChanged &&
      next.title === plan.title &&
      next.description === plan.description &&
      next.notes === plan.notes &&
      next.locationText === plan.locationText
    ) {
      return toPlanDto(plan, now);
    }

    // Se conserva la zona del plan aunque el creador haya cambiado la de su perfil (R-04).
    const startsAtUtc = scheduleChanged
      ? futureStart(startDate, startTime, plan.timezone, now)
      : plan.startsAtUtc;
    const updated = await plansRepository.update(
      planId,
      {
        ...next,
        startLocalDate: stringToDateColumn(startDate)!,
        startLocalTime: stringToTimeColumn(startTime)!,
        startsAtUtc,
      },
      now,
    );
    return toPlanDto(updated, now);
  },

  async cancel(userId: number, planId: number) {
    const plan = await requireOwned(userId, planId);
    const now = clock.now();
    plansService.assertOpen(plan, now);
    return toPlanDto(await plansRepository.cancel(planId, now), now);
  },

  /** Respuestas del plan, solo para el creador (RN-PLA-8). Nunca correos ni ids. */
  async listParticipants(userId: number, planId: number, query: ListParticipantsQuery) {
    const plan = await requireOwned(userId, planId);
    const { rows, nextCursor, counts } = await participationService.listPage(planId, query);
    const names = await usersService.getDisplayNames(rows.map((r) => r.userId));
    return {
      items: rows.map((r) => ({
        displayName: names.get(r.userId) ?? null,
        response: r.rsvpStatus,
        respondedAt: r.respondedAt.toISOString(),
        isCreator: r.userId === plan.createdByUserId,
      })),
      nextCursor,
      counts,
    };
  },
};
