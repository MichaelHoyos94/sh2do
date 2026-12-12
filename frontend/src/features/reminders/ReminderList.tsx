import type { Reminder } from '@/api/types';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatInstant } from '@/features/tasks/format';
import { formatAnticipation } from './anticipation';

/** Los recordatorios de un pendiente o plan, o "Sin recordatorios"; `labelledBy` es el id del encabezado de la sección. */
export function ReminderList({ items, labelledBy }: { items: Reminder[]; labelledBy: string }) {
  const timezone = useAuth().user?.timezone;
  if (items.length === 0) return <p className="text-muted-foreground">Sin recordatorios</p>;
  return (
    <ul aria-labelledby={labelledBy} className="space-y-1">
      {items.map(({ minutesBefore, remindAt }) => (
        <li key={minutesBefore}>
          {formatAnticipation(minutesBefore)} ·{' '}
          {new Date(remindAt) <= new Date() ? 'Ya pasó' : formatInstant(remindAt, timezone)}
        </li>
      ))}
    </ul>
  );
}
