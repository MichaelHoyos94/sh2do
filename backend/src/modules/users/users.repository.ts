import { prisma, type Db } from '../../shared/db/prisma.js';

export const usersRepository = {
  create: (
    data: { email: string; passwordHash: string; displayName: string; timezone: string },
    db: Db = prisma,
  ) => db.user.create({ data }),

  findByEmail: (email: string) => prisma.user.findUnique({ where: { email } }),

  findById: (id: number, db: Db = prisma) => db.user.findUnique({ where: { id } }),

  findByIds: (ids: number[], db: Db = prisma) =>
    db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, email: true, displayName: true, timezone: true },
    }),

  findDisplayNames: (ids: number[]) =>
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }),

  /** `null` si el usuario no tiene fila de preferencias (los correos de recordatorio están activos). */
  findEmailRemindersEnabled: async (userId: number, db: Db = prisma) =>
    (await db.userPreference.findUnique({ where: { userId } }))?.emailRemindersEnabled ?? null,

  /** `upsert` por `userId` (único): dos PATCH simultáneos no crean filas duplicadas. */
  upsertEmailRemindersEnabled: async (userId: number, enabled: boolean, db: Db = prisma) =>
    (
      await db.userPreference.upsert({
        where: { userId },
        create: { userId, emailRemindersEnabled: enabled },
        update: { emailRemindersEnabled: enabled },
      })
    ).emailRemindersEnabled,

  updatePassword: (id: number, passwordHash: string, db: Db = prisma) =>
    db.user.update({ where: { id }, data: { passwordHash } }),

  markEmailVerified: (id: number, at: Date, db: Db = prisma) =>
    db.user.update({ where: { id }, data: { emailVerifiedAt: at } }),
};
