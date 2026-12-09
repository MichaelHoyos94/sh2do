import { clock } from '../../shared/clock.js';
import { env } from '../../shared/config/env.js';
import { runInTransaction } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import { generateToken, hashToken } from '../../shared/security/tokens.js';
import { plansService } from '../plans/plans.service.js';
import { shareLinksRepository } from './share-links.repository.js';

export const shareLinksService = {
  async getStatus(userId: number, planId: number) {
    await plansService.requireOwned(userId, planId);
    const link = await shareLinksRepository.findActive(planId);
    return { shareLink: link ? { createdAt: link.createdAt.toISOString() } : null };
  },

  /**
   * La fila del plan se bloquea para que dos peticiones simultáneas no creen dos enlaces vigentes (R-03).
   * `requireOwned(…, tx)` (`SELECT … FOR UPDATE`) debe ser la primera lectura de la transacción: en InnoDB
   * (REPEATABLE READ) la instantánea nace con la primera lectura no bloqueante, y solo si llega después del
   * bloqueo `findActive` ve el enlace que la otra transacción acaba de confirmar.
   */
  async create(userId: number, planId: number) {
    const now = clock.now();
    return runInTransaction(async (tx) => {
      const plan = await plansService.requireOwned(userId, planId, tx);
      plansService.assertOpen(plan, now);
      if (await shareLinksRepository.findActive(planId, tx)) {
        throw new AppError('SHARE_LINK_EXISTS', 'Este plan ya tiene un enlace para compartir.');
      }
      const token = generateToken();
      const link = await shareLinksRepository.create(tx, {
        planId,
        tokenHash: hashToken(token),
        now,
      });
      return { url: `${env.APP_URL}/p/${token}`, createdAt: link.createdAt.toISOString() };
    });
  },
};
