import { prisma, type Db } from '../../shared/db/prisma.js';

export interface SlotWrite {
  slot: number;
  minutesBefore: number;
  enabled: boolean;
}

export const remindersRepository = {
  findByTask: (taskId: number, db: Db = prisma) =>
    db.reminderSetting.findMany({ where: { taskId }, orderBy: { slot: 'asc' } }),

  /** Los slots no se borran (conservan su historial): se crean o se reescriben. */
  async upsertSlots(
    db: Db,
    userId: number,
    taskId: number,
    slots: SlotWrite[],
    existingBySlot: Map<number, { id: number }>,
  ) {
    for (const s of slots) {
      const existing = existingBySlot.get(s.slot);
      if (existing) {
        await db.reminderSetting.update({ where: { id: existing.id }, data: s });
      } else {
        await db.reminderSetting.create({ data: { ...s, userId, taskId } });
      }
    }
  },

  disableByTask: (db: Db, taskId: number) =>
    db.reminderSetting.updateMany({ where: { taskId, enabled: true }, data: { enabled: false } }),

  /** Solo `pending`: lo ya procesado es historial y bloquea duplicados por `dedupe_key`. */
  deletePendingByOccurrence: (db: Db, taskOccurrenceId: number) =>
    db.scheduledReminder.deleteMany({ where: { taskOccurrenceId, status: 'pending' } }),

  createScheduled: (
    db: Db,
    rows: {
      reminderSettingId: number;
      taskOccurrenceId: number;
      fireAtUtc: Date;
      dedupeKey: string;
    }[],
  ) => db.scheduledReminder.createMany({ data: rows, skipDuplicates: true }),
};
