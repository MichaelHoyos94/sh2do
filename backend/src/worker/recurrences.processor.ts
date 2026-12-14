import { tasksService } from '../modules/tasks/tasks.service.js';
import { clock } from '../shared/clock.js';
import { logger } from '../shared/logger.js';

/** Un ciclo del extensor de series. Los ciclos sin cambios no se registran: ocurren cada hora. */
export async function processRecurrenceExtension() {
  const summary = await tasksService.extendRecurrences(clock.now());
  if (summary.created) logger.info(summary, 'Recurrences extended');
  return summary;
}
