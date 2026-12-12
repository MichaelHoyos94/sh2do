import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationsService } from '../src/modules/notifications/notifications.service.js';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import { enqueueSendEmail } from '../src/shared/queue/queues.js';
import { processEmailJob } from '../src/worker/email.processor.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const LINKS = '/api/v1/share-links';
const NOW = new Date('2026-12-01T12:00:00Z');
// Bogotá es UTC-5 sin horario de verano: 09:00 locales = 14:00Z.
const PLAN = { title: 'Cena de amigos', startDate: '2026-12-10', startTime: '09:00' };
const AT_60 = '2026-12-10T13:00:00.000Z';
const AFTER_60 = new Date('2026-12-10T13:00:10Z');

let ownerToken: string;
let guestToken: string;
let planId: number;
let linkToken: string;

const at = (d: Date) => vi.spyOn(clock, 'now').mockReturnValue(d);
const verify = (email: string) =>
  prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });
const getR = (as = ownerToken, id: number | string = planId) =>
  http().get(`${PLANS}/${id}/reminders`).set(bearer(as));
const putR = (minutes: number[], as = ownerToken, id: number | string = planId) =>
  http()
    .put(`${PLANS}/${id}/reminders`)
    .set(bearer(as))
    .send({ reminders: minutes.map((minutesBefore) => ({ minutesBefore })) });
const rsvp = (response: string) =>
  http().put(`${LINKS}/${linkToken}/rsvp`).set(bearer(guestToken)).send({ response });
const participant = (email: string) =>
  prisma.planParticipant.findFirstOrThrow({ where: { planId, user: { email } } });
const pending = (email: string) =>
  prisma.scheduledReminder.findMany({
    where: { status: 'pending', planParticipant: { user: { email } } },
    orderBy: { fireAtUtc: 'asc' },
  });
const settings = async (email: string) =>
  prisma.reminderSetting.findMany({
    where: { planParticipantId: (await participant(email)).id },
    orderBy: { slot: 'asc' },
  });
const minutesOf = (res: { body: { items: { minutesBefore: number }[] } }) =>
  res.body.items.map((i) => i.minutesBefore);

beforeEach(async () => {
  at(NOW);
  ownerToken = (await registerUser()).accessToken;
  await verify('ana@example.com');
  planId = (await http().post(PLANS).set(bearer(ownerToken)).send(PLAN)).body.id;
  const { url } = (await http().post(`${PLANS}/${planId}/share-link`).set(bearer(ownerToken))).body;
  linkToken = url.slice(`${env.APP_URL}/p/`.length);
  guestToken = (await registerUser({ email: 'beto@example.com', displayName: 'Beto' })).accessToken;
  await verify('beto@example.com');
  await rsvp('going');
  vi.mocked(enqueueSendEmail).mockClear();
});

