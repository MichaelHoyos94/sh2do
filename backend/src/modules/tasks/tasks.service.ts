import { Prisma } from '../../generated/prisma/client.js';
import { clock } from '../../shared/clock.js';
import { runInTransaction, type Db } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/http/problem.js';
import { logger } from '../../shared/logger.js';
import {
  dateColumnToString,
  stringToDateColumn,
  stringToTimeColumn,
  timeColumnToString,
  toUtcInstant,
  todayIn,
} from '../../shared/time.js';
import { datesUntil, horizonEnd, recurrenceService } from '../recurrence/recurrence.service.js';
import type { RecurrenceRule } from '../../generated/prisma/client.js';
import { remindersService } from '../reminders/reminders.service.js';
import type { SetRemindersInput } from '../reminders/reminders.schemas.js';
import { tagsService } from '../tags/tags.service.js';
import { usersService } from '../users/users.service.js';
import { tasksRepository, type OccurrenceData } from './tasks.repository.js';
import {
  TIME_WITHOUT_DATE_MESSAGE,
  toTaskDto,
  type CreateTaskInput,
  type ListTasksQuery,
  type TaskWithOccurrence,
  type TaskStatus,
  type UpdateTaskInput,
} from './tasks.schemas.js';

const notFound = () => new AppError('NOT_FOUND', 'Este pendiente no existe.');

/** La zona del usuario manda sobre la fecha y la hora (R-04). */
async function getUserTimezone(userId: number) {
  const timezone = await usersService.getTimezone(userId);
  if (!timezone) throw new AppError('UNAUTHENTICATED', 'Inicia sesión para continuar.');
  return timezone;
}

/** Pendiente recurrente: editarlo, cambiar su estado o ponerle recordatorios llega con STD-13 y STD-14 (R-08). */
async function isRecurring(taskId: number) {
  return (await recurrenceService.findByTaskIds([taskId])).has(taskId);
}

async function assertNotRecurring(taskId: number) {
  if (await isRecurring(taskId)) {
    throw new AppError(
      'TASK_IS_RECURRING',
      'Esta acción no está disponible para pendientes recurrentes.',
    );
  }
}

function buildOccurrence(
  date: string | null,
  time: string | null,
  timezone: string,
): OccurrenceData {
  return {
    scheduledDate: stringToDateColumn(date),
    scheduledTime: stringToTimeColumn(time),
    timezone,
    scheduledAtUtc: toUtcInstant(date, time, timezone),
  };
}

function assertTimeHasDate(date: string | null, time: string | null) {
  if (time && !date) {
    throw new AppError('VALIDATION_ERROR', 'Revisa los campos marcados.', {
      errors: [{ field: 'scheduledTime', message: TIME_WITHOUT_DATE_MESSAGE }],
    });
  }
}

const TAGS_NOT_FOUND = 'Alguna de las etiquetas elegidas no existe.';
const tagsNotFound = () =>
  new AppError('VALIDATION_ERROR', 'Revisa los campos marcados.', {
    errors: [{ field: 'tagIds', message: TAGS_NOT_FOUND }],
  });

/** Ajena e inexistente dan el mismo 422: no se revela cuál ni por qué (R-03). */
async function assertOwnedTags(userId: number, tagIds: number[] | undefined) {
  if (!tagIds?.length) return;
  if ((await tagsService.findOwnedIds(userId, tagIds)).length !== tagIds.length)
    throw tagsNotFound();
}

/** Una etiqueta eliminada entre la validación y la escritura rompe la FK (R-05). */
async function writeTags<T>(write: () => Promise<T>) {
  try {
    return await write();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
      throw tagsNotFound();
    }
    throw err;
  }
}

/** DTOs de una página con una sola consulta de nombres de etiquetas. */
async function toDtos(userId: number, tasks: TaskWithOccurrence[], today: string) {
  const ids = [...new Set(tasks.flatMap((t) => t.taskTags.map((tt) => tt.tagId)))];
  const tags = ids.length ? await tagsService.getOwnedByIds(userId, ids) : [];
  const rules = await recurrenceService.findByTaskIds(tasks.map((t) => t.id));
  for (const t of tasks) {
    // Una serie terminada no trae ocurrencias desde hoy: se muestra la última (R-06).
    if (rules.has(t.id) && !t.occurrences.length) {
      const last = await tasksRepository.lastOccurrence(t.id);
      if (last) t.occurrences = [last];
    }
  }
  return tasks.map((t) => toTaskDto(t, tags, rules.get(t.id), today));
}

const toDto = async (userId: number, task: TaskWithOccurrence, today: string) =>
  (await toDtos(userId, [task], today))[0]!;

