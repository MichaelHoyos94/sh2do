import { describe, expect, it } from 'vitest';
import { plansService } from '../src/modules/plans/plans.service.js';

const startsAtUtc = new Date('2026-12-20T23:30:00Z');
const before = new Date('2026-12-20T23:29:59Z');

// R-09: STD-22 reutiliza assertOpen para rechazar respuestas a un plan cerrado.
describe('plansService.assertOpen', () => {
  it('CA-05, CA-06: lets an active plan before its start through', () => {
    expect(() => plansService.assertOpen({ status: 'active', startsAtUtc }, before)).not.toThrow();
  });

  it('CA-05: rejects a cancelled plan with PLAN_CANCELLED', () => {
    expect(() => plansService.assertOpen({ status: 'cancelled', startsAtUtc }, before)).toThrow(
      expect.objectContaining({ code: 'PLAN_CANCELLED', status: 409 }),
    );
  });

  it.each([
    ['at its start time', startsAtUtc],
    ['after its start time', new Date('2026-12-21T00:00:00Z')],
  ])('CA-06: rejects an active plan %s with PLAN_FINISHED', (_label, now) => {
    expect(() => plansService.assertOpen({ status: 'active', startsAtUtc }, now)).toThrow(
      expect.objectContaining({ code: 'PLAN_FINISHED', status: 409 }),
    );
  });

  it('CA-05: a cancelled plan that also already passed reports PLAN_CANCELLED', () => {
    expect(() =>
      plansService.assertOpen({ status: 'cancelled', startsAtUtc }, new Date('2027-01-01')),
    ).toThrow(expect.objectContaining({ code: 'PLAN_CANCELLED' }));
  });
});
