import type {
  RecurrenceFrequency,
  Task,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
} from '@/api/types';

export const STATUS_LABELS: Record<TaskStatus, string> = {
  pending: 'Pendiente',
  in_progress: 'En progreso',
  completed: 'Completado',
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
};

export const FREQUENCY_LABELS: Record<RecurrenceFrequency, string> = {
  daily: 'Cada día',
  weekly: 'Cada semana',
  monthly: 'Cada mes',
};

const dateFormat = new Intl.DateTimeFormat('es', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const toDate = (local: string) => {
  const [year, month, day] = local.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};

/** Las fechas son locales del usuario: se formatean como fechas de calendario, sin pasar por la zona del navegador. */
export function formatSchedule({
  scheduledDate,
  scheduledTime,
}: Pick<Task, 'scheduledDate' | 'scheduledTime'>) {
  if (!scheduledDate) return 'Sin fecha';
  const date = dateFormat.format(toDate(scheduledDate));
  return scheduledTime ? `${date} · ${scheduledTime}` : date;
}

export const formatDate = (local: string) => dateFormat.format(toDate(local));

const shortDate = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const weekdayName = new Intl.DateTimeFormat('es', { weekday: 'long', timeZone: 'UTC' });

/** Ayuda del formulario según la frecuencia y la fecha de inicio (D-03, D-04). */
export function recurrenceHint(frequency: RecurrenceFrequency, startDate: string) {
  if (!startDate) return undefined;
  if (frequency === 'weekly') return `Cada ${weekdayName.format(toDate(startDate))}.`;
  if (frequency !== 'monthly') return undefined;
  const day = Number(startDate.slice(8));
  return day > 28
    ? `El día ${day} de cada mes; en los meses más cortos, el último día.`
    : `El día ${day} de cada mes.`;
}

/** Resumen de la regla: frecuencia, día del mes si aplica, desde y hasta. */
export function formatRecurrence({ frequency, startsOn, endsBefore }: TaskRecurrence) {
  let rule: string = FREQUENCY_LABELS[frequency];
  const day = Number(startsOn.slice(8));
  if (frequency === 'monthly')
    rule += `, el día ${day}${day > 28 ? ' (o el último día del mes)' : ''}`;
  const until = endsBefore
    ? `hasta antes del ${shortDate.format(toDate(endsBefore))}`
    : 'sin fecha de fin';
  return `${rule} · desde el ${shortDate.format(toDate(startsOn))} · ${until}`;
}

/** Un instante (creación, edición) se muestra en la zona horaria del perfil de quien lo mira (constitución §8). */
export const formatInstant = (iso: string, timeZone: string | undefined) =>
  new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
    new Date(iso),
  );
