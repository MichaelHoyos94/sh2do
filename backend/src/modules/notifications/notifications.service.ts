import { Prisma } from '../../generated/prisma/client.js';
import { clock } from '../../shared/clock.js';
import { runInTransaction, type Db } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import { logger } from '../../shared/logger.js';
import { emailDeliveriesRepository as deliveries } from '../../shared/mail/email-deliveries.repository.js';
import { enqueueSendEmail, type SendEmailJob } from '../../shared/queue/queues.js';
import { formatLocalDateTime } from '../../shared/time.js';
import { participationService } from '../participation/participation.service.js';
import { plansService } from '../plans/plans.service.js';
import { remindersService } from '../reminders/reminders.service.js';
import { tasksService } from '../tasks/tasks.service.js';
import { usersService } from '../users/users.service.js';
import { notificationsRepository } from './notifications.repository.js';
import { toNotificationDto, type ListNotificationsQuery } from './notifications.schemas.js';

const BATCH_SIZE = 100;

type DueReminder = Awaited<ReturnType<typeof remindersService.findDue>>[number];

/** Lo que viaja en `notifications.metadata` (fechas en ISO). */
type ReminderMetadata = { minutesBefore: number; fireAtUtc: string } & (
  { taskId: number; scheduledAtUtc: string } | { planId: number; startsAtUtc: string }
);

/** A quién y qué avisa un recordatorio vigente: un pendiente o un plan. */
type ReminderTarget = {
  userId: number;
  title: string;
  startsAtUtc: Date;
  verb: string;
  /** FK de la notificación y datos que viajan en `metadata` (la clave de la fecha difiere por destino). */
  fk: { taskOccurrenceId: number } | { planId: number };
  ids: { taskId: number } | { planId: number };
  startsKey: 'scheduledAtUtc' | 'startsAtUtc';
};

type Outcome = { kind: 'skipped' } | { kind: 'cancelled' } | { kind: 'sent'; email?: SendEmailJob };

/** Revalida el aviso con lo releído en la transacción (R-05, STD-25 R-12): el destino, o el motivo para cancelarlo. */
async function loadTarget(
  tx: Db,
  row: NonNullable<Awaited<ReturnType<typeof remindersService.claim>>>,
  now: Date,
): Promise<{ target: ReminderTarget } | { reason: string }> {
  if (row.planParticipantId !== null) {
    // Las FK con CASCADE garantizan que la participación y su plan existen mientras exista el aviso.
    const participant = (await participationService.findById(row.planParticipantId, tx))!;
    const plan = (await plansService.getReminderTarget(participant.planId, tx))!;
    const reason = remindersService.planStaleReason(row, plan, participant, now);
    if (reason) return { reason };
    return {
      target: {
        userId: participant.userId,
        title: plan.title,
        startsAtUtc: plan.startsAtUtc,
        verb: 'Empieza',
        fk: { planId: plan.planId },
        ids: { planId: plan.planId },
        startsKey: 'startsAtUtc',
      },
    };
  }
  const occurrence = await tasksService.getReminderTarget(row.taskOccurrenceId!, tx);
  if (!occurrence) return { reason: 'task occurrence missing' };
  const reason = remindersService.staleReason(row, occurrence, now);
  if (reason) return { reason };
  return {
    target: {
      userId: occurrence.userId,
      title: occurrence.title,
      startsAtUtc: occurrence.scheduledAtUtc!, // staleReason ya descartó el caso sin instante
      verb: 'Programado para',
      fk: { taskOccurrenceId: row.taskOccurrenceId! },
      ids: { taskId: occurrence.taskId },
      startsKey: 'scheduledAtUtc',
    },
  };
}

