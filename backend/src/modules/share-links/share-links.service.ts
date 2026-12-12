import { clock } from '../../shared/clock.js';
import { env } from '../../shared/config/env.js';
import { runInTransaction, type Db } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import { generateToken, hashToken } from '../../shared/security/tokens.js';
import type { RsvpResponse } from '../participation/participation.schemas.js';
import { participationService } from '../participation/participation.service.js';
import { plansService } from '../plans/plans.service.js';
import { remindersService } from '../reminders/reminders.service.js';
import { shareLinksRepository } from './share-links.repository.js';
import { shareTokenSchema } from './share-links.schemas.js';

const unavailable = () => new AppError('NOT_FOUND', 'Este enlace no está disponible.');

/** Formato inválido, inexistente y revocado responden lo mismo (404). */
async function resolvePlanId(token: string) {
  if (!shareTokenSchema.safeParse(token).success) throw unavailable();
  const link = await shareLinksRepository.findActiveByHash(hashToken(token));
  if (!link) throw unavailable();
  return link.planId;
}

/** Guarda solo el hash; la URL con el token en claro se entrega una vez. */
async function issueLink(tx: Db, planId: number, now: Date) {
  const token = generateToken();
  const link = await shareLinksRepository.create(tx, { planId, tokenHash: hashToken(token), now });
  return { url: `${env.APP_URL}/p/${token}`, createdAt: link.createdAt.toISOString() };
}

export const shareLinksService = {
  /** Con `viewerId` (sesión) se añaden los detalles. */
  async getSharedPlan(token: string, viewerId?: number) {
    const plan = await plansService.getSharedView(await resolvePlanId(token), {
      withDetails: viewerId != null,
    });
    if (!plan) throw unavailable();
    return plan;
  },

  /** Mi respuesta en el plan del enlace, con el plan en cualquier estado. */
  async getMyRsvp(token: string, userId: number) {
    const plan = await plansService.findById(await resolvePlanId(token));
    if (!plan) throw unavailable();
    return participationService.getResponse(plan, userId);
  },

  /**
   * El bloqueo de la fila del plan va primero en la transacción: una respuesta no se cuela mientras el creador
   * cancela, y dos respuestas del mismo usuario no chocan en `uq_plan_user` (STD-22 R-04).
   */
  async respond(token: string, userId: number, response: RsvpResponse) {
    const planId = await resolvePlanId(token);
    return runInTransaction(async (tx) => {
      const plan = await plansService.lockById(planId, tx);
      if (!plan) throw unavailable();
      const now = clock.now();
      plansService.assertOpen(plan, now);
      const result = await participationService.respond(plan, userId, response, now, tx);
      if (result.becameNotGoing)
        await remindersService.removeForParticipant(tx, result.participantId);
      return result.rsvp;
    });
  },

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
      return issueLink(tx, planId, now);
    });
  },

  /** Cualquier estado del plan; idempotente (sin enlace vigente no hace nada). Mismo bloqueo que `create`. */
  async revoke(userId: number, planId: number) {
    const now = clock.now();
    await runInTransaction(async (tx) => {
      await plansService.requireOwned(userId, planId, tx);
      await shareLinksRepository.revokeActive(tx, planId, now);
    });
  },

  /** El 409 de `assertOpen` llega antes de revocar: un plan cerrado conserva su enlace vigente. */
  async regenerate(userId: number, planId: number) {
    const now = clock.now();
    return runInTransaction(async (tx) => {
      const plan = await plansService.requireOwned(userId, planId, tx);
      plansService.assertOpen(plan, now);
      await shareLinksRepository.revokeActive(tx, planId, now);
      return issueLink(tx, planId, now);
    });
  },
};
