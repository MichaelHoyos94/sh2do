import type { PlanParticipant } from '../../generated/prisma/client.js';
import type { Db } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import { participationRepository } from './participation.repository.js';
import type { ListParticipantsQuery, MyRsvpDto, RsvpResponse } from './participation.schemas.js';

const toMyRsvp = (row: PlanParticipant | null, isCreator: boolean): MyRsvpDto => ({
  response: row?.rsvpStatus ?? null,
  respondedAt: row?.respondedAt.toISOString() ?? null,
  isCreator,
});

export const participationService = {
  /** El creador de un plan queda como `voy` desde el primer momento (D-10). Corre en la transacción de `plans`. */
  addCreator: (planId: number, userId: number, now: Date, tx?: Db) =>
    participationRepository.create({ planId, userId, rsvpStatus: 'going', respondedAt: now }, tx),

  goingPlanIds: (userId: number) => participationRepository.listPlanIdsByUser(userId, 'going'),

  async isGoing(planId: number, userId: number) {
    const row = await participationRepository.findByPlanAndUser(planId, userId);
    return row?.rsvpStatus === 'going';
  },

  /** La participación `going` del usuario en el plan, o `null` (sin ella no hay recordatorios, STD-25 R-01). */
  async findGoing(planId: number, userId: number, db?: Db) {
    const row = await participationRepository.findByPlanAndUser(planId, userId, db);
    return row?.rsvpStatus === 'going' ? row : null;
  },

  goingParticipantIds: (planId: number, db?: Db) =>
    participationRepository.listGoingIds(planId, db),

  goingUserIds: (planId: number, db?: Db) => participationRepository.listGoingUserIds(planId, db),

  findById: (id: number, db?: Db) => participationRepository.findById(id, db),

  async getResponse(plan: { id: number; createdByUserId: number }, userId: number) {
    const row = await participationRepository.findByPlanAndUser(plan.id, userId);
    return toMyRsvp(row, plan.createdByUserId === userId);
  },

  /**
   * Corre en la transacción de `share-links`, con la fila del plan bloqueada y el plan ya validado como abierto.
   * Repetir la misma respuesta no escribe ni cambia `respondedAt` (R-03); el creador no puede declinar (R-05).
   */
  async respond(
    plan: { id: number; createdByUserId: number },
    userId: number,
    response: RsvpResponse,
    now: Date,
    tx: Db,
  ) {
    const isCreator = plan.createdByUserId === userId;
    if (isCreator && response === 'not_going') {
      throw new AppError(
        'CREATOR_CANNOT_DECLINE',
        'Organizas este plan: no puedes responder que no vas. Si no vas a asistir, cancela el plan.',
      );
    }
    const current = await participationRepository.findByPlanAndUser(plan.id, userId, tx);
    if (current?.rsvpStatus === response) {
      return {
        rsvp: toMyRsvp(current, isCreator),
        participantId: current.id,
        becameNotGoing: false,
      };
    }
    const row = await participationRepository.upsert(
      { planId: plan.id, userId, rsvpStatus: response, respondedAt: now },
      tx,
    );
    return {
      rsvp: toMyRsvp(row, isCreator),
      participantId: row.id,
      becameNotGoing: response === 'not_going',
    };
  },

  /** Una página por orden de llegada y los totales del plan completo. Sin nombres: los pone `plans`. */
  async listPage(planId: number, query: ListParticipantsQuery) {
    if (
      query.cursor !== undefined &&
      !(await participationRepository.existsInPlan(query.cursor, planId))
    ) {
      throw new AppError('VALIDATION_ERROR', 'Revisa los campos marcados.', {
        errors: [{ field: 'cursor', message: 'El cursor no es válido.' }],
      });
    }
    // Se pide una fila de más para saber si hay otra página.
    const rows = await participationRepository.listPage(planId, {
      response: query.response,
      afterId: query.cursor,
      take: query.limit + 1,
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      rows: page,
      nextCursor: hasMore ? String(page[page.length - 1]!.id) : null,
      counts: await participationRepository.countByResponse(planId),
    };
  },
};
