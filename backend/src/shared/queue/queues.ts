import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../config/env.js';

export const EMAIL_QUEUE = 'email';
/** Solo la crea el worker: la API no abre esa conexión. */
export const REMINDERS_QUEUE = 'reminders';
export const DISPATCH_EVERY_MS = 15_000;

/** El token en claro solo viaja aquí; se descarta al terminar el job (no se guarda en MySQL). */
export interface SendEmailJob {
  deliveryId: number;
  /** Solo los correos con enlace (verificación y recuperación) llevan token. */
  token?: string;
  displayName: string;
}

// BullMQ exige maxRetriesPerRequest = null en su conexión.
export const createBullConnection = () => new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const emailQueue = new Queue<SendEmailJob>(EMAIL_QUEUE, {
  connection: createBullConnection(),
  defaultJobOptions: {
    attempts: 4, // 1 intento + 3 reintentos
    backoff: { type: 'exponential', delay: 30_000 },
    removeOnComplete: true,
    removeOnFail: true,
  },
});

/** Debe llamarse DESPUÉS de confirmar el registro durable en MySQL. */
export const enqueueSendEmail = (job: SendEmailJob) =>
  // BullMQ no admite ids numéricos; el id evita duplicar el job de un mismo delivery.
  emailQueue.add('send-email', job, { jobId: `email-${job.deliveryId}` });

/** Idempotente: el id fijo hace que reiniciar el worker no duplique el despachador. */
export const scheduleReminderDispatch = (queue: Pick<Queue, 'upsertJobScheduler'>) =>
  queue.upsertJobScheduler(
    'dispatch-reminders',
    { every: DISPATCH_EVERY_MS },
    { name: 'dispatch-reminders', opts: { removeOnComplete: true, removeOnFail: true } },
  );

export const RECURRENCES_QUEUE = 'recurrences';
const EXTEND_EVERY_MS = 60 * 60 * 1000;

/** Idempotente: el id fijo hace que reiniciar el worker no duplique el extensor de series (R-05). */
export const scheduleRecurrenceExtension = (queue: Pick<Queue, 'upsertJobScheduler'>) =>
  queue.upsertJobScheduler(
    'extend-recurrences',
    { every: EXTEND_EVERY_MS },
    { name: 'extend-recurrences', opts: { removeOnComplete: true, removeOnFail: true } },
  );