/** R-01 y R-02: una serie necesita inicio, no pasado, y un fin posterior al inicio. */
function assertValidSeriesDates(
  start: string | null | undefined,
  end: string | null | undefined,
  today: string,
) {
  const errors = [];
  if (!start)
    errors.push({ field: 'scheduledDate', message: 'Una serie necesita fecha de inicio.' });
  else if (start < today)
    errors.push({
      field: 'scheduledDate',
      message: 'La fecha de inicio no puede ser anterior a hoy.',
    });
  if (start && end && end <= start)
    errors.push({
      field: 'recurrence.endsBefore',
      message: 'La fecha de fin debe ser posterior a la de inicio.',
    });
  if (errors.length)
    throw new AppError('VALIDATION_ERROR', 'Revisa los campos marcados.', { errors });
}

/** Materializa de `fromSeq` hasta el horizonte (R-04); idempotente por `uq_task_occ_sequence`. */
async function materialize(rule: RecurrenceRule, fromSeq: number, today: string, db?: Db) {
  const time = timeColumnToString(rule.timeOfDay);
  const dates = datesUntil(rule, fromSeq, horizonEnd(rule.startsOn, today));
  const { count } = await tasksRepository.createOccurrences(
    dates.map(({ sequenceNo, date }) => ({
      taskId: rule.taskId,
      recurrenceRuleId: rule.id,
      sequenceNo,
      originalDate: stringToDateColumn(date),
      scheduledDate: stringToDateColumn(date),
      scheduledTime: rule.timeOfDay,
      timezone: rule.timezone,
      scheduledAtUtc: toUtcInstant(date, time, rule.timezone),
    })),
    db,
  );
  return count;
}

