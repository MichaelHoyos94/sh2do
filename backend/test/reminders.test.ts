import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '../src/shared/clock.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser, validRegistration } from './helpers.js';

const TASKS = '/api/v1/tasks';

// Bogotá es UTC-5 sin horario de verano: 09:00 locales = 14:00Z.
const NOW = '2026-12-01T12:00:00Z';

let token: string;
let otherToken: string;

/** Mueve el reloj y renueva el access token, que vence a los 15 min del reloj controlado. */
async function setNow(iso: string) {
  vi.spyOn(clock, 'now').mockReturnValue(new Date(iso));
  const res = await http()
    .post('/api/v1/auth/login')
    .send({ email: 'ana@example.com', password: validRegistration().password });
  token = res.body.accessToken;
}

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(new Date(NOW));
  token = (await registerUser()).accessToken;
  otherToken = (await registerUser({ email: 'beto@example.com', displayName: 'Beto' })).accessToken;
});

async function createTask(body: Record<string, unknown> = {}, as = token): Promise<number> {
  const res = await http()
    .post(TASKS)
    .set(bearer(as))
    .send({ title: 'Cita', scheduledDate: '2026-12-05', scheduledTime: '09:00', ...body });
  return res.body.id as number;
}

const put = (id: number | string, body: unknown, as = token) =>
  http()
    .put(`${TASKS}/${id}/reminders`)
    .set(bearer(as))
    .send(body as object);
const putSet = (id: number, minutes: number[], as = token) =>
  put(id, { reminders: minutes.map((minutesBefore) => ({ minutesBefore })) }, as);
const get = (id: number | string, as = token) =>
  http().get(`${TASKS}/${id}/reminders`).set(bearer(as));

const pending = (taskId: number) =>
  prisma.scheduledReminder.findMany({
    where: { status: 'pending', taskOccurrence: { taskId } },
    orderBy: { fireAtUtc: 'asc' },
  });
const settings = (taskId: number) =>
  prisma.reminderSetting.findMany({ where: { taskId }, orderBy: { slot: 'asc' } });
const fireTimes = async (taskId: number) =>
  (await pending(taskId)).map((r) => r.fireAtUtc.toISOString());

