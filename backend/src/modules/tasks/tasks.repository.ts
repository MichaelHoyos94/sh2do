import type { Prisma } from '../../generated/prisma/client.js';
import { clock } from '../../shared/clock.js';
import { prisma, type Db } from '../../shared/db/prisma.js';
import { stringToDateColumn } from '../../shared/time.js';
import type { TaskPriority, TaskStatus } from './tasks.schemas.js';

/**
 * Un simple carga su ocurrencia 0; una serie, sus próximas 5 desde `today` (R-06). `today` es la fecha
 * local del usuario.
 */
const withOccurrence = (today: string) =>
  ({
    occurrences: {
      where: { OR: [{ sequenceNo: 0 }, { scheduledDate: { gte: stringToDateColumn(today)! } }] },
      orderBy: { sequenceNo: 'asc' },
      take: 5,
    },
    taskTags: { select: { tagId: true } },
  }) satisfies Prisma.TaskInclude;

export interface OccurrenceData {
  scheduledDate: Date | null;
  scheduledTime: Date | null;
  timezone: string;
  scheduledAtUtc: Date | null;
}

export const tasksRepository = {
  /** Sin comprobar propietario: solo para el worker de avisos, que ya parte de un registro durable. */
  findOccurrenceWithTask: (occurrenceId: number, db: Db = prisma) =>
    db.taskOccurrence.findUnique({
      where: { id: occurrenceId },
      include: { task: { select: { title: true, userId: true } } },
    }),

  /** `tasks` y, si es simple, su ocurrencia 0 en un solo create anidado (atómico). Una serie la crea `tasks.service`. */
  create: (
    data: {
      userId: number;
      title: string;
      description: string | null;
      priority?: TaskPriority;
      tagIds: number[];
      occurrence?: OccurrenceData;
    },
    today: string,
    db: Db = prisma,
  ) =>
    db.task.create({
      data: {
        userId: data.userId,
        title: data.title,
        description: data.description,
        priority: data.priority,
        taskTags: { create: data.tagIds.map((tagId) => ({ tagId })) },
        ...(data.occurrence && { occurrences: { create: { sequenceNo: 0, ...data.occurrence } } }),
      },
      include: withOccurrence(today),
    }),

  createOccurrences: (rows: Prisma.TaskOccurrenceCreateManyInput[], db: Db = prisma) =>
    db.taskOccurrence.createMany({ data: rows, skipDuplicates: true }),

  async lastSequenceNo(taskId: number, db: Db = prisma) {
    const { _max } = await db.taskOccurrence.aggregate({
      where: { taskId },
      _max: { sequenceNo: true },
    });
    return _max.sequenceNo ?? 0;
  },

  lastOccurrence: (taskId: number) =>
    prisma.taskOccurrence.findFirst({ where: { taskId }, orderBy: { sequenceNo: 'desc' } }),

  /** Busca por id y dueño a la vez: lo ajeno es indistinguible de lo inexistente. */
  findOwned: (id: number, userId: number, today: string) =>
    prisma.task.findFirst({ where: { id, userId }, include: withOccurrence(today) }),

  /** Del id más alto al más bajo, a partir de `cursor` (excluido). OR dentro de cada filtro, AND entre ellos. */
  list: (
    userId: number,
    filters: {
      cursor?: number;
      status?: TaskStatus[];
      priority?: TaskPriority[];
      tagIds?: number[];
    },
    take: number,
    today: string,
  ) =>
    prisma.task.findMany({
      where: {
        userId,
        ...(filters.cursor !== undefined && { id: { lt: filters.cursor } }),
        ...(filters.priority && { priority: { in: filters.priority } }),
        ...(filters.status && {
          occurrences: { some: { status: { in: filters.status } } },
        }),
        ...(filters.tagIds && { taskTags: { some: { tagId: { in: filters.tagIds } } } }),
      },
      orderBy: { id: 'desc' },
      take,
      include: withOccurrence(today),
    }),

  /** `tasks.updated_at` se toca siempre. Si viene `tagIds`, sustituye las etiquetas. Corre en la transacción `db` del servicio. */
  update: async (
    db: Db,
    id: number,
    task: {
      title: string;
      description: string | null;
      priority: TaskPriority;
      tagIds?: number[];
    },
    occurrence: OccurrenceData,
    today: string,
  ) => {
    const { tagIds, ...fields } = task;
    await db.taskOccurrence.update({
      where: { taskId_sequenceNo: { taskId: id, sequenceNo: 0 } },
      data: occurrence,
    });
    if (tagIds) {
      await db.taskTag.deleteMany({ where: { taskId: id } });
      await db.taskTag.createMany({ data: tagIds.map((tagId) => ({ taskId: id, tagId })) });
    }
    return db.task.update({
      where: { id },
      data: { ...fields, updatedAt: clock.now() },
      include: withOccurrence(today),
    });
  },

  /** Estado y `completed_at` de la ocurrencia 0, más `tasks.updated_at`, en la transacción `db` del servicio. */
  updateStatus: async (
    db: Db,
    id: number,
    status: TaskStatus,
    completedAt: Date | null,
    today: string,
  ) => {
    await db.taskOccurrence.update({
      where: { taskId_sequenceNo: { taskId: id, sequenceNo: 0 } },
      data: { status, completedAt },
    });
    return db.task.update({
      where: { id },
      data: { updatedAt: clock.now() },
      include: withOccurrence(today),
    });
  },
};
