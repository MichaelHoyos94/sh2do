import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import type { MailTransport } from '../src/shared/mail/mailer.js';
import { enqueueSendEmail } from '../src/shared/queue/queues.js';
import { planChangeTemplate } from '../src/shared/mail/templates/plan-change.js';
import { processEmailJob } from '../src/worker/email.processor.js';
import { reconcileEmailDeliveries } from '../src/worker/reconcile.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const LINKS = '/api/v1/share-links';
const NOW = new Date('2026-12-01T12:00:00Z');
// Bogotá es UTC-5: 09:00 locales = 14:00Z. Tokio es UTC+9: 23:00 del mismo día.
const PLAN = { title: 'Cena de amigos', startDate: '2026-12-10', startTime: '09:00' };

let ownerToken: string;
let planId: number;
let linkToken: string;
const tokens: Record<string, string> = {};

const at = (d: Date) => vi.spyOn(clock, 'now').mockReturnValue(d);
const patch = (body: object) =>
  http().patch(`${PLANS}/${planId}`).set(bearer(ownerToken)).send(body);
const cancel = () => http().post(`${PLANS}/${planId}/cancel`).set(bearer(ownerToken));
const rsvp = (who: string, response: string) =>
  http().put(`${LINKS}/${linkToken}/rsvp`).set(bearer(tokens[who]!)).send({ response });
const notificationsOf = (email: string) =>
  prisma.notification.findMany({ where: { user: { email } }, orderBy: { id: 'asc' } });
const events = () => prisma.planChangeEvent.findMany({ orderBy: { id: 'asc' } });
const transport = (): MailTransport => ({
  sendMail: vi.fn().mockResolvedValue({ messageId: '<m@mailpit>' }),
});

async function addGuest(key: string, extra: Record<string, unknown> = {}) {
  const email = `${key}@example.com`;
  tokens[key] = (await registerUser({ email, displayName: key, ...extra })).accessToken;
  await prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });
}

beforeEach(async () => {
  at(NOW);
  ownerToken = (await registerUser()).accessToken;
  await prisma.user.update({ where: { email: 'ana@example.com' }, data: { emailVerifiedAt: NOW } });
  planId = (await http().post(PLANS).set(bearer(ownerToken)).send(PLAN)).body.id;
  const { url } = (await http().post(`${PLANS}/${planId}/share-link`).set(bearer(ownerToken))).body;
  linkToken = url.slice(`${env.APP_URL}/p/`.length);
  await addGuest('beto');
  await addGuest('carla');
  await addGuest('dani', { timezone: 'Asia/Tokyo' });
  await rsvp('beto', 'going');
  await rsvp('carla', 'not_going');
  await rsvp('dani', 'going');
  await prisma.user.update({
    where: { email: 'dani@example.com' },
    data: { preference: { create: { emailRemindersEnabled: false } } },
  });
  vi.mocked(enqueueSendEmail).mockClear();
});

