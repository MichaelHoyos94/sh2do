import { prisma, type Db } from '../../shared/db/prisma.js';

export const shareLinksRepository = {
  /** Enlace vigente del plan (`revoked_at IS NULL`), si lo hay. */
  findActive: (planId: number, db: Db = prisma) =>
    db.planShareLink.findFirst({ where: { planId, revokedAt: null } }),

  /** Enlace vigente por el hash de su token, si lo hay. */
  findActiveByHash: (tokenHash: string) =>
    prisma.planShareLink.findFirst({ where: { tokenHash, revokedAt: null } }),

  revokeActive: (db: Db, planId: number, now: Date) =>
    db.planShareLink.updateMany({ where: { planId, revokedAt: null }, data: { revokedAt: now } }),

  create: (db: Db, data: { planId: number; tokenHash: string; now: Date }) =>
    db.planShareLink.create({
      data: { planId: data.planId, tokenHash: data.tokenHash, createdAt: data.now },
    }),
};
