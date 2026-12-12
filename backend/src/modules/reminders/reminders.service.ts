import { clock } from '../../shared/clock.js';
import type { Db } from '../../shared/db/prisma.js';
import { REMINDER_MAX_LATE_MS, reminderInstant } from '../../shared/time.js';
import { remindersRepository, type ReminderOwner, type SlotWrite } from './reminders.repository.js';
import {
  MAX_REMINDERS,
  toReminderDtos,
  type ReminderOccurrence,
  type ReminderPlanTarget,
  type ReminderTargetState,
} from './reminders.schemas.js';

const ascending = (a: number, b: number) => a - b;

/** Instante de inicio de un plan, que `reminders` usa como `scheduledAtUtc` de un pendiente. */
type PlanStart = Pick<ReminderPlanTarget, 'startsAtUtc' | 'timezone'>;
const asOccurrenceFields = (t: PlanStart) => ({
  scheduledAtUtc: t.startsAtUtc,
  timezone: t.timezone,
});

/** Fija el conjunto completo en slots estables (R-10). Devuelve `false` si es el mismo conjunto (R-03). */
async function replaceSlots(db: Db, userId: number, owner: ReminderOwner, minutesList: number[]) {
  const existing = await remindersRepository.findByOwner(owner, db);
  const current = existing
    .filter((s) => s.enabled)
    .map((s) => s.minutesBefore)
    .sort(ascending);
  const next = [...minutesList].sort(ascending);
  if (current.length === next.length && current.every((m, i) => m === next[i])) return false;

  const bySlot = new Map(existing.map((s) => [s.slot, s]));
  const writes: SlotWrite[] = [];
  for (let slot = 1; slot <= MAX_REMINDERS; slot++) {
    const minutes = next[slot - 1];
    if (minutes !== undefined) writes.push({ slot, minutesBefore: minutes, enabled: true });
    else if (bySlot.get(slot)?.enabled) {
      writes.push({ slot, minutesBefore: bySlot.get(slot)!.minutesBefore, enabled: false });
    }
  }
  await remindersRepository.upsertSlots(db, userId, owner, writes, bySlot);
  return true;
}

/** Motivo común por el que un aviso ya no vale (slot apagado, instante cambiado, retraso), o `null`. */
function fireStaleReason(
  row: { fireAtUtc: Date; reminderSetting: { enabled: boolean; minutesBefore: number } },
  startsAtUtc: Date,
  timezone: string,
  now: Date,
): string | null {
  if (!row.reminderSetting.enabled) return 'reminder disabled';
  const expected = reminderInstant(startsAtUtc, timezone, row.reminderSetting.minutesBefore);
  if (expected.getTime() !== row.fireAtUtc.getTime()) return 'fire time changed';
  if (now.getTime() - row.fireAtUtc.getTime() > REMINDER_MAX_LATE_MS) return 'too late';
  return null;
}