describe('PUT/GET /tasks/:id/reminders', () => {
  it('CA-01: saves up to 3 reminders, sorted, and schedules one pending row each', async () => {
    const id = await createTask();
    const before = (await http().get(`${TASKS}/${id}`).set(bearer(token))).body.updatedAt;

    const res = await putSet(id, [1440, 15, 60]);

    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([
      { minutesBefore: 15, remindAt: '2026-12-05T13:45:00.000Z' },
      { minutesBefore: 60, remindAt: '2026-12-05T13:00:00.000Z' },
      { minutesBefore: 1440, remindAt: '2026-12-04T14:00:00.000Z' },
    ]);
    expect((await get(id)).body).toEqual(res.body);
    expect(await fireTimes(id)).toEqual([
      '2026-12-04T14:00:00.000Z',
      '2026-12-05T13:00:00.000Z',
      '2026-12-05T13:45:00.000Z',
    ]);
    expect((await http().get(`${TASKS}/${id}`).set(bearer(token))).body.updatedAt).toBe(before);
  });

  it('CA-01: the same set in another order changes nothing', async () => {
    const id = await createTask();
    await putSet(id, [15, 60]);
    const rowsBefore = await pending(id);

    const res = await putSet(id, [60, 15]);

    expect(res.status).toBe(200);
    expect((await pending(id)).map((r) => r.id)).toEqual(rowsBefore.map((r) => r.id));
  });

  it('CA-02: accepts 0 and 30 days', async () => {
    const id = await createTask();
    const res = await putSet(id, [0, 43200]);

    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { minutesBefore: number }) => i.minutesBefore)).toEqual([
      0, 43200,
    ]);
  });

  it.each([
    ['negative', { minutesBefore: -1 }, 'La anticipación debe estar entre 0 minutos y 30 días.'],
    [
      'above 30 days',
      { minutesBefore: 43201 },
      'La anticipación debe estar entre 0 minutos y 30 días.',
    ],
    ['fractional', { minutesBefore: 1.5 }, 'Indica una anticipación válida.'],
    ['missing', {}, 'Indica una anticipación válida.'],
  ])('CA-02: rejects an anticipation that is %s, on its own row', async (_label, item, message) => {
    const id = await createTask();
    const res = await put(id, { reminders: [{ minutesBefore: 15 }, item] });

    expect(res.status).toBe(422);
    expect(res.body.errors).toEqual([{ field: 'reminders.1.minutesBefore', message }]);
    expect(await settings(id)).toHaveLength(0);
  });

  it.each([
    ['more than 3', [15, 60, 1440, 30], 'Máximo 3 recordatorios por pendiente.'],
    ['repeated', [15, 60, 15], 'No repitas la misma anticipación.'],
  ])('CA-03: rejects %s reminders and changes nothing', async (_label, minutes, message) => {
    const id = await createTask();
    const res = await putSet(id, minutes);

    expect(res.status).toBe(422);
    expect(res.body.errors).toEqual([{ field: 'reminders', message }]);
    expect(await settings(id)).toHaveLength(0);
  });

  it('CA-04: needs a date and a time, but an empty set is always accepted', async () => {
    const noDate = await createTask({ scheduledDate: null, scheduledTime: null });
    const noTime = await createTask({ scheduledTime: null });

    for (const id of [noDate, noTime]) {
      const res = await putSet(id, [15]);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('TASK_NOT_SCHEDULED');
      expect(res.body.detail).toBe(
        'Para añadir recordatorios, el pendiente necesita fecha y hora.',
      );
      expect(await settings(id)).toHaveLength(0);
      expect((await putSet(id, [])).body).toEqual({ items: [] });
      expect((await get(id)).body).toEqual({ items: [] });
    }
  });

  it('CA-05: going from 3 to 1 disables the other slots and drops their pending rows; [] removes all', async () => {
    const id = await createTask();
    await putSet(id, [15, 60, 1440]);

    const one = await putSet(id, [60]);
    expect(one.body.items).toHaveLength(1);
    expect((await settings(id)).map((s) => [s.slot, s.minutesBefore, s.enabled])).toEqual([
      [1, 60, true],
      [2, 60, false],
      [3, 1440, false],
    ]);
    expect(await fireTimes(id)).toEqual(['2026-12-05T13:00:00.000Z']);

    expect((await putSet(id, [])).body).toEqual({ items: [] });
    expect(await pending(id)).toHaveLength(0);
    expect((await settings(id)).every((s) => !s.enabled)).toBe(true);

    // Un slot apagado se vuelve a usar sin crear filas nuevas.
    await putSet(id, [15]);
    expect(await settings(id)).toHaveLength(3);
  });

  it('CA-06: moving the time reschedules, and returning to an already sent instant does not duplicate it', async () => {
    const id = await createTask();
    await putSet(id, [60]);
    const original = (await pending(id))[0]!;
    await prisma.scheduledReminder.update({ where: { id: original.id }, data: { status: 'sent' } });

    await http().patch(`${TASKS}/${id}`).set(bearer(token)).send({ scheduledTime: '10:00' });
    expect(await fireTimes(id)).toEqual(['2026-12-05T14:00:00.000Z']);
    expect((await get(id)).body.items[0].remindAt).toBe('2026-12-05T14:00:00.000Z');

    await http().patch(`${TASKS}/${id}`).set(bearer(token)).send({ scheduledTime: '09:00' });
    expect(await pending(id)).toHaveLength(0);
    expect(await prisma.scheduledReminder.count()).toBe(1);
  });

  it('CA-07: removing the time or the date removes the reminders', async () => {
    const id = await createTask();
    await putSet(id, [15, 60]);

    await http().patch(`${TASKS}/${id}`).set(bearer(token)).send({ scheduledTime: null });

    expect((await get(id)).body).toEqual({ items: [] });
    expect(await pending(id)).toHaveLength(0);
    expect((await settings(id)).every((s) => !s.enabled)).toBe(true);

    const other = await createTask();
    await putSet(other, [15]);
    await http().patch(`${TASKS}/${other}`).set(bearer(token)).send({ scheduledDate: null });
    expect((await get(other)).body).toEqual({ items: [] });
  });

  it('CA-06: changing something other than the schedule keeps the programming', async () => {
    const id = await createTask();
    await putSet(id, [60]);
    const rows = await pending(id);

    await http().patch(`${TASKS}/${id}`).set(bearer(token)).send({ title: 'Otra' });

    expect((await pending(id)).map((r) => r.id)).toEqual(rows.map((r) => r.id));
  });

  it('CA-08: a reminder whose instant already passed is saved and listed, but not scheduled', async () => {
    await setNow('2026-12-05T13:30:00Z');
    const id = await createTask();

    const res = await putSet(id, [15, 60]);

    expect(res.body.items.map((i: { minutesBefore: number }) => i.minutesBefore)).toEqual([15, 60]);
    expect(await fireTimes(id)).toEqual(['2026-12-05T13:45:00.000Z']);
  });

  it('CA-08: a past reminder is scheduled again when the task moves later', async () => {
    await setNow('2026-12-05T13:30:00Z');
    const id = await createTask();
    await putSet(id, [60]);
    expect(await pending(id)).toHaveLength(0);

    await http().patch(`${TASKS}/${id}`).set(bearer(token)).send({ scheduledTime: '11:00' });

    expect(await fireTimes(id)).toEqual(['2026-12-05T15:00:00.000Z']);
  });

  it('CA-09: completing drops the pending rows; reopening schedules only the future ones', async () => {
    const id = await createTask();
    await putSet(id, [60, 1440]);
    const setStatus = (status: string) =>
      http().put(`${TASKS}/${id}/status`).set(bearer(token)).send({ status });

    await setStatus('completed');
    expect(await pending(id)).toHaveLength(0);
    expect((await get(id)).body.items).toHaveLength(2);

    // Para entonces ya pasó el "1 día antes" (2026-12-04T14:00Z).
    await setNow('2026-12-04T20:00:00Z');
    await setStatus('in_progress');
    expect(await fireTimes(id)).toEqual(['2026-12-05T13:00:00.000Z']);
  });

  it('CA-10: someone else\u2019s, missing or malformed task is 404; without a session is 401', async () => {
    const id = await createTask();

    for (const target of [id, 999999, 'abc']) {
      expect((await get(target, otherToken)).status).toBe(404);
      const res = await put(target, { reminders: [] }, otherToken);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
    }
    expect(await settings(id)).toHaveLength(0);
    expect((await http().get(`${TASKS}/${id}/reminders`)).status).toBe(401);
    expect((await http().put(`${TASKS}/${id}/reminders`).send({ reminders: [] })).status).toBe(401);
  });
});