export const tasksService = {
  async create(userId: number, input: CreateTaskInput) {
    const timezone = await getUserTimezone(userId);
    const today = todayIn(timezone, clock.now());
    const { recurrence } = input;
    if (recurrence) assertValidSeriesDates(input.scheduledDate, recurrence.endsBefore, today);
    const tagIds = input.tagIds ?? [];
    await assertOwnedTags(userId, tagIds);
    const data = {
      userId,
      title: input.title,
      description: input.description ?? null,
      priority: input.priority,
      tagIds,
    };
    const date = input.scheduledDate ?? null;
    const time = input.scheduledTime ?? null;
    if (!recurrence) {
      const occurrence = buildOccurrence(date, time, timezone);
      return toDto(
        userId,
        await writeTags(() => tasksRepository.create({ ...data, occurrence }, today)),
        today,
      );
    }

    // La serie nace completa o no nace: pendiente, regla y ocurrencias en una transacción (R-04).
    const taskId = await writeTags(() =>
      runInTransaction(async (tx) => {
        const task = await tasksRepository.create(data, today, tx);
        const rule = await recurrenceService.createRule(tx, {
          taskId: task.id,
          frequency: recurrence.frequency,
          startsOn: date!,
          endsBefore: recurrence.endsBefore ?? null,
          timeOfDay: time,
          timezone,
        });
        await materialize(rule, 1, today, tx);
        return task.id;
      }),
    );
    return toDto(userId, (await tasksRepository.findOwned(taskId, userId, today))!, today);
  },

  async list(userId: number, query: ListTasksQuery) {
    // Se pide una fila de más para saber si hay otra página.
    const { limit, ...filters } = query;
    const today = todayIn(await getUserTimezone(userId), clock.now());
    const rows = await tasksRepository.list(userId, filters, limit + 1, today);
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: await toDtos(userId, page, today),
      nextCursor: hasMore ? String(page[page.length - 1]!.id) : null,
    };
  },

  async getOwned(userId: number, taskId: number) {
    const today = todayIn(await getUserTimezone(userId), clock.now());
    const task = await tasksRepository.findOwned(taskId, userId, today);
    if (!task) throw notFound();
    return toDto(userId, task, today);
  },

  async update(userId: number, taskId: number, input: UpdateTaskInput) {
    const timezone = await getUserTimezone(userId);
    const today = todayIn(timezone, clock.now());
    const current = await tasksRepository.findOwned(taskId, userId, today);
    if (!current) throw notFound();
    await assertNotRecurring(taskId);
    const occurrence = current.occurrences[0]!;

    const currentDate = dateColumnToString(occurrence.scheduledDate);
    const currentTime = timeColumnToString(occurrence.scheduledTime);

    const date = input.scheduledDate !== undefined ? input.scheduledDate : currentDate;
    // Quitar la fecha quita también la hora, salvo que el body envíe una hora (y entonces falla abajo).
    const time =
      input.scheduledTime !== undefined
        ? input.scheduledTime
        : input.scheduledDate === null
          ? null
          : currentTime;
    assertTimeHasDate(date, time);

    const title = input.title ?? current.title;
    const description = input.description !== undefined ? input.description : current.description;
    const scheduleChanged = date !== currentDate || time !== currentTime;
    const priority = input.priority ?? current.priority;

    await assertOwnedTags(userId, input.tagIds);
    const currentTagIds = new Set(current.taskTags.map((t) => t.tagId));
    // El conjunto, sin importar el orden (R-06).
    const tagsChanged =
      input.tagIds !== undefined &&
      (input.tagIds.length !== currentTagIds.size ||
        !input.tagIds.every((id) => currentTagIds.has(id)));

    // Sin cambios reales (p. ej. body vacío): no se escribe nada ni se toca updated_at.
    if (
      title === current.title &&
      description === current.description &&
      priority === current.priority &&
      !tagsChanged &&
      !scheduleChanged
    ) {
      return toDto(userId, current, today);
    }

    const next: OccurrenceData = scheduleChanged
      ? buildOccurrence(date, time, timezone)
      : {
          scheduledDate: occurrence.scheduledDate,
          scheduledTime: occurrence.scheduledTime,
          timezone: occurrence.timezone,
          scheduledAtUtc: occurrence.scheduledAtUtc,
        };

    // Los recordatorios se recalculan en la misma transacción que el cambio (R-08).
    const updated = await writeTags(() =>
      runInTransaction(async (tx) => {
        const task = await tasksRepository.update(
          tx,
          taskId,
          { title, description, priority, tagIds: tagsChanged ? input.tagIds : undefined },
          next,
          today,
        );
        if (scheduleChanged) {
          const occ = task.occurrences[0]!;
          if (occ.scheduledAtUtc) await remindersService.syncOccurrence(tx, taskId, occ);
          else await remindersService.removeForTask(tx, taskId, occ.id);
        }
        return task;
      }),
    );
    return toDto(userId, updated, today);
  },

  /** Transiciones libres (RN-PEN-2). `completed_at` solo existe mientras está completado. */
  async setStatus(userId: number, taskId: number, status: TaskStatus) {
    const today = todayIn(await getUserTimezone(userId), clock.now());
    const current = await tasksRepository.findOwned(taskId, userId, today);
    if (!current) throw notFound();
    await assertNotRecurring(taskId);
    // Mismo estado: no se escribe nada ni se toca updated_at.
    if (current.occurrences[0]!.status === status) return toDto(userId, current, today);

    const completedAt = status === 'completed' ? clock.now() : null;
    const updated = await runInTransaction(async (tx) => {
      const task = await tasksRepository.updateStatus(tx, taskId, status, completedAt, today);
      await remindersService.syncOccurrence(tx, taskId, task.occurrences[0]!);
      return task;
    });
    return toDto(userId, updated, today);
  },

  /** Interno (worker de avisos): sin comprobar propietario. */
  async getReminderTarget(occurrenceId: number, db?: Db) {
    const occ = await tasksRepository.findOccurrenceWithTask(occurrenceId, db);
    if (!occ) return null;
    return {
      taskId: occ.taskId,
      title: occ.titleOverride ?? occ.task.title,
      userId: occ.task.userId,
      status: occ.status,
      scheduledAtUtc: occ.scheduledAtUtc,
      timezone: occ.timezone,
    };
  },

  async getReminders(userId: number, taskId: number) {
    const today = todayIn(await getUserTimezone(userId), clock.now());
    const task = await tasksRepository.findOwned(taskId, userId, today);
    if (!task) throw notFound();
    // Los recordatorios de una serie no existen todavía (R-08, R-09).
    if (await isRecurring(taskId)) return { items: [] };
    return remindersService.listForTask(taskId, task.occurrences[0]!);
  },

  /** Conjunto completo (R-03). Recordatorios sin fecha y hora: conflicto de estado, no campo inválido (R-05). */
  async setReminders(userId: number, taskId: number, input: SetRemindersInput) {
    const today = todayIn(await getUserTimezone(userId), clock.now());
    const task = await tasksRepository.findOwned(taskId, userId, today);
    if (!task) throw notFound();
    await assertNotRecurring(taskId);
    const occurrence = task.occurrences[0]!;
    if (input.reminders.length && !occurrence.scheduledAtUtc) {
      throw new AppError(
        'TASK_NOT_SCHEDULED',
        'Para añadir recordatorios, el pendiente necesita fecha y hora.',
      );
    }
    await runInTransaction((tx) =>
      remindersService.replaceForTask(
        tx,
        userId,
        taskId,
        occurrence,
        input.reminders.map((r) => r.minutesBefore),
      ),
    );
    return remindersService.listForTask(taskId, occurrence);
  },

  /** Worker (R-05): lleva cada serie abierta hasta su horizonte. Todo sale de MySQL, así que es repetible. */
  async extendRecurrences(now: Date) {
    let created = 0;
    for (const rule of await recurrenceService.listOpenRules(now)) {
      try {
        const next = (await tasksRepository.lastSequenceNo(rule.taskId)) + 1;
        created += await materialize(rule, next, todayIn(rule.timezone, now));
      } catch (err) {
        // Una serie dañada no debe frenar a las demás.
        logger.error(
          { ruleId: rule.id, err: err instanceof Error ? err.message : String(err) },
          'Extending recurrence failed',
        );
      }
    }
    return { created };
  },
};