/** Un recordatorio = una transacción (R-04). El correo se encola fuera, tras el commit. */
async function deliverReminder(due: DueReminder): Promise<Outcome> {
  return runInTransaction(async (tx): Promise<Outcome> => {
    // Reclamar primero: si otro ciclo o STD-15 ya lo tomó o lo borró, no hay nada que hacer.
    // Se revalida con la fila releída en la transacción, no con la lectura de `findDue` (R-05).
    const row = await remindersService.claim(tx, due.id);
    if (!row) return { kind: 'skipped' };

    const now = clock.now();
    const loaded = await loadTarget(tx, row, now);
    if ('reason' in loaded) {
      await remindersService.cancel(tx, row.id);
      logger.info({ reminderId: row.id, reason: loaded.reason }, 'Reminder cancelled');
      return { kind: 'cancelled' };
    }
    const { target } = loaded;

    // La FK del destino a `users` garantiza que el usuario existe.
    const recipient = (await usersService.getReminderRecipient(target.userId, tx))!;
    const { date, time } = formatLocalDateTime(target.startsAtUtc, recipient.timezone);
    const metadata = {
      ...target.ids,
      minutesBefore: row.reminderSetting.minutesBefore,
      [target.startsKey]: target.startsAtUtc.toISOString(),
      fireAtUtc: row.fireAtUtc.toISOString(),
    };

    let notification;
    try {
      notification = await notificationsRepository.create(tx, {
        userId: target.userId,
        ...target.fk,
        scheduledReminderId: row.id,
        kind: 'reminder',
        title: target.title,
        body: `${target.verb} el ${date} a las ${time}.`,
        metadata,
        eventKey: row.dedupeKey,
      });
    } catch (err) {
      // Ya se avisó de este evento (RN-REM-4): se cierra el recordatorio sin duplicar nada.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        await remindersService.markSent(tx, row.id, now);
        return { kind: 'sent' };
      }
      throw err;
    }

    let email: SendEmailJob | undefined;
    if (recipient.emailRemindersEnabled) {
      const delivery = await deliveries.create(
        {
          userId: target.userId,
          kind: 'reminder',
          recipientEmail: recipient.email,
          dedupeKey: `reminder:${notification.id}`,
          notificationId: notification.id,
        },
        tx,
      );
      email = { deliveryId: delivery.id, displayName: recipient.displayName };
    }
    await remindersService.markSent(tx, row.id, now);
    return { kind: 'sent', email };
  });
}

/** El evento de cambio tal como lo guarda `plans` (R-03); las fechas viajan en ISO. */
export interface PlanChangeData {
  id: number;
  planId: number;
  eventType: 'updated' | 'cancelled';
  changedFields: string[];
  before: Record<string, string | null>;
  after: Record<string, string | null>;
}

/** Frases del aviso en la zona del destinatario (R-04). */
function planChangeBody(event: PlanChangeData, timezone: string) {
  const at = (iso: string | null) => formatLocalDateTime(new Date(iso!), timezone);
  if (event.eventType === 'cancelled') {
    const { date, time } = at(event.before.startsAtUtc!);
    return `Se canceló. Iba a empezar el ${date} a las ${time}.`;
  }
  const parts: string[] = [];
  if (event.changedFields.some((f) => f === 'startDate' || f === 'startTime')) {
    const { date, time } = at(event.after.startsAtUtc!);
    parts.push(`Ahora empieza el ${date} a las ${time}.`);
  }
  if (event.changedFields.includes('locationText')) {
    parts.push(
      event.after.locationText
        ? `Nueva ubicación: ${event.after.locationText}.`
        : 'Ya no tiene ubicación.',
    );
  }
  return parts.join(' ');
}

