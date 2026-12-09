import { beforeEach, describe, expect, it, vi } from 'vitest';
import { participationService } from '../src/modules/participation/participation.service.js';
import { clock } from '../src/shared/clock.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const NOW = new Date('2026-12-01T12:00:00Z');
// 18:30 en Bogotá (UTC-5)
const PLAN = { title: 'Cena de amigos', startDate: '2026-12-20', startTime: '18:30' };

// El access token dura 15 min con este reloj: los saltos de tiempo se hacen dentro de esa ventana.
const LATER = new Date('2026-12-01T12:05:00Z');
const SOON = { ...PLAN, startDate: '2026-12-01', startTime: '07:10' }; // 12:10 UTC
const SOON_AT = new Date('2026-12-01T12:10:00Z');

let token: string;
let userId: number;
let otherToken: string;

const verify = (email: string) =>
  prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  token = (await registerUser()).accessToken;
  otherToken = (await registerUser({ email: 'beto@example.com', displayName: 'Beto' })).accessToken;
  userId = (await verify('ana@example.com')).id;
  await verify('beto@example.com');
});

const create = (body: Record<string, unknown> = PLAN, as = token) =>
  http().post(PLANS).set(bearer(as)).send(body);
const patch = (id: number | string, body: Record<string, unknown>, as = token) =>
  http().patch(`${PLANS}/${id}`).set(bearer(as)).send(body);
const cancel = (id: number | string, as = token) =>
  http().post(`${PLANS}/${id}/cancel`).set(bearer(as));
const get = (id: number | string, as = token) => http().get(`${PLANS}/${id}`).set(bearer(as));

const createdId = async (body: Record<string, unknown> = PLAN) =>
  (await create(body)).body.id as number;

const fieldErrors = (res: { body: { errors?: { field: string }[] } }) =>
  (res.body.errors ?? []).map((e) => e.field);

