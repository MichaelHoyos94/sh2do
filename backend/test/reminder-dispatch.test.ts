import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationsRepository } from '../src/modules/notifications/notifications.repository.js';
import { notificationsService } from '../src/modules/notifications/notifications.service.js';
import { remindersService } from '../src/modules/reminders/reminders.service.js';
import { clock } from '../src/shared/clock.js';
import { prisma } from '../src/shared/db/prisma.js';
import { enqueueSendEmail } from '../src/shared/queue/queues.js';
import { processReminderDispatch } from '../src/worker/reminders.processor.js';
import { bearer, http, registerUser } from './helpers.js';

// Bogotá es UTC-5 sin horario de verano: 09:00 locales = 14:00Z. Con 60 min de anticipación avisa a las 13:00Z.
const CREATED_AT = '2026-12-01T12:00:00Z';
const SECONDS_AFTER = '2026-12-05T13:00:10Z';

let token: string;

const at = (iso: string) => vi.spyOn(clock, 'now').mockReturnValue(new Date(iso));

/** Crea un pendiente con sus recordatorios por la API (con el reloj en CREATED_AT). */
async function createTask(date = '2026-12-05', minutes = [60], title = 'Cita') {
  at(CREATED_AT);
  const created = await http()
    .post('/api/v1/tasks')
    .set(bearer(token))
    .send({ title, scheduledDate: date, scheduledTime: '09:00' });
  const id = created.body.id as number;
  await http()
    .put(`/api/v1/tasks/${id}/reminders`)
    .set(bearer(token))
    .send({ reminders: minutes.map((minutesBefore) => ({ minutesBefore })) });
  return id;
}

const reminderRows = (taskId: number) =>
  prisma.scheduledReminder.findMany({
    where: { taskOccurrence: { taskId } },
    orderBy: { fireAtUtc: 'asc' },
  });

// El registro también crea un correo (verificación): se cuentan solo los de recordatorio.
const reminderEmails = () => prisma.emailDelivery.count({ where: { kind: 'reminder' } });

beforeEach(async () => {
  at(CREATED_AT);
  token = (await registerUser()).accessToken;
  vi.mocked(enqueueSendEmail).mockClear(); // el registro encola el correo de verificación
});

describe('dispatchDueReminders: CA-01 se procesa a su hora', () => {
  it('processes the due reminder and leaves the future one pending', async () => {
    const due = await createTask('2026-12-05', [60], 'Hoy');
    const later = await createTask('2026-12-20', [60], 'Luego');
    at(SECONDS_AFTER);

    expect(await notificationsService.dispatchDueReminders()).toEqual({
      sent: 1,
      cancelled: 0,
      failed: 0,
    });

    expect((await reminderRows(due))[0]!.status).toBe('sent');
    expect((await reminderRows(later))[0]!.status).toBe('pending');
  });
});

describe('dispatchDueReminders: CA-02 notificación interna persistente', () => {
  it('stores the notification in the current timezone of the user and marks the reminder as sent', async () => {
    const id = await createTask();
    // La zona actual del usuario manda sobre la del pendiente (R-07): Tokio es UTC+9.
    await prisma.user.updateMany({ data: { timezone: 'Asia/Tokyo' } });
    at(SECONDS_AFTER);

    expect(await processReminderDispatch()).toEqual({ sent: 1, cancelled: 0, failed: 0 });

    const reminder = (await reminderRows(id))[0]!;
    const notification = await prisma.notification.findFirstOrThrow();
    expect(notification).toMatchObject({
      kind: 'reminder',
      userId: (await prisma.user.findFirstOrThrow()).id,
      taskOccurrenceId: reminder.taskOccurrenceId,
      scheduledReminderId: reminder.id,
      title: 'Cita',
      body: 'Programado para el 5 de diciembre de 2026 a las 23:00.',
      metadata: {
        taskId: id,
        minutesBefore: 60,
        scheduledAtUtc: '2026-12-05T14:00:00.000Z',
        fireAtUtc: '2026-12-05T13:00:00.000Z',
      },
      eventKey: reminder.dedupeKey,
      readAt: null,
    });
    expect(reminder).toMatchObject({
      status: 'sent',
      attempts: 1,
      sentAt: new Date(SECONDS_AFTER),
      lastAttemptAt: new Date(SECONDS_AFTER),
    });
  });
});

