import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const NOW = new Date('2026-12-01T12:00:00Z');
const PLAN = { title: 'Cena de amigos', startDate: '2026-12-01', startTime: '07:10' };
const ITEM_KEYS = ['displayName', 'isCreator', 'respondedAt', 'response'];

let ownerToken: string;
let planId: number;
let linkToken: string;
let guests: string[];

const list = (query = '', as = ownerToken, id = planId) =>
  http().get(`${PLANS}/${id}/participants${query}`).set(bearer(as));

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  ownerToken = (await registerUser()).accessToken;
  await prisma.user.updateMany({ data: { emailVerifiedAt: NOW } });
  planId = (await http().post(PLANS).set(bearer(ownerToken)).send(PLAN)).body.id;
  const { url } = (await http().post(`${PLANS}/${planId}/share-link`).set(bearer(ownerToken))).body;
  linkToken = url.slice(`${env.APP_URL}/p/`.length);

  guests = [];
  for (const [i, response] of (['going', 'not_going', 'going'] as const).entries()) {
    const email = `guest${i}@example.com`;
    const token = (await registerUser({ email, displayName: `Invitado ${i}` })).accessToken;
    await prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });
    await http().put(`/api/v1/share-links/${linkToken}/rsvp`).set(bearer(token)).send({ response });
    guests.push(token);
  }
});

describe('GET /plans/:planId/participants', () => {
  it('CA-05: the creator lists answers in arrival order, with exact keys and totals, no emails or ids', async () => {
    const res = await list();

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['counts', 'items', 'nextCursor']);
    expect(res.body.counts).toEqual({ going: 3, notGoing: 1 });
    expect(res.body.nextCursor).toBeNull();
    expect(res.body.items.map((i: { displayName: string }) => i.displayName)).toEqual([
      'Ana',
      'Invitado 0',
      'Invitado 1',
      'Invitado 2',
    ]);
    expect(res.body.items[0]).toEqual({
      displayName: 'Ana',
      response: 'going',
      respondedAt: NOW.toISOString(),
      isCreator: true,
    });
    for (const item of res.body.items) expect(Object.keys(item).sort()).toEqual(ITEM_KEYS);
    expect(JSON.stringify(res.body)).not.toContain('@');
  });

  it('CA-05: filters by response but keeps the totals of the whole plan', async () => {
    const res = await list('?response=not_going');

    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ displayName: 'Invitado 1', response: 'not_going' });
    expect(res.body.counts).toEqual({ going: 3, notGoing: 1 });
    expect((await list('?response=maybe')).status).toBe(422);
  });

  it('CA-05: paginates by cursor and rejects a bad cursor or limit with 422', async () => {
    const first = await list('?limit=3');
    expect(first.body.items).toHaveLength(3);
    expect(first.body.nextCursor).toEqual(expect.any(String));

    const second = await list(`?limit=3&cursor=${first.body.nextCursor}`);
    expect(second.body.items.map((i: { displayName: string }) => i.displayName)).toEqual([
      'Invitado 2',
    ]);
    expect(second.body.nextCursor).toBeNull();

    for (const query of ['?cursor=abc', '?cursor=999999', '?limit=101', '?limit=0']) {
      const res = await list(query);
      expect(res.status).toBe(422);
    }
    expect((await list('?cursor=abc')).body.errors).toEqual([
      { field: 'cursor', message: 'El cursor no es válido.' },
    ]);
    expect((await list('?limit=101')).body.errors).toEqual([
      { field: 'limit', message: 'El límite debe ser un entero entre 1 y 100.' },
    ]);
  });

  it('CA-05: a cursor from another plan is invalid', async () => {
    const other = (await http().post(PLANS).set(bearer(ownerToken)).send(PLAN)).body.id;
    const otherRow = await prisma.planParticipant.findFirstOrThrow({ where: { planId: other } });

    expect((await list(`?cursor=${otherRow.id}`)).status).toBe(422);
  });

  it('CA-05: without a session 401; a non-owner or unknown plan 404; a cancelled plan still 200', async () => {
    expect((await http().get(`${PLANS}/${planId}/participants`)).status).toBe(401);
    expect((await list('', guests[0])).status).toBe(404);
    expect((await list('', ownerToken, planId + 1000)).status).toBe(404);
    expect((await list('', ownerToken, 'abc' as unknown as number)).status).toBe(404);

    await http().post(`${PLANS}/${planId}/cancel`).set(bearer(ownerToken));
    expect((await list()).status).toBe(200);
  });
});
