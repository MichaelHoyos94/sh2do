import type { Prisma } from '../../generated/prisma/client.js';
import { prisma, type Db } from '../../shared/db/prisma.js';

export const notificationsRepository = {
  create: (db: Db, data: Prisma.NotificationUncheckedCreateInput) =>
    db.notification.create({ data }),

  findById: (id: number) => prisma.notification.findUnique({ where: { id } }),

  /**
   * Más reciente primero; `after` es la última de la página anterior (excluida).
   * Keyset explícito en vez del `cursor` de Prisma: su subconsulta lee la fila del cursor sin filtrar por dueño.
   */
  list: (userId: number, after: { id: number; createdAt: Date } | undefined, take: number) =>
    prisma.notification.findMany({
      where: {
        userId,
        ...(after && {
          OR: [
            { createdAt: { lt: after.createdAt } },
            { createdAt: after.createdAt, id: { lt: after.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    }),

  /** Busca por id y dueño a la vez: lo ajeno es indistinguible de lo inexistente. */
  findOwned: (id: number, userId: number) =>
    prisma.notification.findFirst({ where: { id, userId } }),

  countUnread: (userId: number) => prisma.notification.count({ where: { userId, readAt: null } }),

  /** Solo si sigue sin leer: una ya leída conserva su `readAt` original. */
  markRead: (id: number, userId: number, now: Date) =>
    prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: now } }),

  markAllRead: (userId: number, now: Date) =>
    prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: now } }),
};