describe('GET/PUT /plans/:planId/reminders: CA-01', () => {
  it('creator and a going guest each set up to 3, with the instant computed in the plan zone', async () => {
    for (const token of [ownerToken, guestToken]) {
      const res = await putR([1440, 15, 60], token);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        items: [
          { minutesBefore: 15, remindAt: '2026-12-10T13:45:00.000Z' },
          { minutesBefore: 60, remindAt: AT_60 },
          { minutesBefore: 1440, remindAt: '2026-12-09T14:00:00.000Z' },
        ],
      });
      expect((await getR(token)).body).toEqual(res.body);
    }
    expect(await pending('ana@example.com')).toHaveLength(3);
    expect(await pending('beto@example.com')).toHaveLength(3);
  });

  it('subtracts whole calendar days in the plan zone across a DST change', async () => {
    const ny = (await registerUser({ email: 'ny@example.com', timezone: 'America/New_York' }))
      .accessToken;
    await verify('ny@example.com');
    // 2027-03-14 es el cambio de horario en Nueva York: 09:00 EDT = 13:00Z; el día anterior 09:00 EST = 14:00Z.
    const dst = (
      await http()
        .post(PLANS)
        .set(bearer(ny))
        .send({ title: 'Brunch', startDate: '2027-03-14', startTime: '09:00' })
    ).body.id;

    const res = await putR([1440], ny, dst);

    expect(res.body.items).toEqual([{ minutesBefore: 1440, remindAt: '2027-03-13T14:00:00.000Z' }]);
  });

  it('replaces the set in stable slots and clears it with []', async () => {
    await putR([15, 60, 1440]);
    const res = await putR([30]);
    expect(minutesOf(res)).toEqual([30]);
    expect((await settings('ana@example.com')).map((s) => [s.slot, s.enabled])).toEqual([
      [1, true],
      [2, false],
      [3, false],
    ]);
    expect(await pending('ana@example.com')).toHaveLength(1);

    expect((await putR([])).body).toEqual({ items: [] });
    expect(await pending('ana@example.com')).toHaveLength(0);
  });

  it('the same set writes nothing', async () => {
    await putR([15, 60]);
    const before = {
      settings: await settings('ana@example.com'),
      pending: await pending('ana@example.com'),
      plan: await prisma.plan.findUniqueOrThrow({ where: { id: planId } }),
    };

    expect((await putR([60, 15])).status).toBe(200);

    expect(await settings('ana@example.com')).toEqual(before.settings);
    expect(await pending('ana@example.com')).toEqual(before.pending);
    expect((await prisma.plan.findUniqueOrThrow({ where: { id: planId } })).updatedAt).toEqual(
      before.plan.updatedAt,
    );
  });

  it('saves an instant that already passed but does not schedule it', async () => {
    const res = await putR([43_200, 60]); // 30 días antes: 2026-11-10, ya pasó

    expect(res.body.items[1]).toEqual({
      minutesBefore: 43_200,
      remindAt: '2026-11-10T14:00:00.000Z',
    });
    expect((await pending('ana@example.com')).map((r) => r.fireAtUtc.toISOString())).toEqual([
      AT_60,
    ]);
  });

  it.each([
    ['more than 3', [1, 2, 3, 4], 'Máximo 3 recordatorios por plan.'],
    ['repeated', [15, 15], 'No repitas la misma anticipación.'],
    ['out of range', [43_201], 'La anticipación debe estar entre 0 minutos y 30 días.'],
    ['negative', [-1], 'La anticipación debe estar entre 0 minutos y 30 días.'],
  ])('answers 422 for %s', async (_name, minutes, message) => {
    const res = await putR(minutes);

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors[0].message).toBe(message);
    expect(await settings('ana@example.com')).toHaveLength(0);
  });

  it('answers 401 without session', async () => {
    expect((await http().get(`${PLANS}/${planId}/reminders`)).status).toBe(401);
    expect((await http().put(`${PLANS}/${planId}/reminders`).send({ reminders: [] })).status).toBe(
      401,
    );
  });

  it('answers 404 for a stranger, a not_going guest, an unknown or a malformed id', async () => {
    const stranger = (await registerUser({ email: 'caro@example.com' })).accessToken;
    await rsvp('not_going');

    for (const token of [stranger, guestToken]) {
      for (const res of [await getR(token), await putR([15], token)]) {
        expect(res.status).toBe(404);
        expect(res.body).toMatchObject({ code: 'NOT_FOUND', detail: 'Este plan no existe.' });
      }
    }
    expect((await getR(ownerToken, planId + 1000)).status).toBe(404);
    expect((await putR([15], ownerToken, planId + 1000)).status).toBe(404);
    for (const id of ['abc', 0]) {
      expect((await getR(ownerToken, id)).status).toBe(404);
      // 404 antes que 422: un id inválido no llega a validar el body
      const res = await http().put(`${PLANS}/${id}/reminders`).set(bearer(ownerToken)).send({});
      expect(res.status).toBe(404);
    }
    expect(await settings('beto@example.com')).toHaveLength(0);
  });

  it('answers 409 on a cancelled or finished plan, also with [], but GET still works', async () => {
    await putR([15]);
    await prisma.plan.update({
      where: { id: planId },
      data: { startsAtUtc: new Date('2026-11-01') },
    });
    for (const body of [[15], []]) {
      const res = await putR(body);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PLAN_FINISHED');
    }
    await prisma.plan.update({ where: { id: planId }, data: { status: 'cancelled' } });
    expect((await putR([])).body.code).toBe('PLAN_CANCELLED');

    expect(minutesOf(await getR())).toEqual([15]);
  });
});

