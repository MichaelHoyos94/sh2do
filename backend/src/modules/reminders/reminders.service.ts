import { clock } from '../../shared/clock.js';
import type { Db } from '../../shared/db/prisma.js';
import { reminderInstant } from '../../shared/time.js';
import { remindersRepository, type SlotWrite } from './reminders.repository.js';
import { MAX_REMINDERS, toReminderDtos, type ReminderOccurrence } from './reminders.schemas.js';

const ascending = (a: number, b: number) => a - b;

export const remindersService = {
  async listForTask(taskId: number, occurrence: ReminderOccurrence) {
    return { items: toReminderDtos(await remindersRepository.findByTask(taskId), occurrence) };
  },

  /** Fija el conjunto completo en slots estables (R-10). Mismo conjunto: no escribe nada (R-03). */
  async replaceForTask(
    db: Db,
    userId: number,
    taskId: number,
    occurrence: ReminderOccurrence,
    minutesList: number[],
  ) {
    const existing = await remindersRepository.findByTask(taskId, db);
    const current = existing
      .filter((s) => s.enabled)
      .map((s) => s.minutesBefore)
      .sort(ascending);
    const next = [...minutesList].sort(ascending);
    if (current.length === next.length && current.every((m, i) => m === next[i])) return;

    const bySlot = new Map(existing.map((s) => [s.slot, s]));
    const writes: SlotWrite[] = [];
    for (let slot = 1; slot <= MAX_REMINDERS; slot++) {
      const minutes = next[slot - 1];
      if (minutes !== undefined) writes.push({ slot, minutesBefore: minutes, enabled: true });
      else if (bySlot.get(slot)?.enabled) {
        writes.push({ slot, minutesBefore: bySlot.get(slot)!.minutesBefore, enabled: false });
      }
    }
    await remindersRepository.upsertSlots(db, userId, taskId, writes, bySlot);
    await this.syncOccurrence(db, taskId, occurrence);
  },

  /**
   * Deja en `scheduled_reminders` solo los avisos futuros vigentes (R-09). Las filas ya procesadas
   * no se tocan, y su `dedupe_key` evita volver a crear el mismo aviso (RN-REM-4).
   */
  async syncOccurrence(db: Db, taskId: number, occurrence: ReminderOccurrence) {
    await remindersRepository.deletePendingByOccurrence(db, occurrence.id);
    if (occurrence.status === 'completed' || !occurrence.scheduledAtUtc) return;

    const now = clock.now();
    const rows = (await remindersRepository.findByTask(taskId, db))
      .filter((s) => s.enabled)
      .map((s) => ({
        setting: s,
        fireAtUtc: reminderInstant(
          occurrence.scheduledAtUtc!,
          occurrence.timezone,
          s.minutesBefore,
        ),
      }))
      .filter((r) => r.fireAtUtc > now)
      .map((r) => ({
        reminderSettingId: r.setting.id,
        taskOccurrenceId: occurrence.id,
        fireAtUtc: r.fireAtUtc,
        dedupeKey: `task-reminder:${r.setting.id}:${occurrence.id}:${Math.floor(r.fireAtUtc.getTime() / 1000)}`,
      }));
    if (rows.length) await remindersRepository.createScheduled(db, rows);
  },

  /** El pendiente perdió su fecha u hora: se apagan los recordatorios y se borra lo programado (D-05). */
  async removeForTask(db: Db, taskId: number, occurrenceId: number) {
    await remindersRepository.disableByTask(db, taskId);
    await remindersRepository.deletePendingByOccurrence(db, occurrenceId);
  },
};
