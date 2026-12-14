import { useParams } from 'react-router';
import { describeError } from '@/api/client';
import type { Reminder } from '@/api/types';
import { PageTitle } from '@/components/PageTitle';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { RecurringNotice } from '@/features/tasks/RecurringNotice';
import { TaskNotFound } from '@/features/tasks/TaskNotFound';
import { isTaskNotFound, parseTaskId, useTask } from '@/features/tasks/useTasks';
import { RemindersForm } from './RemindersForm';
import { isScheduled, NotScheduledNotice, type ReminderTask } from './TaskRemindersSection';
import { useSetTaskReminders, useTaskReminders } from './useReminders';

export function TaskRemindersPage() {
  const id = parseTaskId(useParams().taskId);
  const query = useTask(id);

  if (isTaskNotFound(id, query.error)) return <TaskNotFound />;
  if (query.isError) {
    return (
      <Alert variant="destructive" role="alert">
        {describeError(query.error)}
      </Alert>
    );
  }
  if (!query.data) {
    return (
      <p role="status" className="text-muted-foreground">
        Cargando pendiente…
      </p>
    );
  }
  const task = query.data;
  if (task.recurrence) return <RecurringNotice taskId={task.id} />;

  return (
    <div className="space-y-6">
      <PageTitle>Recordatorios</PageTitle>
      <Card className="space-y-5">
        <p className="break-words font-semibold">{task.title}</p>
        {isScheduled(task) ? (
          <RemindersEditor task={task} />
        ) : (
          <NotScheduledNotice taskId={task.id} />
        )}
      </Card>
    </div>
  );
}

function RemindersEditor({ task }: { task: ReminderTask }) {
  const query = useTaskReminders(task.id);

  if (query.isError) {
    return (
      <Alert variant="destructive" role="alert">
        {describeError(query.error)}
      </Alert>
    );
  }
  if (!query.data) {
    return (
      <p role="status" className="text-muted-foreground">
        Cargando recordatorios…
      </p>
    );
  }
  return (
    <>
      {task.status === 'completed' && (
        <p className="text-muted-foreground">
          El pendiente está completado: no se enviarán sus recordatorios.
        </p>
      )}
      <TaskForm taskId={task.id} initial={query.data.items} />
    </>
  );
}

function TaskForm({ taskId, initial }: { taskId: number; initial: Reminder[] }) {
  return (
    <RemindersForm
      initial={initial}
      save={useSetTaskReminders(taskId)}
      backTo={`/tasks/${taskId}`}
    />
  );
}
