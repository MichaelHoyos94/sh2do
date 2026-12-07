import { Prisma } from '../../generated/prisma/client.js';
import { clock } from '../../shared/clock.js';
import { runInTransaction } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import { logger } from '../../shared/logger.js';
import { emailDeliveriesRepository as deliveries } from '../../shared/mail/email-deliveries.repository.js';
import { enqueueSendEmail, type SendEmailJob } from '../../shared/queue/queues.js';
import { formatLocalDateTime } from '../../shared/time.js';
import { remindersService } from '../reminders/reminders.service.js';
import { tasksService } from '../tasks/tasks.service.js';
import { usersService } from '../users/users.service.js';
import { notificationsRepository } from './notifications.repository.js';
import { toNotificationDto, type ListNotificationsQuery } from './notifications.schemas.js';

const BATCH_SIZE = 100;

type DueReminder = Awaited<ReturnType<typeof remindersService.findDue>>[number];

/** Datos del recordatorio que viajan en `notifications.metadata` (fechas en ISO). */
interface ReminderMetadata {
  taskId: number;
  minutesBefore: number;
  scheduledAtUtc: string;
  fireAtUtc: string;
}

type Outcome = { kind: 'skipped' } | { kind: 'cancelled' } | { kind: 'sent'; email?: SendEmailJob };

/** Un recordatorio = una transacción (R-04). El correo se encola fuera, tras el commit. */
async function deliverReminder(due: DueReminder): Promise<Outcome> {
  return runInTransaction(async (tx): Promise<Outcome> => {
    // Reclamar primero: si otro ciclo o STD-15 ya lo tomó o lo borró, no hay nada que hacer.
    // Se revalida con la fila releída en la transacción, no con la lectura de `findDue` (R-05).
    const row = await remindersService.claim(tx, due.id);
    if (!row) return { kind: 'skipped' };

    const now = clock.now();
    const target = await tasksService.getReminderTarget(row.taskOccurrenceId!, tx);
    const reason = target
      ? remindersService.staleReason(row, target, now)
      : 'task occurrence missing';
    if (!target || reason) {
      await remindersService.cancel(tx, row.id);
      logger.info({ reminderId: row.id, reason }, 'Reminder cancelled');
      return { kind: 'cancelled' };
    }

    // La FK de la tarea a `users` garantiza que el usuario existe.
    const recipient = (await usersService.getReminderRecipient(target.userId, tx))!;
    const scheduledAt = target.scheduledAtUtc!; // staleReason ya descartó el caso sin instante
    const { date, time } = formatLocalDateTime(scheduledAt, recipient.timezone);
    const metadata: ReminderMetadata = {
      taskId: target.taskId,
      minutesBefore: row.reminderSetting.minutesBefore,
      scheduledAtUtc: scheduledAt.toISOString(),
      fireAtUtc: row.fireAtUtc.toISOString(),
    };

    let notification;
    try {
      notification = await notificationsRepository.create(tx, {
        userId: target.userId,
        taskOccurrenceId: row.taskOccurrenceId,
        scheduledReminderId: row.id,
        kind: 'reminder',
        title: target.title,
        body: `Programado para el ${date} a las ${time}.`,
        metadata: { ...metadata },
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

export const notificationsService = {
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
    return {
      taskId: meta.taskId,
      title: notification.title,
      fireAtUtc: new Date(meta.fireAtUtc),
      ...formatLocalDateTime(new Date(meta.scheduledAtUtc), recipient.timezone),
    };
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
