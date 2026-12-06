import type { Prisma } from '../../generated/prisma/client.js';
import { prisma, type Db } from '../../shared/db/prisma.js';

export const notificationsRepository = {
  create: (db: Db, data: Prisma.NotificationUncheckedCreateInput) =>
    db.notification.create({ data }),

  findById: (id: number) => prisma.notification.findUnique({ where: { id } }),
};
