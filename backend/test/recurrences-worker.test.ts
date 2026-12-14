import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tasksRepository } from '../src/modules/tasks/tasks.repository.js';
import { clock } from '../src/shared/clock.js';
import { prisma } from '../src/shared/db/prisma.js';
import { dateColumnToString } from '../src/shared/time.js';
import { processRecurrenceExtension } from '../src/worker/recurrences.processor.js';
import { bearer, http, registerUser } from './helpers.js';

const at = (iso: string) => vi.spyOn(clock, 'now').mockReturnValue(new Date(iso));
let token: string;

const series = async (frequency: string, endsBefore?: string) =>
  (
    await http().post('/api/v1/tasks').set(bearer(token)).send({
      title: 'Serie',
      scheduledDate: '2026-12-14',
      recurrence: { frequency, endsBefore },
    })
  ).body.id as number;
const count = (taskId: number) => prisma.taskOccurrence.count({ where: { taskId } });

beforeEach(async () => {
  at('2026-12-13T15:00:00Z');
  token = (await registerUser()).accessToken;
});

describe('scheduleRecurrenceExtension', () => {
  it('registers the extender every hour under a fixed scheduler id', async () => {
    // setup.ts sustituye el módulo; aquí se prueba el real.
    const queues = await vi.importActual<typeof import('../src/shared/queue/queues.js')>(
      '../src/shared/queue/queues.js',
    );
    const upsertJobScheduler = vi.fn().mockResolvedValue({});

    await queues.scheduleRecurrenceExtension({ upsertJobScheduler });

    expect(upsertJobScheduler).toHaveBeenCalledWith(
      'extend-recurrences',
      { every: 3_600_000 },
      expect.objectContaining({ name: 'extend-recurrences' }),
    );
    expect(queues.RECURRENCES_QUEUE).toBe('recurrences');
    await queues.emailQueue.close();
  });
});

describe('extendRecurrences (R-05)', () => {
  it('CA-02: extends an open series as the clock advances, without duplicating on a second run', async () => {
    const open = await series('weekly');
    const before = await count(open);

    at('2027-01-13T10:00:00Z');
    const first = await processRecurrenceExtension();
    const afterFirst = await count(open);
    const second = await processRecurrenceExtension();

    expect(before).toBe(26);
    expect(first.created).toBe(afterFirst - before);
    expect(afterFirst).toBeGreaterThan(before);
    expect(second.created).toBe(0);
    expect(await count(open)).toBe(afterFirst);
    const rows = await prisma.taskOccurrence.findMany({
      where: { taskId: open },
      orderBy: { sequenceNo: 'asc' },
    });
    expect(rows.map((r) => r.sequenceNo)).toEqual(rows.map((_, i) => i + 1));
    // Hasta antes de hoy + 180 días: 13-ene-2027 + 180 = 12-jul-2027.
    expect(dateColumnToString(rows.at(-1)!.scheduledDate)! < '2027-07-12').toBe(true);
    expect(dateColumnToString(rows.at(-1)!.scheduledDate)! >= '2027-07-05').toBe(true);
  });

  it('CA-02: does not grow a finished series', async () => {
    const ended = await series('daily', '2027-01-01');
    const before = await count(ended);

    at('2027-02-01T10:00:00Z');
    await processRecurrenceExtension();

    expect(await count(ended)).toBe(before);
  });

  it('keeps extending the other series when one of them fails', async () => {
    const broken = await series('weekly');
    const healthy = await series('weekly');
    const [b, h] = [await count(broken), await count(healthy)];
    const real = tasksRepository.lastSequenceNo;
    vi.spyOn(tasksRepository, 'lastSequenceNo').mockImplementation((taskId, db) =>
      taskId === broken ? Promise.reject(new Error('boom')) : real(taskId, db),
    );

    at('2027-01-13T10:00:00Z');
    await processRecurrenceExtension();

    expect(await count(broken)).toBe(b);
    expect(await count(healthy)).toBeGreaterThan(h);
  });
});
