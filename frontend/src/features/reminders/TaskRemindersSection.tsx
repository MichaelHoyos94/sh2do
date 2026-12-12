import { Link } from 'react-router';
import { describeError } from '@/api/client';
import type { Task } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { ReminderList } from './ReminderList';
import { useTaskReminders } from './useReminders';

export type ReminderTask = Pick<Task, 'id' | 'status' | 'scheduledDate' | 'scheduledTime'>;

export const isScheduled = (task: ReminderTask) => !!task.scheduledDate && !!task.scheduledTime;

const linkClass = 'font-semibold text-primary underline underline-offset-4';

/** Aviso de un pendiente sin fecha u hora, con el camino para ponérselas (D-05). */
export function NotScheduledNotice({ taskId }: { taskId: number }) {
  return (
    <p>
      Para añadir recordatorios, ponle fecha y hora al pendiente.{' '}
      <Link to={`/tasks/${taskId}/edit`} className={linkClass}>
        Editar pendiente
      </Link>
    </p>
  );
}

export function TaskRemindersSection({ task }: { task: ReminderTask }) {
  return (
    <section aria-labelledby="reminders-heading" className="space-y-3">
      <h2 id="reminders-heading" className="text-lg font-semibold">
        Recordatorios
      </h2>
      {isScheduled(task) ? (
        <ScheduledReminders task={task} />
      ) : (
        <NotScheduledNotice taskId={task.id} />
      )}
    </section>
  );
}

function ScheduledReminders({ task }: { task: ReminderTask }) {
  const query = useTaskReminders(task.id);

  return (
    <>
      {task.status === 'completed' && (
        <p className="text-muted-foreground">
          El pendiente está completado: no se enviarán sus recordatorios.
        </p>
      )}
      {query.isError && (
        <Alert variant="destructive" role="alert">
          {describeError(query.error)}
        </Alert>
      )}
      {query.isPending && (
        <p role="status" className="text-muted-foreground">
          Cargando recordatorios…
        </p>
      )}
      {query.data && <ReminderList items={query.data.items} labelledBy="reminders-heading" />}
      <Link to={`/tasks/${task.id}/reminders`} className={linkClass}>
        Configurar recordatorios
      </Link>
    </>
  );
}
