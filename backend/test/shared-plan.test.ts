import { beforeEach, describe, expect, it, vi } from 'vitest';
import { maskShareToken } from '../src/api/app.js';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const LINKS = '/api/v1/share-links';
const NOW = new Date('2026-12-01T12:00:00Z');
const AFTER_START = new Date('2026-12-01T12:11:00Z');
const PLAN = {
  title: 'Cena de amigos',
  startDate: '2026-12-01',
  startTime: '07:10', // 12:10 UTC en America/Bogota
  locationText: 'Casa de Ana',
  description: 'Traer bebidas',
  notes: 'Entrada por el portón',
};
const BASIC_KEYS = [
  'details',
  'locationText',
  'startDate',
  'startTime',
  'startsAt',
  'state',
  'timezone',
  'title',
];

let ownerToken: string;
let planId: number;
let linkToken: string;

const getShared = (token = linkToken, as?: string) => {
  const req = http().get(`${LINKS}/${token}`);
  return as ? req.set(bearer(as)) : req;
};

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  ownerToken = (await registerUser()).accessToken;
  await prisma.user.update({ where: { email: 'ana@example.com' }, data: { emailVerifiedAt: NOW } });
  planId = (await http().post(PLANS).set(bearer(ownerToken)).send(PLAN)).body.id;
  const { url } = (await http().post(`${PLANS}/${planId}/share-link`).set(bearer(ownerToken))).body;
  linkToken = url.slice(`${env.APP_URL}/p/`.length);
});

describe('GET /share-links/:token', () => {
  it('CA-01, CA-03: without a session returns only the basic data, with no ids or people', async () => {
    const res = await getShared();

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Object.keys(res.body).sort()).toEqual(BASIC_KEYS);
    expect(res.body).toEqual({
      title: 'Cena de amigos',
      startDate: '2026-12-01',
      startTime: '07:10',
      timezone: 'America/Bogota',
      startsAt: '2026-12-01T12:10:00.000Z',
      locationText: 'Casa de Ana',
      state: 'active',
      details: null,
    });
  });

  it('CA-01, CA-03: with any session, even an unverified stranger, adds only description and notes', async () => {
    const stranger = (await registerUser({ email: 'beto@example.com', displayName: 'Beto' }))
      .accessToken;

    const res = await getShared(linkToken, stranger);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(BASIC_KEYS);
    expect(res.body.details).toEqual({
      description: 'Traer bebidas',
      notes: 'Entrada por el portón',
    });
  });

  it('CA-01: reports cancelled, and finished once the start time has passed', async () => {
    vi.spyOn(clock, 'now').mockReturnValue(AFTER_START);
    expect((await getShared()).body.state).toBe('finished');

    vi.spyOn(clock, 'now').mockReturnValue(NOW);
    await http().post(`${PLANS}/${planId}/cancel`).set(bearer(ownerToken));
    vi.spyOn(clock, 'now').mockReturnValue(AFTER_START);
    expect((await getShared()).body.state).toBe('cancelled');
  });

  it('CA-04: a revoked, unknown or malformed token answers the same 404', async () => {
    await prisma.planShareLink.updateMany({ data: { revokedAt: NOW } });
    const unknown = 'A'.repeat(43);

    const responses = await Promise.all([getShared(), getShared(unknown), getShared('abc')]);

    for (const res of responses) {
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
      expect(res.body).toEqual(responses[0]!.body);
    }
    expect(responses[0]!.body).toMatchObject({
      code: 'NOT_FOUND',
      detail: 'Este enlace no está disponible.',
    });
  });

  it('R-08: an invalid Bearer answers 401, but no Authorization answers 200', async () => {
    const res = await getShared(linkToken, 'not-a-jwt');

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect((await getShared()).status).toBe(200);
  });

  it('R-09: the 31st request in a minute answers 429, counting malformed tokens too', async () => {
    for (let i = 0; i < 30; i++) await getShared('abc');

    const res = await getShared();

    expect(res.status).toBe(429);
    expect(res.body.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('maskShareToken', () => {
  it('R-10: hides the token in the log URL and leaves other routes untouched', () => {
    expect(maskShareToken(`${LINKS}/${linkToken}`)).toBe(`${LINKS}/[redacted]`);
    expect(maskShareToken(`${LINKS}/${linkToken}?x=1`)).toBe(`${LINKS}/[redacted]?x=1`);
    // QA M1: Express enruta sin distinguir mayúsculas ni barras repetidas.
    expect(maskShareToken(`/api/v1/Share-Links/${linkToken}`)).toBe(
      '/api/v1/Share-Links/[redacted]',
    );
    expect(maskShareToken(`/api/v1//share-links//${linkToken}`)).toBe(
      '/api/v1//share-links//[redacted]',
    );
    expect(maskShareToken(`${PLANS}/7/share-link`)).toBe(`${PLANS}/7/share-link`);
  });
});
