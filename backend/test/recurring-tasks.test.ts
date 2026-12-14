import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tasksService } from '../src/modules/tasks/tasks.service.js';
import { tasksRepository } from '../src/modules/tasks/tasks.repository.js';
import { clock } from '../src/shared/clock.js';
import { prisma } from '../src/shared/db/prisma.js';
import { dateColumnToString } from '../src/shared/time.js';
import { bearer, http, registerUser } from './helpers.js';

const TASKS = '/api/v1/tasks';
// Bogotá es UTC-5 sin horario de verano: a las 15:00Z ya es 2026-12-13 allí.
const NOW = '2026-12-13T15:00:00Z';

let token: string;
let userId: number;

const at = (iso: string) => vi.spyOn(clock, 'now').mockReturnValue(new Date(iso));
const create = (body: Record<string, unknown>, as = token) =>
  http().post(TASKS).set(bearer(as)).send(body);
const get = (id: number, as = token) => http().get(`${TASKS}/${id}`).set(bearer(as));
const series = (
  frequency: string,
  scheduledDate: string,
  { endsBefore, ...extra }: Record<string, unknown> = {},
  as = token,
) => create({ title: 'Serie', scheduledDate, ...extra, recurrence: { frequency, endsBefore } }, as);
const rows = (taskId: number) =>
  prisma.taskOccurrence.findMany({ where: { taskId }, orderBy: { sequenceNo: 'asc' } });
const rowDates = async (taskId: number) =>
  (await rows(taskId)).map((o) => dateColumnToString(o.scheduledDate));
const fieldErrors = (res: { body: { errors?: unknown } }) => res.body.errors;

beforeEach(async () => {
  at(NOW);
  token = (await registerUser()).accessToken;
  userId = (await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } })).id;
});

