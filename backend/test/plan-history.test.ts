import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const NOW = new Date('2026-12-01T12:00:00Z');

let a: string; // organizes h1, h2, h3 and h4; h1 is past, h2 is past, h3 is cancelled, h4 is active
let b: string; // going to all four
let c: string; // not_going to h1
let d: string; // knows no plan
let ids: { h1: number; h2: number; h3: number; h4: number };
let links: Record<'h1' | 'h2' | 'h3', string>;

async function user(email: string, displayName: string) {
  const token = (await registerUser({ email, displayName })).accessToken;
  await prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });
  return token;
}

const create = async (title: string, startDate: string) =>
  (await http().post(PLANS).set(bearer(a)).send({ title, startDate, startTime: '10:00' })).body
    .id as number;

const linkToken = async (planId: number) => {
  const { url } = (await http().post(`${PLANS}/${planId}/share-link`).set(bearer(a))).body;
  return url.slice(`${env.APP_URL}/p/`.length) as string;
};

const rsvp = (link: string, token: string, response: 'going' | 'not_going') =>
  http().put(`/api/v1/share-links/${link}/rsvp`).set(bearer(token)).send({ response });

// The clock cannot move: it would also expire the access tokens.
const startAt = (id: number, iso: string) =>
  prisma.plan.update({ where: { id }, data: { startsAtUtc: new Date(iso) } });

const history = (token: string, query = '') =>
  http().get(`${PLANS}/history${query}`).set(bearer(token));
const titles = (res: { body: { items: { title: string }[] } }) =>
  res.body.items.map((i) => i.title);

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  a = await user('ana@example.com', 'Ana');
  b = await user('beto@example.com', 'Beto');
  c = await user('cata@example.com', 'Cata');
  d = await user('dani@example.com', 'Dani');
  ids = {
    h1: await create('H1', '2026-12-10'),
    h2: await create('H2', '2026-12-05'),
    h3: await create('H3', '2026-12-20'),
    h4: await create('H4', '2026-12-25'),
  };
  links = { h1: await linkToken(ids.h1), h2: await linkToken(ids.h2), h3: await linkToken(ids.h3) };
  const h4 = await linkToken(ids.h4);
  for (const link of [...Object.values(links), h4]) await rsvp(link, b, 'going');
  await rsvp(links.h1, c, 'not_going');
  await http().post(`${PLANS}/${ids.h3}/cancel`).set(bearer(a));
  await startAt(ids.h1, '2026-11-20T15:00:00Z');
  await startAt(ids.h2, '2026-11-30T15:00:00Z');
});

describe('GET /plans/history', () => {
  it('CA-01: lists cancelled and past plans, newest first, for the creator and a going attendee', async () => {
    const res = await history(a);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['items', 'nextCursor']);
    // Solo los campos del contrato (additionalProperties: false; QA m4).
    expect(Object.keys(res.body.items[0]).sort()).toEqual([
      'id',
      'isCreator',
      'locationText',
      'startDate',
      'startTime',
      'startsAt',
      'state',
      'timezone',
      'title',
    ]);
    expect(titles(res)).toEqual(['H3', 'H2', 'H1']);
    expect(res.body.items.map((i: { state: string }) => i.state)).toEqual([
      'cancelled',
      'finished',
      'finished',
    ]);
    expect(res.body.items[1]).toMatchObject({
      id: ids.h2,
      startDate: '2026-12-05', // only startsAtUtc is moved into the past
      startTime: '10:00',
      timezone: 'America/Bogota',
      startsAt: '2026-11-30T15:00:00.000Z',
      locationText: null,
      isCreator: true,
    });
    expect(res.body.nextCursor).toBeNull();

    const attendee = await history(b);
    expect(titles(attendee)).toEqual(['H3', 'H2', 'H1']);
    expect(attendee.body.items[0].isCreator).toBe(false);

    // The active plan is only in "Mis planes".
    const upcoming = await http().get(PLANS).set(bearer(b));
    expect(titles(upcoming)).toEqual(['H4']);
  });

  it('CA-01: leaves out not_going and unrelated users', async () => {
    expect((await history(c)).body.items).toEqual([]);
    expect((await history(d)).body.items).toEqual([]);
  });

  it('CA-01: paginates by cursor without repeating and rejects bad query values with 422', async () => {
    const first = await history(a, '?limit=2');
    expect(titles(first)).toEqual(['H3', 'H2']);
    const second = await history(a, `?limit=2&cursor=${first.body.nextCursor}`);
    expect(titles(second)).toEqual(['H1']);
    expect(second.body.nextCursor).toBeNull();

    // H1 is A's and C was never going to it: a cursor that is not one of my going plans is invalid.
    const foreign = await history(c, `?cursor=${ids.h1}`);
    expect(foreign.status).toBe(422);
    expect(foreign.body.errors).toEqual([{ field: 'cursor', message: 'El cursor no es válido.' }]);
    for (const query of ['?limit=101', '?limit=0', '?cursor=abc', '?role=created']) {
      expect((await history(a, query)).status).toBe(422);
    }
  });

  it('CA-01: requires a session; a going attendee opens a history plan with the link revoked', async () => {
    expect((await http().get(`${PLANS}/history`)).status).toBe(401);

    await prisma.planShareLink.updateMany({ data: { revokedAt: NOW } });
    const res = await http().get(`${PLANS}/${ids.h1}`).set(bearer(b));
    expect(res.status).toBe(200);
    expect(res.body.state).toBe('finished');
  });

  it('CA-02: answering a past or cancelled plan by link is rejected and the list does not change', async () => {
    const past = await rsvp(links.h1, b, 'not_going');
    expect(past.status).toBe(409);
    expect(past.body.code).toBe('PLAN_FINISHED');
    const cancelled = await rsvp(links.h3, b, 'not_going');
    expect(cancelled.status).toBe(409);
    expect(cancelled.body.code).toBe('PLAN_CANCELLED');

    expect(titles(await history(b))).toEqual(['H3', 'H2', 'H1']);
  });
});
