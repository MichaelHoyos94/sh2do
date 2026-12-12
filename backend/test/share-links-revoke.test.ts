import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const NOW = new Date('2026-12-01T12:00:00Z');

let owner: string;
let guest: string; // goes to the plan
let stranger: string;
let planId: number;
let oldToken: string;

async function user(email: string, displayName: string) {
  const token = (await registerUser({ email, displayName })).accessToken;
  await prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });
  return token;
}

const tokenOf = (url: string) => url.slice(`${env.APP_URL}/p/`.length);
const revoke = (id: number | string, as?: string) => {
  const req = http().delete(`${PLANS}/${id}/share-link`);
  return as ? req.set(bearer(as)) : req;
};
const regenerate = (id: number | string, as?: string) => {
  const req = http().post(`${PLANS}/${id}/share-link/regenerate`);
  return as ? req.set(bearer(as)) : req;
};
const publicView = (t: string) => http().get(`/api/v1/share-links/${t}`);
const rsvp = (t: string, as: string) =>
  http().put(`/api/v1/share-links/${t}/rsvp`).set(bearer(as)).send({ response: 'going' });
const active = () => prisma.planShareLink.findMany({ where: { planId, revokedAt: null } });

// The clock cannot move: it would also expire the access tokens.
const makePast = () =>
  prisma.plan.update({
    where: { id: planId },
    data: { startsAtUtc: new Date('2026-11-30T00:00:00Z') },
  });

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  owner = await user('ana@example.com', 'Ana');
  guest = await user('beto@example.com', 'Beto');
  stranger = await user('carla@example.com', 'Carla');
  planId = (
    await http()
      .post(PLANS)
      .set(bearer(owner))
      .send({ title: 'Cena', startDate: '2026-12-10', startTime: '19:00' })
  ).body.id;
  const { url } = (await http().post(`${PLANS}/${planId}/share-link`).set(bearer(owner))).body;
  oldToken = tokenOf(url);
  await rsvp(oldToken, guest);
});

describe('CA-01: only the creator', () => {
  it.each([
    ['revoke', revoke],
    ['regenerate', regenerate],
  ])(
    '%s: 404 for strangers, attendees and bad ids; 401 without session; link stays',
    async (_n, call) => {
      expect((await call(planId, stranger)).status).toBe(404);
      expect((await call(planId, guest)).status).toBe(404);
      expect((await call(planId + 1000, owner)).status).toBe(404);
      const bad = await call('abc', owner);
      expect(bad.status).toBe(404);
      expect(bad.body.code).toBe('NOT_FOUND');
      const anon = await call(planId);
      expect(anon.status).toBe(401);
      expect(anon.body.code).toBe('UNAUTHENTICATED');

      expect(await active()).toHaveLength(1);
      expect((await publicView(oldToken)).status).toBe(200);
    },
  );
});

describe('CA-02: the old link stops working', () => {
  it('revoke: 204 and the token answers 404 on view and rsvp', async () => {
    const res = await revoke(planId, owner);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect((await publicView(oldToken)).status).toBe(404);
    expect((await rsvp(oldToken, guest)).status).toBe(404);
    const status = await http().get(`${PLANS}/${planId}/share-link`).set(bearer(owner));
    expect(status.body).toEqual({ shareLink: null });
  });

  it('revoke is idempotent and works without a link', async () => {
    expect((await revoke(planId, owner)).status).toBe(204);
    expect((await revoke(planId, owner)).status).toBe(204);
  });

  it('revoke works on a cancelled plan', async () => {
    await http().post(`${PLANS}/${planId}/cancel`).set(bearer(owner));

    expect((await revoke(planId, owner)).status).toBe(204);
    expect(await active()).toHaveLength(0);
  });

  it('regenerate: old token 404, new token 200', async () => {
    const res = await regenerate(planId, owner);

    expect(res.status).toBe(201);
    expect(res.body.createdAt).toBe(NOW.toISOString());
    expect((await publicView(oldToken)).status).toBe(404);
    expect((await rsvp(oldToken, guest)).status).toBe(404);
    expect((await publicView(tokenOf(res.body.url))).status).toBe(200);
  });

  it('regenerate works without a current link', async () => {
    await revoke(planId, owner);

    expect((await regenerate(planId, owner)).status).toBe(201);
    expect(await active()).toHaveLength(1);
  });

  it('regenerate on a cancelled plan: 409 and the current link is kept', async () => {
    await http().post(`${PLANS}/${planId}/cancel`).set(bearer(owner));

    const res = await regenerate(planId, owner);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PLAN_CANCELLED');
    expect(await active()).toHaveLength(1);
  });

  it('regenerate on a past plan: 409 and the current link is kept', async () => {
    await makePast();

    const res = await regenerate(planId, owner);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PLAN_FINISHED');
    expect(await active()).toHaveLength(1);
  });
});

describe('CA-03: the new token is different', () => {
  it('different URL, a single active row and the old one revoked', async () => {
    const res = await regenerate(planId, owner);

    expect(tokenOf(res.body.url)).not.toBe(oldToken);
    expect(await active()).toHaveLength(1);
    expect(await prisma.planShareLink.count({ where: { planId } })).toBe(2);
    expect(await prisma.planShareLink.count({ where: { planId, revokedAt: NOW } })).toBe(1);
  });

  it('two simultaneous regenerations leave a single active link', async () => {
    const results = await Promise.all([regenerate(planId, owner), regenerate(planId, owner)]);

    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(await active()).toHaveLength(1);
  });
});

describe('CA-04: answers and access are kept', () => {
  it.each([
    ['revoke', revoke],
    ['regenerate', regenerate],
  ])('%s leaves participants and the attendee access untouched', async (_n, call) => {
    const rows = () =>
      prisma.planParticipant.findMany({ where: { planId }, orderBy: { id: 'asc' } });
    const list = () => http().get(`${PLANS}/${planId}/participants`).set(bearer(owner));
    const [rowsBefore, listBefore] = [await rows(), await list()];

    expect((await call(planId, owner)).status).toBeLessThan(300);

    expect(await rows()).toEqual(rowsBefore);
    expect(rowsBefore).toHaveLength(2); // creator + attendee
    const after = await list();
    expect(after.status).toBe(200);
    expect(after.body).toEqual(listBefore.body);
    const mine = await http().get(PLANS).set(bearer(guest));
    expect(mine.body.items.map((i: { id: number }) => i.id)).toContain(planId);
    expect((await http().get(`${PLANS}/${planId}`).set(bearer(guest))).status).toBe(200);
  });
});
