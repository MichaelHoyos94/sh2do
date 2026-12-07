import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { prisma } from '../src/shared/db/prisma.js';
import { clock } from '../src/shared/clock.js';
import { bearer, http, registerUser } from './helpers.js';

const URL = '/api/v1/notifications';

let token: string;
let userId: number;
let otherToken: string;
let otherId: number;

// Reloj fijo desde el registro: el access token (15 min) se emite y verifica con él.
const NOW = '2026-12-06T12:00:00Z';
let now: MockInstance<typeof clock.now>;

beforeEach(async () => {
  now = vi.spyOn(clock, 'now').mockReturnValue(new Date(NOW));
  token = (await registerUser()).accessToken;
  userId = (await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } })).id;
  otherToken = (await registerUser({ email: 'beto@example.com', displayName: 'Beto' })).accessToken;
  otherId = (await prisma.user.findUniqueOrThrow({ where: { email: 'beto@example.com' } })).id;
});

let seq = 0;
const seed = (owner: number, createdAt: string, readAt: string | null = null) =>
  prisma.notification.create({
    data: {
      userId: owner,
      kind: 'reminder',
      title: `Aviso ${++seq}`,
      body: 'Programado para el 06/12/2026 a las 10:00.',
      eventKey: `test:${seq}`,
      createdAt: new Date(createdAt),
      readAt: readAt ? new Date(readAt) : null,
    },
  });
const list = (query = '', as = token) => http().get(`${URL}${query}`).set(bearer(as));
const count = async (as = token) => (await http().get(`${URL}/unread-count`).set(bearer(as))).body;
const markRead = (id: number | string, as = token) =>
  http().put(`${URL}/${id}/read`).set(bearer(as));
const readAtOf = async (id: number) =>
  (await prisma.notification.findUniqueOrThrow({ where: { id } })).readAt;

describe('GET /notifications', () => {
  it('CA-01/CA-02: lists newest first with the read state, and only mine', async () => {
    const old = await seed(userId, '2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z');
    const recent = await seed(userId, '2026-12-03T10:00:00Z');
    const mid = await seed(userId, '2026-12-02T10:00:00Z');
    await seed(otherId, '2026-12-04T10:00:00Z');

    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body.items.map((n: { id: number }) => n.id)).toEqual([recent.id, mid.id, old.id]);
    expect(res.body.items[0]).toEqual({
      id: recent.id,
      kind: 'reminder',
      title: recent.title,
      body: 'Programado para el 06/12/2026 a las 10:00.',
      readAt: null,
      createdAt: '2026-12-03T10:00:00.000Z',
    });
    expect(res.body.items[2].readAt).toBe('2026-12-02T10:00:00.000Z');
    expect(res.body.nextCursor).toBeNull();
  });

  it('CA-01: returns an empty page when there are no notifications', async () => {
    expect((await list()).body).toEqual({ items: [], nextCursor: null });
  });

  it('CA-01: paginates by cursor without repeating or skipping, breaking ties by id', async () => {
    const same = '2026-12-02T10:00:00Z';
    const a = await seed(userId, same);
    const b = await seed(userId, same);
    const newest = await seed(userId, '2026-12-03T10:00:00Z');
    const oldest = await seed(userId, '2026-12-01T10:00:00Z');
    const expected = [newest.id, b.id, a.id, oldest.id];

    const first = await list('?limit=2');
    expect(first.body.items.map((n: { id: number }) => n.id)).toEqual(expected.slice(0, 2));
    expect(first.body.nextCursor).toBe(String(b.id));

    const second = await list(`?limit=2&cursor=${first.body.nextCursor}`);
    expect(second.body.items.map((n: { id: number }) => n.id)).toEqual(expected.slice(2));
    expect(second.body.nextCursor).toBeNull();
  });

  it('uses 20 as the default page size', async () => {
    await prisma.notification.createMany({
      data: Array.from({ length: 21 }, (_, i) => ({
        userId,
        kind: 'reminder' as const,
        title: `Aviso ${i}`,
        eventKey: `bulk:${i}`,
      })),
    });

    const res = await list();

    expect(res.body.items).toHaveLength(20);
    expect(res.body.nextCursor).not.toBeNull();
  });

  it('CA-05: rejects a cursor that is another user notification or does not exist', async () => {
    const foreign = await seed(otherId, '2026-12-01T10:00:00Z');

    for (const cursor of [foreign.id, foreign.id + 1000]) {
      const res = await list(`?cursor=${cursor}`);
      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([{ field: 'cursor', message: 'El cursor no es válido.' }]);
    }
  });

  it.each([
    ['limit=0', 'limit', 'El límite debe ser un entero entre 1 y 100.'],
    ['limit=101', 'limit', 'El límite debe ser un entero entre 1 y 100.'],
    ['limit=abc', 'limit', 'El límite debe ser un entero entre 1 y 100.'],
    ['cursor=abc', 'cursor', 'El cursor no es válido.'],
  ])('rejects ?%s with 422', async (query, field, message) => {
    const res = await list(`?${query}`);
    expect(res.status).toBe(422);
    expect(res.body.errors).toEqual([{ field, message }]);
  });
});

