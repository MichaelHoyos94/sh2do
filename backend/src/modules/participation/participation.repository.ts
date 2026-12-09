import { prisma, type Db } from '../../shared/db/prisma.js';

export const participationRepository = {
  create: (
    data: { planId: number; userId: number; rsvpStatus: 'going' | 'not_going'; respondedAt: Date },
    db: Db = prisma,
  ) => db.planParticipant.create({ data }),
};
