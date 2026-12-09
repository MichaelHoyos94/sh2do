import type { Db } from '../../shared/db/prisma.js';
import { participationRepository } from './participation.repository.js';

export const participationService = {
  /** El creador de un plan queda como `voy` desde el primer momento (D-10). Corre en la transacción de `plans`. */
  addCreator: (planId: number, userId: number, now: Date, tx?: Db) =>
    participationRepository.create({ planId, userId, rsvpStatus: 'going', respondedAt: now }, tx),
};
