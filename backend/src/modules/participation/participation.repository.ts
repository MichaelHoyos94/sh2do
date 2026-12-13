import { prisma, type Db } from '../../shared/db/prisma.js';
import type { RsvpResponse } from './participation.schemas.js';

export const participationRepository = {
  create: (
    data: { planId: number; userId: number; rsvpStatus: RsvpResponse; respondedAt: Date },
    db: Db = prisma,
  ) => db.planParticipant.create({ data }),

  findByPlanAndUser: (planId: number, userId: number, db: Db = prisma) =>
    db.planParticipant.findUnique({ where: { planId_userId: { planId, userId } } }),

  findById: (id: number, db: Db = prisma) => db.planParticipant.findUnique({ where: { id } }),

  listGoingIds: async (planId: number, db: Db = prisma) =>
    (
      await db.planParticipant.findMany({
        where: { planId, rsvpStatus: 'going' },
        select: { id: true },
      })
    ).map((r) => r.id),

  listGoingUserIds: async (planId: number, db: Db = prisma) =>
    (
      await db.planParticipant.findMany({
        where: { planId, rsvpStatus: 'going' },
        select: { userId: true },
      })
    ).map((r) => r.userId),

  /** Una respuesta vigente por usuario y plan: la clave única `uq_plan_user` la garantiza. */
  upsert: (
    data: { planId: number; userId: number; rsvpStatus: RsvpResponse; respondedAt: Date },
    db: Db = prisma,
  ) =>
    db.planParticipant.upsert({
      where: { planId_userId: { planId: data.planId, userId: data.userId } },
      create: data,
      update: { rsvpStatus: data.rsvpStatus, respondedAt: data.respondedAt },
    }),

  /** Orden de llegada (`id` ascendente); `afterId` excluido. */
  listPage: (planId: number, opts: { response?: RsvpResponse; afterId?: number; take: number }) =>
    prisma.planParticipant.findMany({
      where: {
        planId,
        ...(opts.response && { rsvpStatus: opts.response }),
        ...(opts.afterId && { id: { gt: opts.afterId } }),
      },
      orderBy: { id: 'asc' },
      take: opts.take,
    }),

  /** Ids de los planes donde el usuario tiene esa respuesta (`idx_participant_user_status`). */
  listPlanIdsByUser: async (userId: number, rsvpStatus: RsvpResponse) =>
    (
      await prisma.planParticipant.findMany({
        where: { userId, rsvpStatus },
        select: { planId: true },
      })
    ).map((r) => r.planId),

  existsInPlan: async (id: number, planId: number) =>
    (await prisma.planParticipant.count({ where: { id, planId } })) > 0,

  countByResponse: async (planId: number) => {
    const groups = await prisma.planParticipant.groupBy({
      by: ['rsvpStatus'],
      where: { planId },
      _count: { _all: true },
    });
    const count = (status: RsvpResponse) =>
      groups.find((g) => g.rsvpStatus === status)?._count._all ?? 0;
    return { going: count('going'), notGoing: count('not_going') };
  },
};