describe('POST /tasks with recurrence: CA-01 frequencies', () => {
  it('creates a daily series ending before endsBefore, with nextDates and no row on or after the end', async () => {
    const res = await series('daily', '2026-12-14', {
      scheduledTime: '06:30',
      endsBefore: '2027-03-01',
    });

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/tasks/${res.body.id}`);
    expect(res.body).toMatchObject({
      status: 'pending',
      scheduledDate: '2026-12-14',
      scheduledTime: '06:30',
      timezone: 'America/Bogota',
      recurrence: {
        frequency: 'daily',
        startsOn: '2026-12-14',
        endsBefore: '2027-03-01',
        nextDates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'],
      },
    });
    const all = await rows(res.body.id);
    expect(all).toHaveLength(77); // 14-dic a 28-feb
    expect(all.map((o) => o.sequenceNo)).toEqual(Array.from({ length: 77 }, (_, i) => i + 1));
    expect(dateColumnToString(all.at(-1)!.scheduledDate)).toBe('2027-02-28');
    expect(all[0]).toMatchObject({ scheduledAtUtc: new Date('2026-12-14T11:30:00Z') });
    expect(all.every((o) => o.recurrenceRuleId !== null && o.status === 'pending')).toBe(true);
  });

  it('materializes a weekly series with no end up to the 180-day horizon, on the weekday of the start', async () => {
    const res = await series('weekly', '2026-12-17'); // jueves

    const dates = await rowDates(res.body.id);
    expect(dates).toHaveLength(26);
    expect(dates.at(-1)).toBe('2027-06-10'); // la siguiente (17-jun) ya pasa de hoy + 180 días
    expect(res.body.recurrence).toMatchObject({ endsBefore: null, startsOn: '2026-12-17' });
    expect(res.body.recurrence.nextDates).toEqual(dates.slice(0, 5));
  });

  it('CA-03: a monthly series from the 31st clamps to month end and returns to the 31st', async () => {
    const res = await series('monthly', '2027-01-31');

    expect(res.status).toBe(201);
    expect(await rowDates(res.body.id)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
      '2027-06-30', // el horizonte parte del inicio: hasta el 29-jul
    ]);
    expect(res.body.recurrence.nextDates).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
    ]);
    const rule = await prisma.recurrenceRule.findFirstOrThrow({ where: { taskId: res.body.id } });
    expect(rule).toMatchObject({ anchorDayOfMonth: 31, frequency: 'monthly' });
  });

  it('keeps the local hour across a DST change (America/New_York)', async () => {
    at('2027-03-01T12:00:00Z'); // el access token vence a los 15 min: se registra con este reloj
    const ny = (await registerUser({ email: 'ny@example.com', timezone: 'America/New_York' }))
      .accessToken;

    const res = await create(
      {
        title: 'NY',
        scheduledDate: '2027-03-13',
        scheduledTime: '09:00',
        recurrence: { frequency: 'daily', endsBefore: '2027-03-16' },
      },
      ny,
    );

    const utc = (await rows(res.body.id)).map((o) => o.scheduledAtUtc!.toISOString());
    expect(utc).toEqual([
      '2027-03-13T14:00:00.000Z',
      '2027-03-14T13:00:00.000Z',
      '2027-03-15T13:00:00.000Z',
    ]);
  });

  it('answers 422 for an unknown frequency and for a body that edits recurrence via PATCH', async () => {
    const unknown = await create({
      title: 'x',
      scheduledDate: '2026-12-14',
      recurrence: { frequency: 'yearly' },
    });
    const simple = await create({ title: 'Simple' });
    const patched = await http()
      .patch(`${TASKS}/${simple.body.id}`)
      .set(bearer(token))
      .send({ recurrence: { frequency: 'daily' } });

    expect(unknown.status).toBe(422);
    expect(fieldErrors(unknown)).toEqual([
      { field: 'recurrence.frequency', message: 'Elige una repetición válida.' },
    ]);
    expect(patched.status).toBe(422);
    expect(fieldErrors(patched)).toEqual([{ field: 'recurrence', message: 'Campo no permitido.' }]);
  });

  it('requires a session', async () => {
    const res = await http().post(TASKS).send({ title: 'x' });
    expect(res.status).toBe(401);
  });

  it("answers 404 for someone else's series", async () => {
    const mine = await series('daily', '2026-12-14');
    const other = (await registerUser({ email: 'beto@example.com' })).accessToken;

    expect((await get(mine.body.id, other)).status).toBe(404);
  });
});

describe('POST /tasks with recurrence: CA-02 start and end', () => {
  it('requires a start date', async () => {
    const res = await create({ title: 'x', recurrence: { frequency: 'daily' } });

    expect(res.status).toBe(422);
    expect(fieldErrors(res)).toEqual([
      { field: 'scheduledDate', message: 'Una serie necesita fecha de inicio.' },
    ]);
  });

  it('rejects a start before today in the user zone, and accepts today', async () => {
    at('2026-12-14T03:00:00Z'); // aún 13-dic en Bogotá, ya 14-dic en UTC
    const late = (await registerUser({ email: 'late@example.com' })).accessToken;

    const past = await series('daily', '2026-12-12', {}, late);
    const today = await series('daily', '2026-12-13', { endsBefore: '2026-12-15' }, late);

    expect(past.status).toBe(422);
    expect(fieldErrors(past)).toEqual([
      { field: 'scheduledDate', message: 'La fecha de inicio no puede ser anterior a hoy.' },
    ]);
    expect(today.status).toBe(201);
  });

  it.each(['2026-12-14', '2026-12-10'])(
    'rejects endsBefore %s when it is not after the start',
    async (endsBefore) => {
      const res = await series('daily', '2026-12-14', { endsBefore });

      expect(res.status).toBe(422);
      expect(fieldErrors(res)).toEqual([
        {
          field: 'recurrence.endsBefore',
          message: 'La fecha de fin debe ser posterior a la de inicio.',
        },
      ]);
    },
  );

  it('rejects an endsBefore that is not a calendar date', async () => {
    const res = await series('daily', '2026-12-14', { endsBefore: '2027-02-30' });

    expect(fieldErrors(res)).toEqual([
      { field: 'recurrence.endsBefore', message: 'Esa fecha no existe en el calendario.' },
    ]);
  });

  it('writes nothing when materialization fails (single transaction)', async () => {
    vi.spyOn(tasksRepository, 'createOccurrences').mockRejectedValue(new Error('boom'));

    const res = await series('daily', '2026-12-14');

    expect(res.status).toBe(500);
    expect(await prisma.task.count()).toBe(0);
    expect(await prisma.recurrenceRule.count()).toBe(0);
  });

  it('shows the current occurrence as time passes, and the last one once the series ended', async () => {
    const res = await series('daily', '2026-12-14', { endsBefore: '2027-03-01' });
    const id = res.body.id as number;

    // Se llama al servicio: el access token vence a los 15 min del reloj simulado.
    at('2026-12-20T15:00:00Z');
    const mid = await tasksService.getOwned(userId, id);
    at('2027-03-05T15:00:00Z');
    const done = await tasksService.getOwned(userId, id);
    const listed = await tasksService.list(userId, { limit: 20 });

    expect(mid.scheduledDate).toBe('2026-12-20');
    expect(mid.recurrence!.nextDates[0]).toBe('2026-12-20');
    expect(done.scheduledDate).toBe('2027-02-28');
    expect(done.recurrence!.nextDates).toEqual([]);
    expect(listed.items[0]).toMatchObject({ id, scheduledDate: '2027-02-28' });
  });
});

describe('a recurring task cannot be edited yet (R-08)', () => {
  it('answers 409 TASK_IS_RECURRING on PATCH, PUT status and PUT reminders, and an empty list on GET reminders', async () => {
    const id = (await series('weekly', '2026-12-17')).body.id as number;
    const url = `${TASKS}/${id}`;
    const auth = bearer(token);

    const responses = [
      await http().patch(url).set(auth).send({ title: 'Otro' }),
      await http().put(`${url}/status`).set(auth).send({ status: 'completed' }),
      await http().put(`${url}/reminders`).set(auth).send({ reminders: [] }),
    ];

    for (const res of responses) {
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: 'TASK_IS_RECURRING',
        title: 'Pendiente recurrente',
        detail: 'Esta acción no está disponible para pendientes recurrentes.',
      });
    }
    const reminders = await http().get(`${url}/reminders`).set(auth);
    expect(reminders.status).toBe(200);
    expect(reminders.body).toEqual({ items: [] });
  });

  it('still answers 404 on someone else’s series before the 409', async () => {
    const id = (await series('daily', '2026-12-14')).body.id as number;
    const other = (await registerUser({ email: 'beto@example.com' })).accessToken;

    const res = await http().patch(`${TASKS}/${id}`).set(bearer(other)).send({ title: 'x' });

    expect(res.status).toBe(404);
  });
});

describe('simple tasks are unchanged', () => {
  it('has recurrence null, and the status filter finds simple tasks and series (R-07)', async () => {
    const simple = await create({ title: 'Simple', scheduledDate: '2026-12-01' });
    const rec = await series('daily', '2026-12-14', { endsBefore: '2026-12-16' });
    await http()
      .put(`${TASKS}/${simple.body.id}/status`)
      .set(bearer(token))
      .send({ status: 'completed' });

    const ids = async (status: string) =>
      (await http().get(TASKS).query({ status }).set(bearer(token))).body.items
        .map((t: { id: number }) => t.id)
        .sort();

    expect((await get(simple.body.id)).body.recurrence).toBeNull();
    expect(await ids('completed')).toEqual([simple.body.id]);
    expect(await ids('pending')).toEqual([rec.body.id]);
    expect(await ids('pending,completed')).toEqual([simple.body.id, rec.body.id].sort());
  });
});
