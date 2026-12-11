import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const LINKS = '/api/v1/share-links';
const NOW = new Date('2026-12-01T12:00:00Z');
const LATER = new Date('2026-12-01T12:05:00Z');
const AFTER_START = new Date('2026-12-01T12:11:00Z');
const PLAN = { title: 'Cena de amigos', startDate: '2026-12-01', startTime: '07:10' }; // 12:10 UTC

let ownerToken: string;
let guestToken: string;
let planId: number;
let linkToken: string;

const verify = (email: string) =>
  prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });
const put = (response: unknown, as = guestToken, token = linkToken) =>
  http().put(`${LINKS}/${token}/rsvp`).set(bearer(as)).send({ response });
const get = (as = guestToken, token = linkToken) =>
  http().get(`${LINKS}/${token}/rsvp`).set(bearer(as));
const rows = () => prisma.planParticipant.findMany({ where: { planId }, orderBy: { id: 'asc' } });

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  ownerToken = (await registerUser()).accessToken;
  await verify('ana@example.com');
  planId = (await http().post(PLANS).set(bearer(ownerToken)).send(PLAN)).body.id;
  const { url } = (await http().post(`${PLANS}/${planId}/share-link`).set(bearer(ownerToken))).body;
  linkToken = url.slice(`${env.APP_URL}/p/`.length);
  guestToken = (await registerUser({ email: 'beto@example.com', displayName: 'Beto' })).accessToken;
  await verify('beto@example.com');
});

describe('PUT /share-links/:token/rsvp', () => {
  it('CA-01: without a session answers 401; unverified answers 403 and writes nothing', async () => {
    expect(
      (await http().put(`${LINKS}/${linkToken}/rsvp`).send({ response: 'going' })).status,
    ).toBe(401);
    expect((await http().get(`${LINKS}/${linkToken}/rsvp`)).status).toBe(401);

    const unverified = (await registerUser({ email: 'caro@example.com' })).accessToken;
    const res = await put('going', unverified);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EMAIL_NOT_VERIFIED');
    expect(await rows()).toHaveLength(1); // solo el creador
  });

  it('CA-01, CA-04: a revoked, unknown or malformed token answers 404, also for GET', async () => {
    await prisma.planShareLink.updateMany({ data: { revokedAt: NOW } });

    for (const token of [linkToken, 'A'.repeat(43), 'abc']) {
      for (const res of [await put('going', guestToken, token), await get(guestToken, token)]) {
        expect(res.status).toBe(404);
        expect(res.body).toMatchObject({
          code: 'NOT_FOUND',
          detail: 'Este enlace no está disponible.',
        });
      }
    }
    expect(await rows()).toHaveLength(1);
  });

  it('CA-02: creates, replaces and reads the single current answer', async () => {
    expect((await get()).body).toEqual({ response: null, respondedAt: null, isCreator: false });

    const first = await put('going');
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      response: 'going',
      respondedAt: NOW.toISOString(),
      isCreator: false,
    });

    vi.spyOn(clock, 'now').mockReturnValue(LATER);
    const again = await put('going');
    expect(again.body.respondedAt).toBe(NOW.toISOString()); // repetir no cambia respondedAt

    const changed = await put('not_going');
    expect(changed.body).toEqual({
      response: 'not_going',
      respondedAt: LATER.toISOString(),
      isCreator: false,
    });
    expect((await get()).body).toEqual(changed.body);
    const guestRows = (await rows()).filter((r) => r.rsvpStatus === 'not_going');
    expect(guestRows).toHaveLength(1);
    expect(await rows()).toHaveLength(2);
  });

  it('CA-02: an invalid body answers 422 and writes nothing', async () => {
    for (const body of [{ response: 'maybe' }, {}, { response: 'going', extra: 1 }]) {
      const res = await http().put(`${LINKS}/${linkToken}/rsvp`).set(bearer(guestToken)).send(body);
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    }
    expect((await put('maybe')).body.errors).toEqual([
      { field: 'response', message: 'Elige «Voy» o «No voy».' },
    ]);
    expect(await rows()).toHaveLength(1);
  });

  it('CA-03: a cancelled or finished plan answers 409, changes nothing and GET still works', async () => {
    await put('going');
    vi.spyOn(clock, 'now').mockReturnValue(AFTER_START);
    const finished = await put('not_going');
    expect(finished.status).toBe(409);
    expect(finished.body.code).toBe('PLAN_FINISHED');

    vi.spyOn(clock, 'now').mockReturnValue(NOW);
    await http().post(`${PLANS}/${planId}/cancel`).set(bearer(ownerToken));
    const cancelled = await put('not_going');
    expect(cancelled.status).toBe(409);
    expect(cancelled.body.code).toBe('PLAN_CANCELLED');

    const mine = await get();
    expect(mine.status).toBe(200);
    expect(mine.body.response).toBe('going');
  });

  it('CA-03: a PUT racing the cancellation never leaves an answer in a cancelled plan', async () => {
    let pending!: Promise<{ status: number; body: { code?: string } }>;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM plans WHERE id = ${planId} FOR UPDATE`;
      pending = put('going').then((res) => res); // se queda esperando el bloqueo
      await new Promise((resolve) => setTimeout(resolve, 300));
      await tx.plan.update({
        where: { id: planId },
        data: { status: 'cancelled', cancelledAt: NOW },
      });
    });

    const res = await pending;

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PLAN_CANCELLED');
    expect(await rows()).toHaveLength(1);
  });

  it('CA-04: not_going is stored and can go back to going; a revoked link blocks the change', async () => {
    expect((await put('not_going')).body.response).toBe('not_going');
    expect((await put('going')).body.response).toBe('going');

    await put('not_going');
    await prisma.planShareLink.updateMany({ data: { revokedAt: NOW } });
    expect((await put('going')).status).toBe(404);
    expect((await rows()).map((r) => r.rsvpStatus)).toEqual(['going', 'not_going']);
  });

  it('CA-04: the creator cannot answer not_going; going changes nothing', async () => {
    const before = (await rows())[0]!;

    const declined = await put('not_going', ownerToken);
    expect(declined.status).toBe(409);
    expect(declined.body).toMatchObject({
      code: 'CREATOR_CANNOT_DECLINE',
      title: 'No puedes declinar',
    });

    vi.spyOn(clock, 'now').mockReturnValue(LATER);
    const ok = await put('going', ownerToken);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ response: 'going', respondedAt: NOW.toISOString(), isCreator: true });
    expect(await rows()).toEqual([before]);
  });

  it('R-08: the 31st request of the same user in a minute answers 429, per user', async () => {
    for (let i = 0; i < 30; i++) await get();

    const res = await put('going');

    expect(res.status).toBe(429);
    expect(res.body.code).toBe('TOO_MANY_REQUESTS');
    expect((await get(ownerToken)).status).toBe(200); // otro usuario conserva su cupo
  });
});