describe('CA-02: independent between users', () => {
  it('each participant reads and changes only their own', async () => {
    await putR([15]);
    await putR([60, 1440], guestToken);
    const guestBefore = await pending('beto@example.com');

    await putR([30]);

    expect(minutesOf(await getR(ownerToken))).toEqual([30]);
    expect(minutesOf(await getR(guestToken))).toEqual([60, 1440]);
    expect(await pending('beto@example.com')).toEqual(guestBefore);
  });
});

describe('CA-03: reschedule when the plan date or time changes', () => {
  it('moves the pending notices of every going participant in the same transaction', async () => {
    await putR([60]);
    await putR([15, 1440], guestToken);

    const res = await http()
      .patch(`${PLANS}/${planId}`)
      .set(bearer(ownerToken))
      .send({ startTime: '10:00' });

    expect(res.status).toBe(200);
    const fires = async (email: string) =>
      (await pending(email)).map((r) => r.fireAtUtc.toISOString());
    expect(await fires('ana@example.com')).toEqual(['2026-12-10T14:00:00.000Z']);
    expect(await fires('beto@example.com')).toEqual([
      '2026-12-09T15:00:00.000Z',
      '2026-12-10T14:45:00.000Z',
    ]);
    expect(minutesOf(await getR(guestToken))).toEqual([15, 1440]);
    expect((await getR(guestToken)).body.items[0].remindAt).toBe('2026-12-10T14:45:00.000Z');
  });

  it('changing only the title leaves the scheduled notices untouched', async () => {
    await putR([60]);
    const before = await pending('ana@example.com');

    await http().patch(`${PLANS}/${planId}`).set(bearer(ownerToken)).send({ title: 'Cena' });

    expect(await pending('ana@example.com')).toEqual(before);
  });

  it('does not send a notice whose fire time changed (revalidation)', async () => {
    await putR([60]);
    await prisma.plan.update({
      where: { id: planId },
      data: { startsAtUtc: new Date('2026-12-10T15:00:00Z') }, // sin reprogramar, a propósito
    });
    at(AFTER_60);

    expect(await notificationsService.dispatchDueReminders()).toEqual({
      sent: 0,
      cancelled: 1,
      failed: 0,
    });
    expect(await prisma.notification.count()).toBe(0);
  });
});

describe('CA-04: cancelled with not_going, a cancelled plan or a finished one', () => {
  it('not_going disables the slots and clears the pending; going again starts empty', async () => {
    await putR([15, 60], guestToken);
    await putR([60]);

    expect((await rsvp('not_going')).status).toBe(200);

    expect((await settings('beto@example.com')).every((s) => !s.enabled)).toBe(true);
    expect(await pending('beto@example.com')).toHaveLength(0);
    expect(await pending('ana@example.com')).toHaveLength(1);
    await rsvp('going');
    expect((await getR(guestToken)).body).toEqual({ items: [] });
  });

  it('cancelling the plan leaves nobody with pending notices and keeps the settings', async () => {
    await putR([60]);
    await putR([15], guestToken);

    const res = await http().post(`${PLANS}/${planId}/cancel`).set(bearer(ownerToken));

    expect(res.status).toBe(200);
    expect(await pending('ana@example.com')).toHaveLength(0);
    expect(await pending('beto@example.com')).toHaveLength(0);
    expect(minutesOf(await getR(guestToken))).toEqual([15]);
  });

  it('the dispatcher cancels notices of a cancelled plan, a participant not going or too late', async () => {
    await putR([60]);
    await putR([60], guestToken);
    await prisma.plan.update({ where: { id: planId }, data: { status: 'cancelled' } });
    at(AFTER_60);
    expect((await notificationsService.dispatchDueReminders()).cancelled).toBe(2);

    await prisma.plan.update({ where: { id: planId }, data: { status: 'active' } });
    await prisma.scheduledReminder.updateMany({ data: { status: 'pending' } });
    await prisma.planParticipant.update({
      where: { id: (await participant('beto@example.com')).id },
      data: { rsvpStatus: 'not_going' },
    });
    expect(await notificationsService.dispatchDueReminders()).toEqual({
      sent: 1, // el del creador, que sigue vigente
      cancelled: 1,
      failed: 0,
    });

    await prisma.scheduledReminder.updateMany({ data: { status: 'pending' } });
    await prisma.notification.deleteMany();
    at(new Date('2026-12-10T15:10:00Z')); // más de 2 h después del aviso
    expect((await notificationsService.dispatchDueReminders()).cancelled).toBe(2);
    expect(await prisma.notification.count()).toBe(0);
  });

  it('QA m1: once the plan started only the exact-time notice is sent (RN-REM-3)', async () => {
    await putR([0, 60]);
    at(new Date('2026-12-10T14:30:00Z')); // el plan empezó a las 14:00Z; ninguno lleva 2 h de retraso

    expect(await notificationsService.dispatchDueReminders()).toEqual({
      sent: 1,
      cancelled: 1,
      failed: 0,
    });
    const notification = await prisma.notification.findFirstOrThrow();
    expect(notification.metadata).toMatchObject({ minutesBefore: 0 });
  });
});

