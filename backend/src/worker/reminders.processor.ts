import { notificationsService } from '../modules/notifications/notifications.service.js';
import { logger } from '../shared/logger.js';

/** Un ciclo del despachador. Los ciclos vacíos no se registran: ocurren cada 15 s. */
export async function processReminderDispatch() {
  const summary = await notificationsService.dispatchDueReminders();
  if (summary.sent || summary.cancelled || summary.failed) {
    logger.info(summary, 'Reminders dispatched');
  }
  return summary;
}
