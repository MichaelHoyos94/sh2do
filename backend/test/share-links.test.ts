import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '../src/shared/clock.js';
import { env } from '../src/shared/config/env.js';
import { prisma } from '../src/shared/db/prisma.js';
import { hashToken } from '../src/shared/security/tokens.js';
import { bearer, http, registerUser } from './helpers.js';

const PLANS = '/api/v1/plans';
const NOW = new Date('2026-12-01T12:00:00Z');
const PLAN = { title: 'Cena de amigos', startDate: '2026-12-01', startTime: '07:10' }; // 12:10 UTC
const AFTER_START = new Date('2026-12-01T12:11:00Z');

let token: string;
let otherToken: string;

const verify = (email: string) =>
  prisma.user.update({ where: { email }, data: { emailVerifiedAt: NOW } });

beforeEach(async () => {
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  token = (await registerUser()).accessToken;
  otherToken = (await registerUser({ email: 'beto@example.com', displayName: 'Beto' })).accessToken;
  await verify('ana@example.com');
  await verify('beto@example.com');
});

const createPlan = async (as = token) =>
  (await http().post(PLANS).set(bearer(as)).send(PLAN)).body.id as number;
const getLink = (id: number | string, as = token) =>
  http().get(`${PLANS}/${id}/share-link`).set(bearer(as));
const postLink = (id: number | string, as = token) =>
  http().post(`${PLANS}/${id}/share-link`).set(bearer(as));

describe('POST /plans/:planId/share-link', () => {
  it('CA-01, CA-02: returns the URL once and stores only the token hash', async () => {
    const id = await createPlan();

    const res = await postLink(id);

    expect(res.status).toBe(201);
    expect(res.body.createdAt).toBe(NOW.toISOString());
    const prefix = `${env.APP_URL}/p/`;
    expect(res.body.url.startsWith(prefix)).toBe(true);
    const planToken = res.body.url.slice(prefix.length);
    expect(planToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await prisma.planShareLink.findMany({ where: { planId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tokenHash: hashToken(planToken), revokedAt: null });
    expect(JSON.stringify(rows)).not.toContain(planToken);
  });

  it('CA-02: gives different tokens to different plans', async () => {
    const [a, b] = [await createPlan(), await createPlan()];

    const urlA = (await postLink(a)).body.url;
    const urlB = (await postLink(b)).body.url;

    expect(urlA).not.toBe(urlB);
  });

  it('CA-01: rejects a second link with 409 and keeps a single row', async () => {
    const id = await createPlan();
    await postLink(id);

    const res = await postLink(id);

    expect(res.status).toBe(409);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      code: 'SHARE_LINK_EXISTS',
      title: 'Enlace ya creado',
      detail: 'Este plan ya tiene un enlace para compartir.',
    });
    expect(await prisma.planShareLink.count()).toBe(1);
  });

  it('CA-01: two simultaneous requests create exactly one link', async () => {
    const id = await createPlan();

    const results = await Promise.all([postLink(id), postLink(id)]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.planShareLink.count({ where: { planId: id } })).toBe(1);
  });

  it('R-07: rejects a cancelled plan with PLAN_CANCELLED', async () => {
    const id = await createPlan();
    await http().post(`${PLANS}/${id}/cancel`).set(bearer(token));

    const res = await postLink(id);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PLAN_CANCELLED');
    expect(await prisma.planShareLink.count()).toBe(0);
  });

  it('R-07: rejects a plan that already started with PLAN_FINISHED', async () => {
    const id = await createPlan();
    vi.spyOn(clock, 'now').mockReturnValue(AFTER_START);

    const res = await postLink(id);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PLAN_FINISHED');
    expect(await prisma.planShareLink.count()).toBe(0);
  });

  it('R-06: answers 404 for another user plan, a missing plan or a non-numeric id, and creates nothing', async () => {
    const id = await createPlan();

    expect((await postLink(id, otherToken)).status).toBe(404);
    expect((await postLink(id + 1000)).status).toBe(404);
    const res = await postLink('abc');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(await prisma.planShareLink.count()).toBe(0);
  });

  it('answers 401 without a session', async () => {
    const id = await createPlan();

    const res = await http().post(`${PLANS}/${id}/share-link`);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });
});

describe('GET /plans/:planId/share-link', () => {
  it('CA-01, CA-02: reports null before and only createdAt after, never the token or URL', async () => {
    const id = await createPlan();
    expect((await getLink(id)).body).toEqual({ shareLink: null });
    await postLink(id);

    const res = await getLink(id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ shareLink: { createdAt: NOW.toISOString() } });
  });

  it('ignores a revoked link', async () => {
    const id = await createPlan();
    await postLink(id);
    await prisma.planShareLink.updateMany({ data: { revokedAt: NOW } });

    expect((await getLink(id)).body).toEqual({ shareLink: null });
  });

  it('R-07: works on a closed plan', async () => {
    const id = await createPlan();
    await postLink(id);
    vi.spyOn(clock, 'now').mockReturnValue(AFTER_START);

    const res = await getLink(id);

    expect(res.status).toBe(200);
    expect(res.body.shareLink).toEqual({ createdAt: NOW.toISOString() });
  });

  it('R-06: answers 404 for another user plan and 401 without a session', async () => {
    const id = await createPlan();
    await postLink(id);

    expect((await getLink(id, otherToken)).status).toBe(404);
    expect((await getLink('abc')).status).toBe(404);
    expect((await http().get(`${PLANS}/${id}/share-link`)).status).toBe(401);
  });
});
