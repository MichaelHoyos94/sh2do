import { prisma, type Db } from '../../shared/db/prisma.js';

export interface SlotWrite {
  slot: number;
  minutesBefore: number;
  enabled: boolean;
}

/** De quién son los recordatorios: un pendiente (STD-15) o una participación en un plan (STD-25). */
export type ReminderOwner = { taskId: number } | { planParticipantId: number };

export const remindersRepository = {
  findByOwner: (owner: ReminderOwner, db: Db = prisma) =>
    db.reminderSetting.findMany({ where: owner, orderBy: { slot: 'asc' } }),

  findEnabledByParticipants: (db: Db, planParticipantIds: number[]) =>
    db.reminderSetting.findMany({
      where: { planParticipantId: { in: planParticipantIds }, enabled: true },
    }),

  /** Los slots no se borran (conservan su historial): se crean o se reescriben. */
  async upsertSlots(
    db: Db,
    userId: number,
    owner: ReminderOwner,
    slots: SlotWrite[],
    existingBySlot: Map<number, { id: number }>,
  ) {
    for (const s of slots) {
      const existing = existingBySlot.get(s.slot);
      if (existing) {
        await db.reminderSetting.update({ where: { id: existing.id }, data: s });
      } else {
        await db.reminderSetting.create({ data: { ...s, userId, ...owner } });
      }
    }
  },

  disableByOwner: (db: Db, owner: ReminderOwner) =>
    db.reminderSetting.updateMany({ where: { ...owner, enabled: true }, data: { enabled: false } }),

  /** Solo `pending`: lo ya procesado es historial y bloquea duplicados por `dedupe_key`. */
  deletePendingByOccurrence: (db: Db, taskOccurrenceId: number) =>
    db.scheduledReminder.deleteMany({ where: { taskOccurrenceId, status: 'pending' } }),

  deletePendingByParticipants: (db: Db, planParticipantIds: number[]) =>
    db.scheduledReminder.deleteMany({
      where: { planParticipantId: { in: planParticipantIds }, status: 'pending' },
    }),

  createScheduled: (
    db: Db,
    rows: {
      reminderSettingId: number;
      taskOccurrenceId?: number;
      planParticipantId?: number;
      fireAtUtc: Date;
      dedupeKey: string;
    }[],
  ) => db.scheduledReminder.createMany({ data: rows, skipDuplicates: true }),

  /** Los más antiguos primero, de pendientes y de planes. */
  findDue: (now: Date, limit: number) =>
    prisma.scheduledReminder.findMany({
      where: { status: 'pending', fireAtUtc: { lte: now } },
      orderBy: { fireAtUtc: 'asc' },
      take: limit,
      include: { reminderSetting: true },
    }),

  /**
   * La fila con su configuración releída en la transacción, solo si esta llamada la tomó; `null` si
   * otro ciclo o STD-15 ya la cambió o la borró (afecta 0 filas).
   */
  async claim(db: Db, id: number) {
    const { count } = await db.scheduledReminder.updateMany({
      where: { id, status: 'pending' },
      data: { status: 'sent' },
    });
    if (count !== 1) return null;
    return db.scheduledReminder.findUniqueOrThrow({
      where: { id },
      include: { reminderSetting: true },
    });
  },

  cancel: (db: Db, id: number) =>
    db.scheduledReminder.update({ where: { id }, data: { status: 'cancelled' } }),

  markSent: (db: Db, id: number, now: Date) =>
    db.scheduledReminder.update({
      where: { id },
      data: { sentAt: now, lastAttemptAt: now, attempts: { increment: 1 } },
    }),
};
