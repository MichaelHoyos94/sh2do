import type { Plan } from '../../generated/prisma/client.js';
import { clock } from '../../shared/clock.js';
import { runInTransaction, type Db } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import type { SendEmailJob } from '../../shared/queue/queues.js';
import {
  dateColumnToString,
  stringToDateColumn,
  stringToTimeColumn,
  timeColumnToString,
  toUtcInstant,
} from '../../shared/time.js';
import { notificationsService } from '../notifications/notifications.service.js';
import { participationService } from '../participation/participation.service.js';
import type { ListParticipantsQuery } from '../participation/participation.schemas.js';
import type { SetRemindersInput } from '../reminders/reminders.schemas.js';
import { remindersService } from '../reminders/reminders.service.js';
import { usersService } from '../users/users.service.js';
import { plansRepository } from './plans.repository.js';
import {
  planState,
  toMyPlanItemDto,
  toPlanDto,
  toPlanHistoryItemDto,
  type ListMyPlansQuery,
  type ListPlanHistoryQuery,
  toSharedPlanDto,
  type CreatePlanInput,
  type UpdatePlanInput,
} from './plans.schemas.js';

type EventValues = Record<string, string | null>;

/**
 * Registra el evento y avisa a los `going` menos el autor, en la transacción del cambio (STD-26 R-02, R-03).
 * Devuelve los correos por encolar tras el commit.
 */
async function recordChange(
  tx: Db,
  plan: Pick<Plan, 'id' | 'title' | 'createdByUserId'>,
  eventType: 'updated' | 'cancelled',
  changedFields: string[],
  before: EventValues,
  after: EventValues,
): Promise<SendEmailJob[]> {
  const event = await plansRepository.createChangeEvent(tx, {
    planId: plan.id,
    changedByUserId: plan.createdByUserId,
    eventType,
    changedFields,
    beforeData: before,
    afterData: after,
  });
  const going = await participationService.goingUserIds(plan.id, tx);
  return notificationsService.notifyPlanChange(tx, {
    event: { id: event.id, planId: plan.id, eventType, changedFields, before, after },
    planTitle: plan.title,
    recipientIds: going.filter((id) => id !== plan.createdByUserId),
  });
}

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