describe('dispatch: notification and email', () => {
  it('stores the plan notification in the current zone of the user and queues the email', async () => {
    await putR([60], guestToken);
    await prisma.user.update({
      where: { email: 'beto@example.com' },
      data: { timezone: 'Asia/Tokyo' },
    });
    at(AFTER_60);

    expect(await notificationsService.dispatchDueReminders()).toEqual({
      sent: 1,
      cancelled: 0,
      failed: 0,
    });

    const reminder = (await prisma.scheduledReminder.findMany())[0]!;
    const notification = await prisma.notification.findFirstOrThrow();
    expect(notification).toMatchObject({
      kind: 'reminder',
      userId: (await prisma.user.findUniqueOrThrow({ where: { email: 'beto@example.com' } })).id,
      planId,
      taskOccurrenceId: null,
      scheduledReminderId: reminder.id,
      title: 'Cena de amigos',
      body: 'Empieza el 10 de diciembre de 2026 a las 23:00.',
      metadata: {
        planId,
        minutesBefore: 60,
        startsAtUtc: '2026-12-10T14:00:00.000Z',
        fireAtUtc: AT_60,
      },
      eventKey: reminder.dedupeKey,
    });
    expect(reminder.dedupeKey).toBe(
      `plan-reminder:${reminder.reminderSettingId}:${reminder.planParticipantId}:${Date.parse(AT_60) / 1000}`,
    );
    expect(enqueueSendEmail).toHaveBeenCalledOnce();

    const delivery = await prisma.emailDelivery.findFirstOrThrow({ where: { kind: 'reminder' } });
    const transport = { sendMail: vi.fn().mockResolvedValue({ messageId: '<m@mailpit>' }) };
    await processEmailJob(
      { data: { deliveryId: delivery.id, displayName: 'Beto' }, attemptsMade: 0, opts: {} },
      transport,
    );
    const mail = transport.sendMail.mock.calls[0]![0];
    expect(mail.subject).toBe('Recordatorio: Cena de amigos');
    expect(mail.text).toContain(
      'Te recordamos el plan «Cena de amigos», que empieza el 10 de diciembre de 2026 a las 23:00.',
    );
    expect(mail.text).toContain(`Ver plan: ${env.APP_URL}/plans/${planId}`);
    expect(mail.html).toContain(`href="${env.APP_URL}/plans/${planId}">Ver plan</a>`);
  });

  it('sends no email when the preference is off, and a repeated event does not duplicate', async () => {
    await putR([60]);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    await prisma.userPreference.create({
      data: { userId: owner.id, emailRemindersEnabled: false },
    });
    at(AFTER_60);

    await notificationsService.dispatchDueReminders();
    await prisma.scheduledReminder.updateMany({ data: { status: 'pending' } });
    const second = await notificationsService.dispatchDueReminders();

    expect(second.sent).toBe(1);
    expect(await prisma.notification.count()).toBe(1);
    expect(await prisma.emailDelivery.count({ where: { kind: 'reminder' } })).toBe(0);
    expect(enqueueSendEmail).not.toHaveBeenCalled();
  });
});
