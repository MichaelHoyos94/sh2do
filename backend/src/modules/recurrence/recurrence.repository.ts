import { prisma, type Db } from '../../shared/db/prisma.js';
import type { RecurrenceFrequency } from './recurrence.schemas.js';

export interface NewRule {
  taskId: number;
  frequency: RecurrenceFrequency;
  startsOn: Date;
  endsBefore: Date | null;
  anchorDayOfMonth: number | null;
  timeOfDay: Date | null;
  timezone: string;
}

export const recurrenceRepository = {
  create: (db: Db, data: NewRule) => db.recurrenceRule.create({ data }),

  findByTaskIds: (taskIds: number[]) =>
    prisma.recurrenceRule.findMany({ where: { taskId: { in: taskIds } } }),

  /** Reglas sin fin o cuyo fin es posterior a `today`. */
  listOpen: (today: Date) =>
    prisma.recurrenceRule.findMany({
      where: { OR: [{ endsBefore: null }, { endsBefore: { gt: today } }] },
      orderBy: { id: 'asc' },
    }),
};