/** Posición del cursor de las listas: debe ser uno de mis planes `going`, o 422 en `cursor`. */
async function cursorPosition(ids: number[], cursor: number | undefined) {
  if (cursor === undefined) return undefined;
  const plan = ids.includes(cursor) ? await plansRepository.findById(cursor) : null;
  if (!plan) {
    throw new AppError('VALIDATION_ERROR', 'Revisa los campos marcados.', {
      errors: [{ field: 'cursor', message: 'El cursor no es válido.' }],
    });
  }
  return { startsAtUtc: plan.startsAtUtc, id: plan.id };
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
    return toPlanDto(plan, now, true);
  },

  /** Detalle para el creador o un asistente `going`, sin mirar el enlace (R-05). */
  async getVisible(userId: number, planId: number) {
    const plan = await plansRepository.findById(planId);
    const isCreator = plan?.createdByUserId === userId;
    if (!plan || !(isCreator || (await participationService.isGoing(planId, userId)))) {
      throw notFound();
    }
    return toPlanDto(plan, clock.now(), isCreator);
  },

  /** Mis planes próximos (R-01–R-04): los ids `going` los da `participation`. */
  async listMine(userId: number, query: ListMyPlansQuery) {
    const ids = await participationService.goingPlanIds(userId);
    const after = await cursorPosition(ids, query.cursor);
    // Se pide una fila de más para saber si hay otra página.
    const rows = await plansRepository.listUpcoming({
      ids,
      createdBy: query.role === 'created' ? userId : undefined,
      excludeCreatedBy: query.role === 'attending' ? userId : undefined,
      now: clock.now(),
      after,
      take: query.limit + 1,
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      items: page.map((p) => toMyPlanItemDto(p, p.createdByUserId === userId)),
      nextCursor: hasMore ? String(page[page.length - 1]!.id) : null,
    };
  },

  /** Historial (STD-27): mis planes `going` cancelados o ya iniciados, del más reciente al más antiguo. */
  async listHistory(userId: number, query: ListPlanHistoryQuery) {
    const ids = await participationService.goingPlanIds(userId);
    const after = await cursorPosition(ids, query.cursor);
    const now = clock.now();
    const rows = await plansRepository.listHistory({ ids, now, after, take: query.limit + 1 });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      items: page.map((p) => toPlanHistoryItemDto(p, p.createdByUserId === userId, now)),
      nextCursor: hasMore ? String(page[page.length - 1]!.id) : null,
    };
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

  /** Lo que necesita el despachador de recordatorios (STD-25 R-12), o `null` si el plan no existe. */
  async getReminderTarget(planId: number, db: Db) {
    const plan = await plansRepository.findById(planId, db);
    if (!plan) return null;
    return {
      planId: plan.id,
      title: plan.title,
      status: plan.status,
      startsAtUtc: plan.startsAtUtc,
      timezone: plan.timezone,
    };
  },

  /** Mis recordatorios: exige una participación `going`; funciona con el plan en cualquier estado (R-01, R-06). */
  async getMyReminders(userId: number, planId: number) {
    const plan = await plansRepository.findById(planId);
    const going = plan && (await participationService.findGoing(planId, userId));
    if (!plan || !going) throw notFound();
    return remindersService.listForParticipant(going.id, plan);
  },

  /** El bloqueo de la fila del plan va primero (R-07): serializa con responder, editar y cancelar. */
  async setMyReminders(userId: number, planId: number, input: SetRemindersInput) {
    return runInTransaction(async (tx) => {
      const plan = await plansService.lockById(planId, tx);
      const going = plan && (await participationService.findGoing(planId, userId, tx));
      if (!plan || !going) throw notFound();
      plansService.assertOpen(plan, clock.now());
      await remindersService.replaceForParticipant(
        tx,
        userId,
        going.id,
        plan,
        input.reminders.map((r) => r.minutesBefore),
      );
      return remindersService.listForParticipant(going.id, plan, tx);
    });
  },

  async update(userId: number, planId: number, input: UpdatePlanInput) {
    const { dto, jobs } = await runInTransaction((tx) => updatePlan(tx, userId, planId, input));
    await notificationsService.enqueueEmails(jobs);
    return dto;
  },

  async cancel(userId: number, planId: number) {
    const { dto, jobs } = await runInTransaction(async (tx) => {
      const plan = await requireOwned(userId, planId, tx);
      const now = clock.now();
      plansService.assertOpen(plan, now);
      const cancelled = await plansRepository.cancel(tx, planId, now);
      await remindersService.clearForParticipants(
        tx,
        await participationService.goingParticipantIds(planId, tx),
      );
      const startsAtUtc = plan.startsAtUtc.toISOString();
      const jobs = await recordChange(
        tx,
        plan,
        'cancelled',
        ['status'],
        { status: 'active', startsAtUtc },
        { status: 'cancelled', startsAtUtc },
      );
      return { dto: toPlanDto(cancelled, now, true), jobs };
    });
    await notificationsService.enqueueEmails(jobs);
    return dto;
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

/** Editar con la fila bloqueada; si cambia la fecha u hora, reprograma los avisos de todos los `going` (R-08). */
async function updatePlan(tx: Db, userId: number, planId: number, input: UpdatePlanInput) {
  const plan = await requireOwned(userId, planId, tx);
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
    return { dto: toPlanDto(plan, now, true), jobs: [] };
  }

  // Se conserva la zona del plan aunque el creador haya cambiado la de su perfil (R-04).
  const startsAtUtc = scheduleChanged
    ? futureStart(startDate, startTime, plan.timezone, now)
    : plan.startsAtUtc;
  const updated = await plansRepository.update(
    tx,
    planId,
    {
      ...next,
      startLocalDate: stringToDateColumn(startDate)!,
      startLocalTime: stringToTimeColumn(startTime)!,
      startsAtUtc,
    },
    now,
  );
  if (scheduleChanged) {
    await remindersService.syncParticipants(
      tx,
      await participationService.goingParticipantIds(planId, tx),
      updated,
    );
  }

  // Solo fecha, hora y ubicación avisan (STD-26 R-01); los valores ya vienen normalizados por Zod.
  const changedFields = [
    ...(startDate !== currentDate ? ['startDate'] : []),
    ...(startTime !== currentTime ? ['startTime'] : []),
    ...(next.locationText !== plan.locationText ? ['locationText'] : []),
  ];
  let jobs: SendEmailJob[] = [];
  if (changedFields.length > 0) {
    const values = {
      startDate: [currentDate, startDate],
      startTime: [currentTime, startTime],
      locationText: [plan.locationText, next.locationText],
    } as const;
    const before: EventValues = {};
    const after: EventValues = {};
    for (const f of changedFields as (keyof typeof values)[]) {
      [before[f], after[f]] = values[f];
    }
    if (scheduleChanged) {
      before.startsAtUtc = plan.startsAtUtc.toISOString();
      before.timezone = plan.timezone;
      after.startsAtUtc = startsAtUtc.toISOString();
      after.timezone = plan.timezone;
    }
    jobs = await recordChange(tx, updated, 'updated', changedFields, before, after);
  }
  return { dto: toPlanDto(updated, now, true), jobs };
}