export const notificationsService = {
  /**
   * Un aviso y un correo por destinatario, en la transacción del cambio (STD-26 R-04, R-05).
   * No mira `emailRemindersEnabled`. Devuelve los jobs para encolarlos tras el commit.
   */
  async notifyPlanChange(
    tx: Db,
    {
      event,
      planTitle,
      recipientIds,
    }: { event: PlanChangeData; planTitle: string; recipientIds: number[] },
  ): Promise<SendEmailJob[]> {
    const kind = event.eventType === 'cancelled' ? 'plan_cancelled' : 'plan_updated';
    const jobs: SendEmailJob[] = [];
    for (const user of await usersService.getRecipients(recipientIds, tx)) {
      const notification = await notificationsRepository.create(tx, {
        userId: user.id,
        planId: event.planId,
        planChangeEventId: event.id,
        kind,
        title: planTitle,
        body: planChangeBody(event, user.timezone),
        metadata: {
          planId: event.planId,
          eventId: event.id,
          changedFields: event.changedFields,
          before: event.before,
          after: event.after,
        },
        eventKey: `plan-change:${event.id}:${user.id}`,
      });
      const delivery = await deliveries.create(
        {
          userId: user.id,
          kind,
          recipientEmail: user.email,
          dedupeKey: `${kind}:${notification.id}`,
          notificationId: notification.id,
        },
        tx,
      );
      jobs.push({ deliveryId: delivery.id, displayName: user.displayName });
    }
    return jobs;
  },

  /** Tras el commit: si encolar falla, el envío sigue `queued` y la reconciliación lo reencola. */
  async enqueueEmails(jobs: SendEmailJob[]) {
    for (const job of jobs) {
      try {
        await enqueueSendEmail(job);
      } catch (err) {
        logger.error(
          { deliveryId: job.deliveryId, err: err instanceof Error ? err.message : String(err) },
          'Plan change email enqueue failed',
        );
      }
    }
  },

  /** Datos del correo de cambio o cancelación en la zona actual del destinatario, o `null` si la notificación ya no existe. */
  async getPlanChangeEmail(notificationId: number) {
    const notification = await notificationsRepository.findById(notificationId);
    if (!notification) return null;
    const meta = notification.metadata as unknown as Omit<
      PlanChangeData,
      'id' | 'planId' | 'eventType'
    > & {
      planId: number;
    };
    const timezone = (await usersService.getTimezone(notification.userId))!; // FK con CASCADE
    const at = (iso: string | null) => formatLocalDateTime(new Date(iso!), timezone);
    const scheduleChanged = meta.changedFields.some((f) => f === 'startDate' || f === 'startTime');
    return {
      cancelled: notification.kind === 'plan_cancelled',
      title: notification.title,
      planId: meta.planId,
      before: meta.before.startsAtUtc ? at(meta.before.startsAtUtc) : null,
      after: scheduleChanged ? at(meta.after.startsAtUtc) : null,
      location: meta.changedFields.includes('locationText')
        ? { before: meta.before.locationText ?? null, after: meta.after.locationText ?? null }
        : null,
    };
  },

  /** Procesa los recordatorios vencidos. Un fallo no detiene el resto del ciclo: se registra. */
  async dispatchDueReminders() {
    const summary = { sent: 0, cancelled: 0, failed: 0 };
    for (const row of await remindersService.findDue(clock.now(), BATCH_SIZE)) {
      let outcome: Outcome;
      try {
        outcome = await deliverReminder(row);
      } catch (err) {
        summary.failed++;
        logger.error(
          { reminderId: row.id, err: err instanceof Error ? err.message : String(err) },
          'Reminder dispatch failed',
        );
        continue;
      }
      if (outcome.kind === 'cancelled') summary.cancelled++;
      if (outcome.kind !== 'sent') continue;
      summary.sent++;
      if (!outcome.email) continue;
      try {
        await enqueueSendEmail(outcome.email);
      } catch (err) {
        // La notificación y el envío ya están confirmados: el envío sigue `queued` y
        // `reconcileEmailDeliveries` lo reencola al reiniciar el worker.
        logger.error(
          {
            reminderId: row.id,
            deliveryId: outcome.email.deliveryId,
            err: err instanceof Error ? err.message : String(err),
          },
          'Reminder email enqueue failed',
        );
      }
    }
    return summary;
  },

  /** Datos del correo de recordatorio, o `null` si la notificación ya no existe. */
  async getReminderEmail(notificationId: number) {
    const notification = await notificationsRepository.findById(notificationId);
    if (!notification) return null;
    const meta = notification.metadata as unknown as ReminderMetadata;
    const recipient = (await usersService.getReminderRecipient(notification.userId))!; // FK con CASCADE
    const startsAt = 'planId' in meta ? meta.startsAtUtc : meta.scheduledAtUtc;
    const common = {
      title: notification.title,
      fireAtUtc: new Date(meta.fireAtUtc),
      ...formatLocalDateTime(new Date(startsAt), recipient.timezone),
    };
    return 'planId' in meta
      ? { target: 'plan' as const, planId: meta.planId, ...common }
      : { target: 'task' as const, taskId: meta.taskId, ...common };
  },

  async list(userId: number, query: ListNotificationsQuery) {
    // El cursor debe ser una notificación propia: si no, no se revela nada de la ajena (RN-PRO-1).
    const after =
      query.cursor === undefined
        ? undefined
        : await notificationsRepository.findOwned(query.cursor, userId);
    if (query.cursor !== undefined && !after) {
      throw new AppError('VALIDATION_ERROR', 'Revisa los campos marcados.', {
        errors: [{ field: 'cursor', message: 'El cursor no es válido.' }],
      });
    }
    // Se pide una fila de más para saber si hay otra página.
    const rows = await notificationsRepository.list(userId, after ?? undefined, query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      items: page.map(toNotificationDto),
      nextCursor: hasMore ? String(page[page.length - 1]!.id) : null,
    };
  },

  async unreadCount(userId: number) {
    return { count: await notificationsRepository.countUnread(userId) };
  },

  /** Idempotente: si ya estaba leída no se escribe nada y conserva su `readAt`. */
  async markRead(userId: number, notificationId: number) {
    await notificationsRepository.markRead(notificationId, userId, clock.now());
    const notification = await notificationsRepository.findOwned(notificationId, userId);
    if (!notification) throw new AppError('NOT_FOUND', 'Esta notificación no existe.');
    return toNotificationDto(notification);
  },

  async markAllRead(userId: number) {
    await notificationsRepository.markAllRead(userId, clock.now());
  },
};