describe('dispatchDueReminders: CA-03 correo según la preferencia', () => {
  it('without preferences queues the email after commit, linked to the notification', async () => {
    await createTask();
    at(SECONDS_AFTER);
    let queuedDelivery: unknown;
    vi.mocked(enqueueSendEmail).mockImplementation(async (job) => {
      // El job solo se encola cuando el registro durable ya es visible fuera de la transacción.
      queuedDelivery = await prisma.emailDelivery.findUnique({ where: { id: job.deliveryId } });
      return {} as never;
    });

    await notificationsService.dispatchDueReminders();

    const notification = await prisma.notification.findFirstOrThrow();
    const delivery = await prisma.emailDelivery.findFirstOrThrow({ where: { kind: 'reminder' } });
    expect(delivery).toMatchObject({
      kind: 'reminder',
      status: 'queued',
      notificationId: notification.id,
      recipientEmail: 'ana@example.com',
      dedupeKey: `reminder:${notification.id}`,
    });
    expect(queuedDelivery).toMatchObject({ id: delivery.id });
    expect(enqueueSendEmail).toHaveBeenCalledOnce();
    expect(enqueueSendEmail).toHaveBeenCalledWith({ deliveryId: delivery.id, displayName: 'Ana' });
  });

  it('with email reminders disabled creates the notification but no email', async () => {
    await createTask();
    const user = await prisma.user.findFirstOrThrow();
    await prisma.userPreference.create({
      data: { userId: user.id, emailRemindersEnabled: false },
    });
    at(SECONDS_AFTER);

    await notificationsService.dispatchDueReminders();

    expect(await prisma.notification.count()).toBe(1);
    expect(await reminderEmails()).toBe(0);
    expect(enqueueSendEmail).not.toHaveBeenCalled();
  });
});