describe('PATCH /plans/:id: CA-01 solo cambios reales de fecha, hora o ubicación', () => {
  it('records one event with the changed fields and notifies each going guest once', async () => {
    const res = await patch({ startTime: '20:30', locationText: 'Bar La Esquina' });

    expect(res.status).toBe(200);
    const [event] = await events();
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    expect(await events()).toHaveLength(1);
    expect(event).toMatchObject({
      planId,
      changedByUserId: owner.id,
      eventType: 'updated',
      changedFields: ['startTime', 'locationText'],
      beforeData: {
        startTime: '09:00',
        startsAtUtc: '2026-12-10T14:00:00.000Z',
        timezone: 'America/Bogota',
        locationText: null,
      },
      afterData: {
        startTime: '20:30',
        startsAtUtc: '2026-12-11T01:30:00.000Z',
        timezone: 'America/Bogota',
        locationText: 'Bar La Esquina',
      },
    });
    expect(await prisma.notification.count()).toBe(2);
    expect(enqueueSendEmail).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ startDate: '2026-12-11' }, ['startDate']],
    [{ startTime: '10:00' }, ['startTime']],
    [{ locationText: 'Bar' }, ['locationText']],
  ])('%j alone creates one event', async (body, fields) => {
    expect((await patch(body)).status).toBe(200);

    expect((await events()).map((e) => e.changedFields)).toEqual([fields]);
  });

  it('changing then removing the location notifies both times', async () => {
    await patch({ locationText: '  Bar  ' });
    await patch({ locationText: 'Cafe' });
    await patch({ locationText: '' });

    expect((await events()).map((e) => e.afterData)).toEqual([
      { locationText: 'Bar' },
      { locationText: 'Cafe' },
      { locationText: null },
    ]);
    expect((await notificationsOf('beto@example.com')).map((n) => n.body)).toEqual([
      'Nueva ubicación: Bar.',
      'Nueva ubicación: Cafe.',
      'Ya no tiene ubicación.',
    ]);
  });

  it('does not notify for title, description, notes, equal values or whitespace-only differences', async () => {
    await patch({ locationText: 'Bar' });
    vi.mocked(enqueueSendEmail).mockClear();
    const before = await prisma.notification.count();

    for (const body of [
      { title: 'Otro título' },
      { description: 'Algo', notes: 'Notas' },
      { startTime: '09:00', startDate: '2026-12-10' },
      { locationText: '  Bar ' },
    ]) {
      expect((await patch(body)).status).toBe(200);
    }

    expect(await events()).toHaveLength(1);
    expect(await prisma.notification.count()).toBe(before);
    expect(enqueueSendEmail).not.toHaveBeenCalled();
  });

  it('cancelling records a cancelled event and notifies', async () => {
    expect((await cancel()).status).toBe(200);

    const [event] = await events();
    expect(event).toMatchObject({
      eventType: 'cancelled',
      changedFields: ['status'],
      beforeData: { status: 'active', startsAtUtc: '2026-12-10T14:00:00.000Z' },
      afterData: { status: 'cancelled', startsAtUtc: '2026-12-10T14:00:00.000Z' },
    });
    expect((await notificationsOf('beto@example.com'))[0]).toMatchObject({
      kind: 'plan_cancelled',
      body: 'Se canceló. Iba a empezar el 10 de diciembre de 2026 a las 09:00.',
    });
  });

  it('rejects a foreign or anonymous change with 404 and 401, writing no event', async () => {
    expect((await http().patch(`${PLANS}/${planId}`).send({ startTime: '10:00' })).status).toBe(
      401,
    );
    const res = await http()
      .patch(`${PLANS}/${planId}`)
      .set(bearer(tokens.beto!))
      .send({ startTime: '10:00' });

    expect(res.status).toBe(404);
    expect(await events()).toHaveLength(0);
  });
});

describe('CA-02 destinatarios con voy en el momento del evento', () => {
  it('excludes not_going guests and the creator; a late going only receives the next change', async () => {
    await patch({ startTime: '10:00' });
    expect(await notificationsOf('carla@example.com')).toHaveLength(0);
    expect(await notificationsOf('ana@example.com')).toHaveLength(0);

    await rsvp('carla', 'going');
    expect(await notificationsOf('carla@example.com')).toHaveLength(0);

    await patch({ startTime: '11:00' });
    expect(await notificationsOf('carla@example.com')).toHaveLength(1);
  });

  it('records the event even when nobody is going', async () => {
    await prisma.planParticipant.updateMany({
      where: { planId },
      data: { rsvpStatus: 'not_going' },
    });

    expect((await patch({ startTime: '10:00' })).status).toBe(200);

    expect(await events()).toHaveLength(1);
    expect(await prisma.notification.count()).toBe(0);
    expect(enqueueSendEmail).not.toHaveBeenCalled();
  });
});

