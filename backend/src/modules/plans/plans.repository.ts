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

  findById: (id: number) => prisma.plan.findUnique({ where: { id } }),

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

  update: (id: number, data: PlanData, now: Date) =>
    prisma.plan.update({ where: { id }, data: { ...data, updatedAt: now } }),

  cancel: (id: number, now: Date) =>
    prisma.plan.update({
      where: { id },
      data: { status: 'cancelled', cancelledAt: now, updatedAt: now },
    }),
};