describe('POST /plans', () => {
  it('CA-01, CA-02, CA-03: creates a plan with only the required fields, in the profile timezone, and the creator goes', async () => {
    const res = await create();

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${PLANS}/${res.body.id}`);
    expect(res.body).toMatchObject({
      ...PLAN,
      description: null,
      notes: null,
      locationText: null,
      timezone: 'America/Bogota',
      startsAt: '2026-12-20T23:30:00.000Z',
      state: 'active',
      cancelledAt: null,
    });
    const stored = await prisma.plan.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(stored).toMatchObject({ createdByUserId: userId, status: 'active' });
    const participants = await prisma.planParticipant.findMany({ where: { planId: stored.id } });
    expect(participants).toHaveLength(1);
    expect(participants[0]).toMatchObject({ userId, rsvpStatus: 'going', respondedAt: NOW });
  });

  it('CA-01: stores the optional fields trimmed, and blank ones as null', async () => {
    const full = await create({
      ...PLAN,
      title: '  Cena  ',
      locationText: ' Casa de Ana ',
      description: 'Llevar postre',
      notes: 'Avisar al portero',
    });
    const blank = await create({ ...PLAN, locationText: '   ', description: '', notes: null });

    expect(full.body).toMatchObject({
      title: 'Cena',
      locationText: 'Casa de Ana',
      description: 'Llevar postre',
      notes: 'Avisar al portero',
    });
    expect(blank.body).toMatchObject({ locationText: null, description: null, notes: null });
  });

  it.each([
    ['no title', { title: undefined }, 'title'],
    ['a blank title', { title: '   ' }, 'title'],
    ['a title over 200 characters', { title: 'x'.repeat(201) }, 'title'],
    ['no date', { startDate: undefined }, 'startDate'],
    ['a date that does not exist', { startDate: '2026-02-30' }, 'startDate'],
    ['a malformed date', { startDate: '20/12/2026' }, 'startDate'],
    ['no time', { startTime: undefined }, 'startTime'],
    ['a malformed time', { startTime: '25:00' }, 'startTime'],
    ['a location over 255 characters', { locationText: 'x'.repeat(256) }, 'locationText'],
    ['a description over 5000 characters', { description: 'x'.repeat(5001) }, 'description'],
    ['notes over 5000 characters', { notes: 'x'.repeat(5001) }, 'notes'],
    ['an unknown field', { status: 'cancelled' }, 'status'],
  ])('CA-01: rejects %s and creates nothing', async (_label, override, field) => {
    const res = await create({ ...PLAN, ...override });

    expect(res.status).toBe(422);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(fieldErrors(res)).toEqual([field]);
    expect(await prisma.plan.count()).toBe(0);
  });

  it.each([
    ['in the past', '2026-11-30', '18:30'],
    ['exactly now', '2026-12-01', '07:00'], // 12:00 UTC en Bogotá
  ])('CA-01: rejects a start %s on startTime', async (_label, startDate, startTime) => {
    const res = await create({ ...PLAN, startDate, startTime });

    expect(res.status).toBe(422);
    expect(res.body.errors).toEqual([
      { field: 'startTime', message: 'Elige una fecha y hora futuras.' },
    ]);
    expect(await prisma.plan.count()).toBe(0);
  });

  it('CA-02: uses the profile timezone, not the server one', async () => {
    const tokyo = (await registerUser({ email: 'kenji@example.com', timezone: 'Asia/Tokyo' }))
      .accessToken;
    await verify('kenji@example.com');

    const res = await create(PLAN, tokyo);

    expect(res.body).toMatchObject({
      timezone: 'Asia/Tokyo',
      startsAt: '2026-12-20T09:30:00.000Z',
    });
  });

  it('R-02: an unverified user gets 403 EMAIL_NOT_VERIFIED and nothing is created', async () => {
    const carla = (await registerUser({ email: 'carla@example.com' })).accessToken;

    const res = await create(PLAN, carla);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EMAIL_NOT_VERIFIED');
    expect(await prisma.plan.count()).toBe(0);
  });

  it('CA-03: the plan is not left behind when the creator participation fails', async () => {
    vi.spyOn(participationService, 'addCreator').mockRejectedValue(new Error('boom'));

    const res = await create();

    expect(res.status).toBe(500);
    expect(await prisma.plan.count()).toBe(0);
  });
});

describe('GET /plans/:planId', () => {
  it('returns the creator their plan', async () => {
    const id = await createdId();

    const res = await get(id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, ...PLAN, state: 'active' });
  });

  it.each([
    ['another user', (id: number) => id, 'other'],
    ['a plan that does not exist', (id: number) => id + 1000, 'own'],
    ['a non-numeric id', () => 'abc', 'own'],
    ['id zero', () => '0', 'own'],
  ])('CA-04: answers 404 for %s', async (_label, pick, who) => {
    const id = await createdId();

    const res = await get(pick(id), who === 'other' ? otherToken : token);

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', detail: 'Este plan no existe.' });
  });
});

describe('PATCH /plans/:planId', () => {
  it('edits only the sent fields and touches updated_at', async () => {
    const id = await createdId({ ...PLAN, locationText: 'Casa', notes: 'N' });
    vi.spyOn(clock, 'now').mockReturnValue(LATER);

    const res = await patch(id, { title: 'Almuerzo', locationText: 'Parque' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      title: 'Almuerzo',
      locationText: 'Parque',
      notes: 'N',
      startDate: PLAN.startDate,
      startTime: PLAN.startTime,
      startsAt: '2026-12-20T23:30:00.000Z',
      updatedAt: LATER.toISOString(),
    });
  });

  it('R-11: null and blank clear the optional fields', async () => {
    const id = await createdId({ ...PLAN, locationText: 'Casa', description: 'D', notes: 'N' });

    const res = await patch(id, { locationText: null, description: '  ', notes: null });

    expect(res.body).toMatchObject({ locationText: null, description: null, notes: null });
  });

  it('CA-02: a new date and time are read in the plan timezone and recompute startsAt', async () => {
    const id = await createdId();

    const res = await patch(id, { startDate: '2026-12-24', startTime: '20:00' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      startDate: '2026-12-24',
      startTime: '20:00',
      startsAt: '2026-12-25T01:00:00.000Z',
    });
  });

  it('CA-02: keeps the plan timezone after the creator changes their profile timezone', async () => {
    const id = await createdId();
    await prisma.user.update({ where: { id: userId }, data: { timezone: 'Asia/Tokyo' } });

    const res = await patch(id, { startTime: '19:00' });

    expect(res.body).toMatchObject({
      timezone: 'America/Bogota',
      startTime: '19:00',
      startsAt: '2026-12-21T00:00:00.000Z',
    });
  });

  it('R-11: an empty body answers 200 and changes nothing', async () => {
    const id = await createdId();
    const before = await prisma.plan.findUniqueOrThrow({ where: { id } });
    vi.spyOn(clock, 'now').mockReturnValue(LATER);

    const res = await patch(id, {});

    expect(res.status).toBe(200);
    expect(await prisma.plan.findUniqueOrThrow({ where: { id } })).toEqual(before);
  });

  it.each([
    ['a null title', { title: null }, 'title'],
    ['a blank title', { title: ' ' }, 'title'],
    ['a null date', { startDate: null }, 'startDate'],
    ['a null time', { startTime: null }, 'startTime'],
    ['a date that does not exist', { startDate: '2026-02-30' }, 'startDate'],
    ['a notes text over 5000 characters', { notes: 'x'.repeat(5001) }, 'notes'],
    ['a start in the past', { startDate: '2026-11-30' }, 'startTime'],
  ])('CA-01: rejects %s and keeps the plan', async (_label, body, field) => {
    const id = await createdId();

    const res = await patch(id, body);

    expect(res.status).toBe(422);
    expect(fieldErrors(res)).toEqual([field]);
    expect((await prisma.plan.findUniqueOrThrow({ where: { id } })).title).toBe(PLAN.title);
  });

  it('CA-04: another user gets 404 and the plan is untouched', async () => {
    const id = await createdId();

    const res = await patch(id, { title: 'Mío ahora' }, otherToken);

    expect(res.status).toBe(404);
    expect((await prisma.plan.findUniqueOrThrow({ where: { id } })).title).toBe(PLAN.title);
  });

  it('CA-04: a non-numeric id answers 404 before the body is validated', async () => {
    const res = await patch('abc', { title: null });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('CA-05: a cancelled plan answers 409 PLAN_CANCELLED, even with an empty body', async () => {
    const id = await createdId();
    await cancel(id);

    const changed = await patch(id, { title: 'Otro' });
    const empty = await patch(id, {});

    expect([changed.status, empty.status]).toEqual([409, 409]);
    expect(changed.body).toMatchObject({
      code: 'PLAN_CANCELLED',
      detail: 'Este plan está cancelado y ya no se puede modificar.',
    });
    expect((await prisma.plan.findUniqueOrThrow({ where: { id } })).title).toBe(PLAN.title);
  });

  it('CA-06: a past plan answers 409 PLAN_FINISHED and stays unchanged', async () => {
    const id = await createdId(SOON);
    vi.spyOn(clock, 'now').mockReturnValue(SOON_AT);

    const res = await patch(id, { title: 'Tarde' });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'PLAN_FINISHED',
      detail: 'Este plan ya pasó y es de solo lectura.',
    });
    expect((await prisma.plan.findUniqueOrThrow({ where: { id } })).title).toBe(PLAN.title);
  });
});

describe('POST /plans/:planId/cancel', () => {
  it('CA-05: cancels the plan and records when', async () => {
    const id = await createdId();
    vi.spyOn(clock, 'now').mockReturnValue(LATER);

    const res = await cancel(id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'cancelled', cancelledAt: LATER.toISOString() });
    expect(await prisma.plan.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'cancelled',
      cancelledAt: LATER,
    });
    expect((await get(id)).body.state).toBe('cancelled');
  });

  it('CA-05: cancelling twice answers 409 PLAN_CANCELLED, which beats finished', async () => {
    const id = await createdId(SOON);
    await cancel(id);
    vi.spyOn(clock, 'now').mockReturnValue(SOON_AT);

    const res = await cancel(id);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PLAN_CANCELLED');
  });

  it('CA-06: a past plan reads as finished and cannot be cancelled', async () => {
    const id = await createdId(SOON);
    vi.spyOn(clock, 'now').mockReturnValue(SOON_AT);

    const read = await get(id);
    const res = await cancel(id);

    expect(read.body.state).toBe('finished');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PLAN_FINISHED');
    expect((await prisma.plan.findUniqueOrThrow({ where: { id } })).status).toBe('active');
  });

  it.each([
    ['another user', 'other'],
    ['a non-numeric id', 'abc'],
  ])('CA-04: answers 404 for %s and leaves the plan active', async (_label, who) => {
    const id = await createdId();

    const res = who === 'other' ? await cancel(id, otherToken) : await cancel(who);

    expect(res.status).toBe(404);
    expect((await prisma.plan.findUniqueOrThrow({ where: { id } })).status).toBe('active');
  });
});

describe('without a session', () => {
  it.each([
    ['POST /plans', () => http().post(PLANS).send(PLAN)],
    ['GET /plans/1', () => http().get(`${PLANS}/1`)],
    ['PATCH /plans/1', () => http().patch(`${PLANS}/1`).send({})],
    ['POST /plans/1/cancel', () => http().post(`${PLANS}/1/cancel`)],
  ])('CA-04: %s answers 401', async (_label, call) => {
    const res = await call();

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });
});
