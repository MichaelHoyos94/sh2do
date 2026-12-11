import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const NOW = new Date('2026-12-01T12:00:00Z');
const ITEM_KEYS = [
  'id',
  'isCreator',
  'locationText',
  'startDate',
  'startTime',
  'startsAt',
  'timezone',
  'title',
];

let a: string; // organizes p1, p2 and p3
let b: string; // goes to p1, organizes q
let ids: { p1: number; p2: number; p3: number; q: number };
let linkOfP1: string;

async function user(email: string, displayName: string) {
  const token = (await registerUser({ email, displayName })).accessToken;
  await prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });
  return token;
}

const create = async (token: string, title: string, startDate: string) =>
  (await http().post(PLANS).set(bearer(token)).send({ title, startDate, startTime: '10:00' })).body
    .id as number;

const linkToken = async (token: string, planId: number) => {
  const { url } = (await http().post(`${PLANS}/${planId}/share-link`).set(bearer(token))).body;
  return url.slice(`${env.APP_URL}/p/`.length) as string;
};

const rsvp = (link: string, token: string, response: 'going' | 'not_going') =>
  http().put(`/api/v1/share-links/${link}/rsvp`).set(bearer(token)).send({ response });

// The clock cannot move: it would also expire the access tokens.
const makePast = (id: number) =>
  prisma.plan.update({ where: { id }, data: { startsAtUtc: new Date('2026-11-30T00:00:00Z') } });

const mine = (token: string, query = '') => http().get(`${PLANS}${query}`).set(bearer(token));
const titles = (res: { body: { items: { title: string }[] } }) =>
  res.body.items.map((i) => i.title);

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  a = await user('ana@example.com', 'Ana');
  b = await user('beto@example.com', 'Beto');
  ids = {
    p1: await create(a, 'P1', '2026-12-10'),
    p2: await create(a, 'P2', '2026-12-05'),
    p3: await create(a, 'P3', '2026-12-20'),
    q: await create(b, 'Q', '2026-12-07'),
  };
  linkOfP1 = await linkToken(a, ids.p1);
  await rsvp(linkOfP1, b, 'going');
  await rsvp(await linkToken(b, ids.q), a, 'going');
});

describe('GET /plans', () => {
  it('CA-01: lists own and going plans by start, with exact keys and isCreator', async () => {
    const res = await mine(a);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['items', 'nextCursor']);
    expect(titles(res)).toEqual(['P2', 'Q', 'P1', 'P3']);
    expect(res.body.items.map((i: { isCreator: boolean }) => i.isCreator)).toEqual([
      true,
      false,
      true,
      true,
    ]);
    expect(Object.keys(res.body.items[0]).sort()).toEqual(ITEM_KEYS);
    expect(res.body.items[0]).toMatchObject({
      startDate: '2026-12-05',
      startTime: '10:00',
      timezone: 'America/Bogota',
      startsAt: '2026-12-05T15:00:00.000Z',
      locationText: null,
    });
    expect(res.body.nextCursor).toBeNull();
  });

  it('CA-01: filters by role', async () => {
    expect(titles(await mine(a, '?role=created'))).toEqual(['P2', 'P1', 'P3']);
    expect(titles(await mine(a, '?role=attending'))).toEqual(['Q']);
    expect(titles(await mine(b, '?role=attending'))).toEqual(['P1']);
  });

  it('CA-01: leaves out not_going, cancelled and past plans', async () => {
    await rsvp(linkOfP1, b, 'not_going');
    await http().post(`${PLANS}/${ids.p3}/cancel`).set(bearer(a));
    expect(titles(await mine(b))).toEqual(['Q']);
    expect(titles(await mine(a))).toEqual(['P2', 'Q', 'P1']);

    await makePast(ids.p2);
    expect(titles(await mine(a))).toEqual(['Q', 'P1']);
  });

  it('CA-01: paginates by cursor without repeating and rejects bad query values with 422', async () => {
    const first = await mine(a, '?limit=3');
    expect(titles(first)).toEqual(['P2', 'Q', 'P1']);
    const second = await mine(a, `?limit=3&cursor=${first.body.nextCursor}`);
    expect(titles(second)).toEqual(['P3']);
    expect(second.body.nextCursor).toBeNull();

    // P3 is A's, not B's: a cursor that is not one of my going plans is invalid.
    const foreign = await mine(b, `?cursor=${ids.p3}`);
    expect(foreign.status).toBe(422);
    expect(foreign.body.errors).toEqual([{ field: 'cursor', message: 'El cursor no es válido.' }]);
    for (const query of ['?limit=101', '?limit=0', '?role=x', '?cursor=abc']) {
      expect((await mine(a, query)).status).toBe(422);
    }
  });

  it('CA-03: requires a session and only lists the session user plans', async () => {
    expect((await http().get(PLANS)).status).toBe(401);
    expect(titles(await mine(b))).toEqual(['Q', 'P1']);
    const c = await user('cata@example.com', 'Cata');
    expect((await mine(c)).body.items).toEqual([]);
  });
});

