import { Queue, Worker } from 'bullmq';
import { createSmtpTransport } from '../shared/mail/mailer.js';
import { logger } from '../shared/logger.js';
import {
  EMAIL_QUEUE,
  REMINDERS_QUEUE,
  createBullConnection,
  emailQueue,
  scheduleReminderDispatch,
  type SendEmailJob,
} from '../shared/queue/queues.js';
import { prisma } from '../shared/db/prisma.js';
import { processEmailJob } from './email.processor.js';
import { reconcileEmailDeliveries } from './reconcile.js';
import { processReminderDispatch } from './reminders.processor.js';

const transport = createSmtpTransport();

const worker = new Worker<SendEmailJob>(EMAIL_QUEUE, (job) => processEmailJob(job, transport), {
  connection: createBullConnection(),
  concurrency: 5,
});
worker.on('failed', (job, err) =>
  logger.error({ jobId: job?.id, err: err.message }, 'Email job failed'),
);

// Solo el worker crea la cola `reminders`. Concurrencia 1: un ciclo a la vez.
const remindersQueue = new Queue(REMINDERS_QUEUE, { connection: createBullConnection() });
const remindersWorker = new Worker(REMINDERS_QUEUE, () => processReminderDispatch(), {
  connection: createBullConnection(),
  concurrency: 1,
});
remindersWorker.on('failed', (job, err) =>
  logger.error({ jobId: job?.id, err: err.message }, 'Reminder dispatch job failed'),
);

await reconcileEmailDeliveries(emailQueue);
await scheduleReminderDispatch(remindersQueue);
// Reconciliación al arrancar: procesa ya los atrasados y cancela los obsoletos (EN-002).
// Un fallo aquí no tumba el worker: el despachador periódico lo reintenta en 15 s.
try {
  await processReminderDispatch();
} catch (err) {
  logger.error(
    { err: err instanceof Error ? err.message : String(err) },
    'Startup reminder dispatch failed',
  );
}
logger.info('Worker started');

const shutdown = async () => {
  await worker.close();
  await remindersWorker.close();
  await emailQueue.close();
  await remindersQueue.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