describe('CA-03 aviso y correo aunque estén desactivados los correos de recordatorio', () => {
  it('stores the notification in the recipient zone and sends the email even 3 hours later', async () => {
    await patch({ startTime: '20:30', locationText: 'Bar La Esquina' });

    const [event] = await events();
    const [notification] = await notificationsOf('dani@example.com');
    expect(notification).toMatchObject({
      kind: 'plan_updated',
      planId,
      planChangeEventId: event!.id,
      eventKey: `plan-change:${event!.id}:${notification!.userId}`,
      title: 'Cena de amigos',
      body: 'Ahora empieza el 11 de diciembre de 2026 a las 10:30. Nueva ubicación: Bar La Esquina.',
      metadata: { planId, eventId: event!.id, changedFields: ['startTime', 'locationText'] },
    });
    const delivery = await prisma.emailDelivery.findFirstOrThrow({
      where: { notificationId: notification!.id },
    });
    expect(delivery).toMatchObject({
      kind: 'plan_updated',
      status: 'queued',
      dedupeKey: `plan_updated:${notification!.id}`,
    });

    at(new Date('2026-12-01T15:00:00Z'));
    const mail = transport();
    await processEmailJob(
      {
        data: { deliveryId: delivery.id, displayName: 'dani' },
        attemptsMade: 0,
        opts: { attempts: 4 },
      },
      mail,
    );

    const sent = vi.mocked(mail.sendMail).mock.calls[0]![0];
    expect(sent.subject).toBe('Cambios en el plan: Cena de amigos');
    expect(sent.text).toContain(
      'Fecha y hora: ahora el 11 de diciembre de 2026 a las 10:30 (antes, el 10 de diciembre de 2026 a las 23:00).',
    );
    expect(sent.text).toContain('Ubicación: ahora Bar La Esquina (antes, sin ubicación).');
    expect(sent.text).toContain(`Ver plan: ${env.APP_URL}/plans/${planId}`);
    expect(
      await prisma.emailDelivery.findUniqueOrThrow({ where: { id: delivery.id } }),
    ).toMatchObject({ status: 'accepted' });
  });

  it('sends the cancellation email with the original start', async () => {
    await cancel();
    const delivery = await prisma.emailDelivery.findFirstOrThrow({
      where: { kind: 'plan_cancelled', user: { email: 'beto@example.com' } },
    });
    const mail = transport();

    await processEmailJob(
      {
        data: { deliveryId: delivery.id, displayName: 'beto' },
        attemptsMade: 0,
        opts: { attempts: 4 },
      },
      mail,
    );

    const sent = vi.mocked(mail.sendMail).mock.calls[0]![0];
    expect(sent.subject).toBe('Plan cancelado: Cena de amigos');
    expect(sent.text).toContain(
      'El plan «Cena de amigos», previsto para el 10 de diciembre de 2026 a las 09:00, se canceló.',
    );
    expect(sent.html).toContain(`/plans/${planId}`);
  });

  it('keeps the emails queued when enqueueing fails and reconciliation requeues them', async () => {
    // Solo las 4 llamadas de esta prueba (2 destinatarios × cambio y cancelación): el mock es global (QA m2).
    const down = new Error('redis down');
    for (let i = 0; i < 4; i++) vi.mocked(enqueueSendEmail).mockRejectedValueOnce(down);

    expect((await patch({ startTime: '10:00' })).status).toBe(200);
    expect((await cancel()).status).toBe(200);

    const kinds = { kind: { in: ['plan_updated' as const, 'plan_cancelled' as const] } };
    const queued = await prisma.emailDelivery.findMany({ where: { ...kinds, status: 'queued' } });
    expect(queued.map((d) => d.kind).sort()).toEqual([
      'plan_cancelled',
      'plan_cancelled',
      'plan_updated',
      'plan_updated',
    ]);
    // Solo se envejecen los de esta feature, no los de verificación del registro (QA m3).
    await prisma.emailDelivery.updateMany({
      where: kinds,
      data: { createdAt: new Date('2026-12-01T11:00:00Z') },
    });
    const enqueue = vi.fn();
    await reconcileEmailDeliveries({ getJob: vi.fn() } as never, enqueue);
    expect(enqueue.mock.calls.map(([job]) => job.deliveryId).sort()).toEqual(
      queued.map((d) => d.id).sort(),
    );
  });

  it('escapes the free text of the creator in the HTML email and words a removed location', () => {
    const mail = planChangeTemplate({
      displayName: 'Beto',
      title: '<b>x</b>',
      url: `${env.APP_URL}/plans/1`,
      cancelled: false,
      before: null,
      after: null,
      location: { before: null, after: 'A & B' },
    });

    expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(mail.html).toContain('Ubicación: ahora A &amp; B (antes, sin ubicación).');
    expect(mail.html).not.toContain('<b>x</b>');

    // QA m1: quitar la ubicación se dice tal cual, no "ahora sin ubicación".
    const removed = planChangeTemplate({
      displayName: 'Beto',
      title: 'Cena',
      url: `${env.APP_URL}/plans/1`,
      cancelled: false,
      before: null,
      after: null,
      location: { before: 'Bar', after: null },
    });
    expect(removed.text).toContain('Ubicación: se quitó (antes, Bar).');
  });
});