describe('GET /plans/:planId', () => {
  it('CA-02: a going attendee keeps access with the link revoked, cancelled or past', async () => {
    await prisma.planShareLink.updateMany({ data: { revokedAt: NOW } });

    const res = await http().get(`${PLANS}/${ids.p1}`).set(bearer(b));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: ids.p1, title: 'P1', isCreator: false });
    expect(titles(await mine(b))).toContain('P1');
    expect((await http().get(`${PLANS}/${ids.p1}`).set(bearer(a))).body.isCreator).toBe(true);

    await http().post(`${PLANS}/${ids.p1}/cancel`).set(bearer(a));
    expect((await http().get(`${PLANS}/${ids.p1}`).set(bearer(b))).body.state).toBe('cancelled');
    await makePast(ids.p3);
    expect((await http().get(`${PLANS}/${ids.p3}`).set(bearer(a))).body.state).toBe('finished');
  });

  it('CA-03: 401 without session; 404 for foreign, not_going and unknown plans', async () => {
    expect((await http().get(`${PLANS}/${ids.p1}`)).status).toBe(401);
    const c = await user('cata@example.com', 'Cata');
    expect((await http().get(`${PLANS}/${ids.p1}`).set(bearer(c))).status).toBe(404);
    expect((await http().get(`${PLANS}/999999`).set(bearer(a))).status).toBe(404);

    await rsvp(linkOfP1, b, 'not_going');
    const res = await http().get(`${PLANS}/${ids.p1}`).set(bearer(b));
    expect(res.status).toBe(404);
    expect(res.body.detail).toBe('Este plan no existe.');
  });

  it('CA-03: the attendee cannot edit, cancel, share or list answers (404)', async () => {
    const base = `${PLANS}/${ids.p1}`;
    const results = await Promise.all([
      http().patch(base).set(bearer(b)).send({ title: 'X' }),
      http().post(`${base}/cancel`).set(bearer(b)),
      http().post(`${base}/share-link`).set(bearer(b)),
      http().get(`${base}/participants`).set(bearer(b)),
    ]);
    expect(results.map((r) => r.status)).toEqual([404, 404, 404, 404]);
  });

  it('R-08: create, update and cancel answer isCreator true', async () => {
    const created = await http()
      .post(PLANS)
      .set(bearer(a))
      .send({ title: 'N', startDate: '2026-12-15', startTime: '10:00' });
    expect(created.body.isCreator).toBe(true);
    const updated = await http()
      .patch(`${PLANS}/${created.body.id}`)
      .set(bearer(a))
      .send({ title: 'N2' });
    expect(updated.body.isCreator).toBe(true);
    const cancelled = await http().post(`${PLANS}/${created.body.id}/cancel`).set(bearer(a));
    expect(cancelled.body.isCreator).toBe(true);
  });
});