describe('dispatchDueReminders: CA-04 sin avisos obsoletos ni duplicados', () => {
  it('cancels a reminder that is more than 2 hours late', async () => {
    const id = await createTask();
    at('2026-12-05T15:00:01Z'); // 2 h y 1 s después de las 13:00Z

    expect(await notificationsService.dispatchDueReminders()).toMatchObject({ cancelled: 1 });

    expect((await reminderRows(id))[0]!.status).toBe('cancelled');
    expect(await prisma.notification.count()).toBe(0);
    expect(await reminderEmails()).toBe(0);
  });

  it('catches up on a reminder overdue while the worker was down, up to exactly 2 hours late', async () => {
    await createTask();
    at('2026-12-05T15:00:00Z');

    expect(await notificationsService.dispatchDueReminders()).toMatchObject({ sent: 1 });
  });

  // Cambios que llegan sin pasar por la API (esa borra las filas `pending`): el despachador revalida.
  it.each([
    [
      'the task is completed',
      (id: number) =>
        prisma.taskOccurrence.updateMany({ where: { taskId: id }, data: { status: 'completed' } }),
    ],
    [
      'the task lost its date and time',
      (id: number) =>
        prisma.taskOccurrence.updateMany({ where: { taskId: id }, data: { scheduledAtUtc: null } }),
    ],
    [
      'the reminder was turned off',
      (id: number) =>
        prisma.reminderSetting.updateMany({ where: { taskId: id }, data: { enabled: false } }),
    ],
    [
      'the task moved to another instant',
      (id: number) =>
        prisma.taskOccurrence.updateMany({
          where: { taskId: id },
          data: { scheduledAtUtc: new Date('2026-12-06T14:00:00Z') },
        }),
    ],
  ])('cancels the reminder without notifying when %s', async (_name, change) => {
    const id = await createTask();
    await change(id);
    at(SECONDS_AFTER);

    expect(await notificationsService.dispatchDueReminders()).toEqual({
      sent: 0,
      cancelled: 1,
      failed: 0,
    });

    expect((await reminderRows(id))[0]!.status).toBe('cancelled');
    expect(await prisma.notification.count()).toBe(0);
    expect(await reminderEmails()).toBe(0);
  });

  it('revalidates with the setting read inside the transaction, not the batch snapshot', async () => {
    const id = await createTask();
    at(SECONDS_AFTER);
    // El recordatorio se apaga después de que el ciclo leyó el lote y antes de reclamarlo.
    const claim = remindersService.claim;
    vi.spyOn(remindersService, 'claim').mockImplementationOnce(async (db, reminderId) => {
      await prisma.reminderSetting.updateMany({ where: { taskId: id }, data: { enabled: false } });
      return claim(db, reminderId);
    });

    expect(await notificationsService.dispatchDueReminders()).toMatchObject({ cancelled: 1 });
    expect(await prisma.notification.count()).toBe(0);
  });

  it('notifies once across consecutive and simultaneous cycles', async () => {
    await createTask();
    at(SECONDS_AFTER);

    await Promise.all([
      notificationsService.dispatchDueReminders(),
      notificationsService.dispatchDueReminders(),
    ]);
    await notificationsService.dispatchDueReminders();

    expect(await prisma.notification.count()).toBe(1);
    expect(await reminderEmails()).toBe(1);
    expect(enqueueSendEmail).toHaveBeenCalledOnce();
  });

  it('does not duplicate when a notification with the same event key already exists', async () => {
    const id = await createTask();
    const reminder = (await reminderRows(id))[0]!;
    await prisma.notification.create({
      data: {
        userId: (await prisma.user.findFirstOrThrow()).id,
        kind: 'reminder',
        title: 'Cita',
        eventKey: reminder.dedupeKey,
      },
    });
    at(SECONDS_AFTER);

    expect(await notificationsService.dispatchDueReminders()).toMatchObject({
      sent: 1,
      failed: 0,
    });

    expect(await prisma.notification.count()).toBe(1);
    expect(await reminderEmails()).toBe(0);
    expect((await reminderRows(id))[0]!.status).toBe('sent');
  });
});

describe('dispatchDueReminders: CA-05 fallos y reconciliación', () => {
  it('keeps going after a failure, leaves it pending and retries it in the next cycle', async () => {
    // Se procesan del más antiguo al más nuevo: el de 90 min (12:30Z) falla primero.
    const first = await createTask('2026-12-05', [90], 'Primera');
    const second = await createTask('2026-12-05', [60], 'Segunda');
    at(SECONDS_AFTER);
    vi.spyOn(notificationsRepository, 'create').mockRejectedValueOnce(new Error('db down'));

    expect(await notificationsService.dispatchDueReminders()).toEqual({
      sent: 1,
      cancelled: 0,
      failed: 1,
    });
    expect((await reminderRows(first))[0]!.status).toBe('pending');
    expect((await reminderRows(second))[0]!.status).toBe('sent');
    expect(await prisma.notification.count()).toBe(1);

    expect(await notificationsService.dispatchDueReminders()).toMatchObject({ sent: 1, failed: 0 });
    expect(await prisma.notification.count()).toBe(2);
  });

  it('counts a reminder once as sent when only the email enqueue fails, keeping the email queued', async () => {
    await createTask();
    at(SECONDS_AFTER);
    vi.mocked(enqueueSendEmail).mockRejectedValueOnce(new Error('redis down'));

    expect(await notificationsService.dispatchDueReminders()).toEqual({
      sent: 1,
      cancelled: 0,
      failed: 0,
    });
    expect(await prisma.notification.count()).toBe(1);
    expect(
      await prisma.emailDelivery.findFirstOrThrow({ where: { kind: 'reminder' } }),
    ).toMatchObject({ status: 'queued' });
  });
});