describe('GET /notifications/unread-count', () => {
  it('CA-03: counts only my unread notifications and drops when one is marked', async () => {
    const first = await seed(userId, '2026-12-01T10:00:00Z');
    await seed(userId, '2026-12-02T10:00:00Z');
    await seed(userId, '2026-12-03T10:00:00Z', '2026-12-04T10:00:00Z');
    await seed(otherId, '2026-12-01T10:00:00Z');

    expect(await count()).toEqual({ count: 2 });
    await markRead(first.id);
    expect(await count()).toEqual({ count: 1 });
  });

  it('CA-03: is 0 without notifications', async () => {
    expect(await count()).toEqual({ count: 0 });
  });
});

describe('PUT /notifications/:id/read', () => {
  it('CA-04: marks it read with the controlled clock and keeps the original readAt on repeat', async () => {
    const n = await seed(userId, '2026-12-01T10:00:00Z');

    const res = await markRead(n.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: n.id, readAt: '2026-12-06T12:00:00.000Z' });

    now.mockReturnValue(new Date('2026-12-06T12:05:00Z'));
    const again = await markRead(n.id);
    expect(again.status).toBe(200);
    expect(again.body.readAt).toBe('2026-12-06T12:00:00.000Z');
    expect(await readAtOf(n.id)).toEqual(new Date('2026-12-06T12:00:00Z'));
  });

  it('CA-05: answers 404 for another user notification, without changing it', async () => {
    const foreign = await seed(otherId, '2026-12-01T10:00:00Z');

    const res = await markRead(foreign.id);

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', detail: 'Esta notificación no existe.' });
    expect(await readAtOf(foreign.id)).toBeNull();
  });

  it.each(['999999', '0', '-1', 'abc', '99999999999'])('answers 404 for id %s', async (id) => {
    const res = await markRead(id);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });
});

describe('POST /notifications/read-all', () => {
  it('CA-04/CA-05: marks all mine, keeps earlier readAt, leaves other users alone', async () => {
    const unread = await seed(userId, '2026-12-01T10:00:00Z');
    const read = await seed(userId, '2026-12-02T10:00:00Z', '2026-12-03T10:00:00Z');
    const foreign = await seed(otherId, '2026-12-01T10:00:00Z');

    const res = await http().post(`${URL}/read-all`).set(bearer(token));

    expect(res.status).toBe(204);
    expect(await readAtOf(unread.id)).toEqual(new Date('2026-12-06T12:00:00Z'));
    expect(await readAtOf(read.id)).toEqual(new Date('2026-12-03T10:00:00Z'));
    expect(await readAtOf(foreign.id)).toBeNull();
    expect(await count()).toEqual({ count: 0 });
    expect(await count(otherToken)).toEqual({ count: 1 });
  });

  it('is idempotent when there is nothing unread', async () => {
    expect((await http().post(`${URL}/read-all`).set(bearer(token))).status).toBe(204);
  });
});

describe('authentication', () => {
  it.each([
    ['get', URL],
    ['get', `${URL}/unread-count`],
    ['put', `${URL}/1/read`],
    ['post', `${URL}/read-all`],
  ] as const)('CA-05: %s %s without a session answers 401', async (method, url) => {
    const res = await http()[method](url);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });
});
