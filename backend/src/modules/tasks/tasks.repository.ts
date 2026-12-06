import { clock } from '../../shared/clock.js';
import { prisma, type Db } from '../../shared/db/prisma.js';
import type { TaskPriority, TaskStatus } from './tasks.schemas.js';

const withOccurrence = {
  occurrences: { where: { sequenceNo: 0 } },
  taskTags: { select: { tagId: true } },
} as const;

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

  /** `tasks` y su ocurrencia 0 en un solo create anidado (atómico). */
  create: (data: {
    userId: number;
    title: string;
    description: string | null;
    priority?: TaskPriority;
    tagIds: number[];
    occurrence: OccurrenceData;
  }) =>
    prisma.task.create({
      data: {
        userId: data.userId,
        title: data.title,
        description: data.description,
        priority: data.priority,
        taskTags: { create: data.tagIds.map((tagId) => ({ tagId })) },
        occurrences: { create: { sequenceNo: 0, ...data.occurrence } },
      },
      include: withOccurrence,
    }),

  /** Busca por id y dueño a la vez: lo ajeno es indistinguible de lo inexistente. */
  findOwned: (id: number, userId: number) =>
    prisma.task.findFirst({ where: { id, userId }, include: withOccurrence }),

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
  ) =>
    prisma.task.findMany({
      where: {
        userId,
        ...(filters.cursor !== undefined && { id: { lt: filters.cursor } }),
        ...(filters.priority && { priority: { in: filters.priority } }),
        ...(filters.status && {
          occurrences: { some: { sequenceNo: 0, status: { in: filters.status } } },
        }),
        ...(filters.tagIds && { taskTags: { some: { tagId: { in: filters.tagIds } } } }),
      },
      orderBy: { id: 'desc' },
      take,
      include: withOccurrence,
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
      include: withOccurrence,
    });
  },

  /** Estado y `completed_at` de la ocurrencia 0, más `tasks.updated_at`, en la transacción `db` del servicio. */
  updateStatus: async (db: Db, id: number, status: TaskStatus, completedAt: Date | null) => {
    await db.taskOccurrence.update({
      where: { taskId_sequenceNo: { taskId: id, sequenceNo: 0 } },
      data: { status, completedAt },
    });
    return db.task.update({
      where: { id },
      data: { updatedAt: clock.now() },
      include: withOccurrence,
    });
  },
};
