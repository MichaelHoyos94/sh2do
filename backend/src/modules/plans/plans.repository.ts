import type { Prisma } from '../../generated/prisma/client.js';
import { prisma, type Db } from '../../shared/db/prisma.js';

export interface PlanData {
  title: string;
  description: string | null;
  notes: string | null;
  locationText: string | null;
  startLocalDate: Date;
  startLocalTime: Date;
  startsAtUtc: Date;
}

export const plansRepository = {
  create: (db: Db, data: PlanData & { createdByUserId: number; timezone: string; now: Date }) => {
    const { now, ...fields } = data;
    return db.plan.create({ data: { ...fields, createdAt: now, updatedAt: now } });
  },

  findById: (id: number, db: Db = prisma) => db.plan.findUnique({ where: { id } }),

  /** Busca por id y creador a la vez: lo ajeno es indistinguible de lo inexistente (R-07). */
  findOwned: (id: number, userId: number) =>
    prisma.plan.findFirst({ where: { id, createdByUserId: userId } }),

  /** Como `findOwned`, pero bloquea la fila hasta el fin de la transacción, para serializar escrituras sobre el plan. */
  async findOwnedForUpdate(db: Db, id: number, userId: number) {
    await db.$queryRaw`SELECT id FROM plans WHERE id = ${id} AND created_by_user_id = ${userId} FOR UPDATE`;
    return db.plan.findFirst({ where: { id, createdByUserId: userId } });
  },

  /** Bloquea la fila del plan (sin importar el dueño) hasta el fin de la transacción; debe ser su primera lectura. */
  async findByIdForUpdate(db: Db, id: number) {
    await db.$queryRaw`SELECT id FROM plans WHERE id = ${id} FOR UPDATE`;
    return db.plan.findUnique({ where: { id } });
  },

  /** Planes activos y futuros entre `ids`, por `(startsAtUtc, id)`; `after` excluido (keyset). */
  listUpcoming: (opts: {
    ids: number[];
    createdBy?: number;
    excludeCreatedBy?: number;
    now: Date;
    after?: { startsAtUtc: Date; id: number };
    take: number;
  }) =>
    prisma.plan.findMany({
      where: {
        id: { in: opts.ids },
        status: 'active',
        startsAtUtc: { gt: opts.now },
        ...(opts.createdBy && { createdByUserId: opts.createdBy }),
        ...(opts.excludeCreatedBy && { createdByUserId: { not: opts.excludeCreatedBy } }),
        ...(opts.after && {
          OR: [
            { startsAtUtc: { gt: opts.after.startsAtUtc } },
            { startsAtUtc: opts.after.startsAtUtc, id: { gt: opts.after.id } },
          ],
        }),
      },
      orderBy: [{ startsAtUtc: 'asc' }, { id: 'asc' }],
      take: opts.take,
    }),

  /** Planes cancelados o ya iniciados entre `ids`, por `(startsAtUtc, id)` descendente; `after` excluido (keyset). */
  listHistory: (opts: {
    ids: number[];
    now: Date;
    after?: { startsAtUtc: Date; id: number };
    take: number;
  }) =>
    prisma.plan.findMany({
      where: {
        id: { in: opts.ids },
        AND: [
          { OR: [{ status: 'cancelled' }, { startsAtUtc: { lte: opts.now } }] },
          ...(opts.after
            ? [
                {
                  OR: [
                    { startsAtUtc: { lt: opts.after.startsAtUtc } },
                    { startsAtUtc: opts.after.startsAtUtc, id: { lt: opts.after.id } },
                  ],
                },
              ]
            : []),
        ],
      },
      orderBy: [{ startsAtUtc: 'desc' }, { id: 'desc' }],
      take: opts.take,
    }),

  update: (db: Db, id: number, data: PlanData, now: Date) =>
    db.plan.update({ where: { id }, data: { ...data, updatedAt: now } }),

  createChangeEvent: (
    db: Db,
    data: {
      planId: number;
      changedByUserId: number;
      eventType: 'updated' | 'cancelled';
      changedFields: string[];
      beforeData: Prisma.InputJsonObject;
      afterData: Prisma.InputJsonObject;
    },
  ) => db.planChangeEvent.create({ data }),

  cancel: (db: Db, id: number, now: Date) =>
    db.plan.update({
      where: { id },
      data: { status: 'cancelled', cancelledAt: now, updatedAt: now },
    }),
};
