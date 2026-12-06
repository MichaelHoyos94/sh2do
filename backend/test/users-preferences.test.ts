import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../src/generated/prisma/client.js';
import { notificationsService } from '../src/modules/notifications/notifications.service.js';
import { usersRepository } from '../src/modules/users/users.repository.js';
import { clock } from '../src/shared/clock.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser } from './helpers.js';

const URL = '/api/v1/users/me/preferences';
const MESSAGE = 'Indica si quieres recibir los recordatorios por correo.';

let token: string;

const get = (t = token) => http().get(URL).set(bearer(t));
const patch = (body: unknown, t = token) =>
  http()
    .patch(URL)
    .set(bearer(t))
    .send(body as object);

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-12-01T12:00:00Z'));
  token = (await registerUser()).accessToken;
});

describe('CA-01: activa por defecto', () => {
  it('returns true without creating a row', async () => {
    const res = await get();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ emailRemindersEnabled: true });
    expect(await prisma.userPreference.count()).toBe(0);
  });
});

describe('CA-02: persistida', () => {
  it('saves false and true, and repeating a value keeps a single row', async () => {
    const off = await patch({ emailRemindersEnabled: false });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ emailRemindersEnabled: false });
    expect((await get()).body).toEqual({ emailRemindersEnabled: false });

    await patch({ emailRemindersEnabled: false });
    expect(await prisma.userPreference.count()).toBe(1);

    const on = await patch({ emailRemindersEnabled: true });
    expect(on.body).toEqual({ emailRemindersEnabled: true });
    expect((await get()).body).toEqual({ emailRemindersEnabled: true });
    expect(await prisma.userPreference.count()).toBe(1);
  });

  it('retries as an update when a simultaneous first PATCH already created the row', async () => {
    // Simula la carrera: otra petición inserta la fila justo antes y este INSERT choca (P2002).
    const upsert = usersRepository.upsertEmailRemindersEnabled;
    vi.spyOn(usersRepository, 'upsertEmailRemindersEnabled').mockImplementationOnce(
      async (userId) => {
        await upsert(userId, true);
        throw new Prisma.PrismaClientKnownRequestError('unique', {
          code: 'P2002',
          clientVersion: 'test',
        });
      },
    );

    const res = await patch({ emailRemindersEnabled: false });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ emailRemindersEnabled: false });
    expect(await prisma.userPreference.count()).toBe(1);
  });

  it('does not change the preference of another user', async () => {
    const other = (await registerUser({ email: 'bea@example.com' })).accessToken;

    await patch({ emailRemindersEnabled: false });

    expect((await get(other)).body).toEqual({ emailRemindersEnabled: true });
  });
});

describe('CA-03: desactivarla solo quita los correos de recordatorio', () => {
  it('still creates the notification and account emails, but no reminder email', async () => {
    await patch({ emailRemindersEnabled: false });
    const created = await http()
      .post('/api/v1/tasks')
      .set(bearer(token))
      .send({ title: 'Cita', scheduledDate: '2026-12-05', scheduledTime: '09:00' });
    await http()
      .put(`/api/v1/tasks/${created.body.id}/reminders`)
      .set(bearer(token))
      .send({ reminders: [{ minutesBefore: 60 }] });
    const resend = await http().post('/api/v1/auth/verification-email').set(bearer(token));
    expect(resend.status).toBe(202);

    vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-12-05T13:00:10Z')); // 09:00 Bogotá - 60 min
    expect(await notificationsService.dispatchDueReminders()).toMatchObject({ sent: 1 });

    expect(await prisma.notification.count({ where: { kind: 'reminder' } })).toBe(1);
    expect(await prisma.emailDelivery.count({ where: { kind: 'reminder' } })).toBe(0);
    expect(await prisma.emailDelivery.count({ where: { kind: 'verify_email' } })).toBe(2);
  });
});

describe('CA-04: validación y sesión', () => {
  it.each([
    ['is missing', {}],
    ['is not a boolean', { emailRemindersEnabled: 'false' }],
  ])('rejects the field when it %s', async (_name, body) => {
    const res = await patch(body);

    expect(res.status).toBe(422);
    expect(res.body.errors).toEqual([{ field: 'emailRemindersEnabled', message: MESSAGE }]);
    expect(await prisma.userPreference.count()).toBe(0);
  });

  it('rejects an extra field', async () => {
    const res = await patch({ emailRemindersEnabled: true, theme: 'dark' });

    expect(res.status).toBe(422);
    expect(res.body.errors).toEqual([{ field: 'theme', message: 'Campo no permitido.' }]);
  });

  it('requires a session', async () => {
    for (const res of [
      await http().get(URL),
      await http().patch(URL).send({ emailRemindersEnabled: false }),
    ]) {
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    }
  });
});
