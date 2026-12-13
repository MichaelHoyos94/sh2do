import type { EmailKind } from '../generated/prisma/client.js';
import { authService } from '../modules/auth/auth.service.js';
import { notificationsService } from '../modules/notifications/notifications.service.js';
import { clock } from '../shared/clock.js';
import { env } from '../shared/config/env.js';
import { emailDeliveriesRepository as deliveries } from '../shared/mail/email-deliveries.repository.js';
import { planChangeTemplate } from '../shared/mail/templates/plan-change.js';
import { reminderTemplate } from '../shared/mail/templates/reminder.js';
import { passwordChangedTemplate } from '../shared/mail/templates/password-changed.js';
import { resetPasswordTemplate } from '../shared/mail/templates/reset-password.js';
import { verifyEmailTemplate } from '../shared/mail/templates/verify-email.js';
import { logger } from '../shared/logger.js';
import type { MailMessage, MailTransport } from '../shared/mail/mailer.js';
import type { SendEmailJob } from '../shared/queue/queues.js';
import { REMINDER_MAX_LATE_MS } from '../shared/time.js';

/** Lo que usamos de un Job de BullMQ. */
export interface EmailJob {
  data: SendEmailJob;
  attemptsMade: number;
  opts: { attempts?: number };
}

const linkTo = (path: string, token: string | undefined) => {
  if (!token) throw new Error('Missing token in email job');
  return `${env.APP_URL}/${path}?token=${encodeURIComponent(token)}`;
};

type ReminderEmail = NonNullable<Awaited<ReturnType<typeof notificationsService.getReminderEmail>>>;
type PlanChangeEmail = NonNullable<
  Awaited<ReturnType<typeof notificationsService.getPlanChangeEmail>>
>;

function buildMail(
  kind: EmailKind,
  { token, displayName }: SendEmailJob,
  reminder: ReminderEmail | null,
  planChange: PlanChangeEmail | null,
): Omit<MailMessage, 'to'> {
  switch (kind) {
    case 'verify_email':
      return verifyEmailTemplate({ displayName, url: linkTo('verify-email', token) });
    case 'reset_password':
      return resetPasswordTemplate({ displayName, url: linkTo('reset-password', token) });
    case 'password_changed':
      return passwordChangedTemplate({ displayName });
    case 'reminder':
      return reminderTemplate({
        displayName,
        ...reminder!, // processEmailJob no llega aquí sin los datos
        url:
          reminder!.target === 'plan'
            ? `${env.APP_URL}/plans/${reminder!.planId}`
            : `${env.APP_URL}/tasks/${reminder!.taskId}`,
      });
    case 'plan_updated':
    case 'plan_cancelled':
      return planChangeTemplate({
        displayName,
        ...planChange!, // processEmailJob no llega aquí sin los datos
        url: `${env.APP_URL}/plans/${planChange!.planId}`,
      });
    default:
      throw new Error(`Unsupported email kind: ${kind}`);
  }
}

export async function processEmailJob(job: EmailJob, transport: MailTransport): Promise<void> {
  const delivery = await deliveries.findById(job.data.deliveryId);
  // Idempotencia: solo se envía un delivery que sigue en `queued`.
  if (delivery?.status !== 'queued') return;

  // Vigencia: un reenvío, una solicitud nueva o el trámite ya hecho dejan el enlace obsoleto; no se envía.
  // Un recordatorio con más de 2 h de retraso tampoco (D-12), también en cada reintento.
  const tokenId = Number(delivery.dedupeKey.split(':')[1]);
  const reminder =
    delivery.kind === 'reminder' && delivery.notificationId
      ? await notificationsService.getReminderEmail(delivery.notificationId)
      : null;
  // Los avisos de cambio no caducan: no llevan la regla de 2 h de los recordatorios (STD-26 R-05).
  const planChange =
    (delivery.kind === 'plan_updated' || delivery.kind === 'plan_cancelled') &&
    delivery.notificationId
      ? await notificationsService.getPlanChangeEmail(delivery.notificationId)
      : null;
  const isCurrent =
    delivery.kind === 'verify_email'
      ? await authService.isVerificationLinkCurrent(tokenId)
      : delivery.kind === 'reset_password'
        ? await authService.isPasswordResetLinkCurrent(tokenId)
        : delivery.kind === 'reminder'
          ? reminder !== null &&
            clock.now().getTime() - reminder.fireAtUtc.getTime() <= REMINDER_MAX_LATE_MS
          : delivery.kind === 'plan_updated' || delivery.kind === 'plan_cancelled'
            ? planChange !== null
            : true;
  if (!isCurrent) {
    const reason =
      delivery.kind === 'verify_email' || delivery.kind === 'reset_password'
        ? 'superseded'
        : 'stale';
    await deliveries.markError(delivery.id, reason, true, clock.now());
    logger.warn({ deliveryId: delivery.id, kind: delivery.kind, reason }, 'Email delivery dropped');
    return;
  }

  await deliveries.incrementAttempt(delivery.id);
  try {
    const mail = buildMail(delivery.kind, job.data, reminder, planChange);
    const info = await transport.sendMail({
      from: env.MAIL_FROM,
      to: delivery.recipientEmail,
      ...mail,
    });
    await deliveries.markAccepted(delivery.id, info.messageId, clock.now());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isFinalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await deliveries.markError(delivery.id, message, isFinalAttempt, clock.now());
    logger.error(
      { deliveryId: delivery.id, kind: delivery.kind, isFinalAttempt, err: message },
      'Email delivery failed',
    );
    throw err; // BullMQ programa el reintento con espera exponencial
  }
}