export const remindersService = {
  async listForTask(taskId: number, occurrence: ReminderOccurrence) {
    return {
      items: toReminderDtos(await remindersRepository.findByOwner({ taskId }), occurrence),
    };
  },

  async replaceForTask(
    db: Db,
    userId: number,
    taskId: number,
    occurrence: ReminderOccurrence,
    minutesList: number[],
  ) {
    if (await replaceSlots(db, userId, { taskId }, minutesList)) {
      await remindersService.syncOccurrence(db, taskId, occurrence);
    }
  },

  /**
   * Deja en `scheduled_reminders` solo los avisos futuros vigentes (R-09). Las filas ya procesadas
   * no se tocan, y su `dedupe_key` evita volver a crear el mismo aviso (RN-REM-4).
   */
  async syncOccurrence(db: Db, taskId: number, occurrence: ReminderOccurrence) {
    await remindersRepository.deletePendingByOccurrence(db, occurrence.id);
    if (occurrence.status === 'completed' || !occurrence.scheduledAtUtc) return;

    const now = clock.now();
    const rows = (await remindersRepository.findByOwner({ taskId }, db))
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
    await remindersRepository.disableByOwner(db, { taskId });
    await remindersRepository.deletePendingByOccurrence(db, occurrenceId);
  },

  async listForParticipant(participantId: number, target: PlanStart, db?: Db) {
    const settings = await remindersRepository.findByOwner(
      { planParticipantId: participantId },
      db,
    );
    return { items: toReminderDtos(settings, asOccurrenceFields(target)) };
  },

  async replaceForParticipant(
    db: Db,
    userId: number,
    participantId: number,
    target: PlanStart,
    minutesList: number[],
  ) {
    if (await replaceSlots(db, userId, { planParticipantId: participantId }, minutesList)) {
      await remindersService.syncParticipants(db, [participantId], target);
    }
  },

  /** Mismo algoritmo que `syncOccurrence`, para varias participaciones de un plan (STD-25 R-08). */
  async syncParticipants(db: Db, participantIds: number[], target: PlanStart) {
    await remindersRepository.deletePendingByParticipants(db, participantIds);
    const now = clock.now();
    const rows = (await remindersRepository.findEnabledByParticipants(db, participantIds))
      .map((s) => ({
        setting: s,
        fireAtUtc: reminderInstant(target.startsAtUtc, target.timezone, s.minutesBefore),
      }))
      .filter((r) => r.fireAtUtc > now)
      .map((r) => ({
        reminderSettingId: r.setting.id,
        planParticipantId: r.setting.planParticipantId!,
        fireAtUtc: r.fireAtUtc,
        dedupeKey: `plan-reminder:${r.setting.id}:${r.setting.planParticipantId}:${Math.floor(r.fireAtUtc.getTime() / 1000)}`,
      }));
    if (rows.length) await remindersRepository.createScheduled(db, rows);
  },

  /** El participante pasó a `no voy`: se apagan sus recordatorios y se borra lo programado (R-09). */
  async removeForParticipant(db: Db, participantId: number) {
    await remindersRepository.disableByOwner(db, { planParticipantId: participantId });
    await remindersRepository.deletePendingByParticipants(db, [participantId]);
  },

  /** El plan se canceló: se borra lo programado, la configuración se conserva (R-10). */
  clearForParticipants: (db: Db, participantIds: number[]) =>
    remindersRepository.deletePendingByParticipants(db, participantIds),

  findDue: (now: Date, limit: number) => remindersRepository.findDue(now, limit),
  claim: (db: Db, id: number) => remindersRepository.claim(db, id),
  cancel: (db: Db, id: number) => remindersRepository.cancel(db, id),
  markSent: (db: Db, id: number, now: Date) => remindersRepository.markSent(db, id, now),

  /** Motivo por el que el aviso ya no debe entregarse (R-05), o `null` si sigue vigente. */
  staleReason(
    row: { fireAtUtc: Date; reminderSetting: { enabled: boolean; minutesBefore: number } },
    target: ReminderTargetState,
    now: Date,
  ): string | null {
    if (target.status === 'completed') return 'task completed';
    if (!target.scheduledAtUtc) return 'task has no scheduled time';
    return fireStaleReason(row, target.scheduledAtUtc, target.timezone, now);
  },

  /** Igual para un aviso de plan (STD-25 R-12): plan cancelado o participante que ya no va. */
  planStaleReason(
    row: { fireAtUtc: Date; reminderSetting: { enabled: boolean; minutesBefore: number } },
    plan: ReminderPlanTarget,
    participant: { rsvpStatus: 'going' | 'not_going' },
    now: Date,
  ): string | null {
    if (plan.status === 'cancelled') return 'plan cancelled';
    if (participant.rsvpStatus !== 'going') return 'participant not going';
    // RN-REM-3: un plan que ya empezó no recibe más avisos (p. ej. tras una caída del worker).
    // El de "a la hora exacta" es justo su inicio y se envía.
    if (row.reminderSetting.minutesBefore > 0 && now >= plan.startsAtUtc) return 'plan started';
    return fireStaleReason(row, plan.startsAtUtc, plan.timezone, now);
  },
};
