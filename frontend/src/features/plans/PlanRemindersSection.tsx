import { Link } from 'react-router';
import { describeError } from '@/api/client';
import type { PlanState } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { ReminderList } from '@/features/reminders/ReminderList';
import { usePlanReminders } from '@/features/reminders/useReminders';

/** Aviso de un plan que ya no admite recordatorios. */
export const REMINDERS_CLOSED: Record<Exclude<PlanState, 'active'>, string> = {
  cancelled: 'El plan está cancelado: no se enviarán sus recordatorios.',
  finished: 'El plan ya empezó: no se enviarán más recordatorios.',
};

export function PlanRemindersSection({ planId, state }: { planId: number; state: PlanState }) {
  const query = usePlanReminders(planId);

  return (
    <section aria-labelledby="plan-reminders-heading" className="space-y-3">
      <h2 id="plan-reminders-heading" className="text-lg font-semibold">
        Mis recordatorios
      </h2>
      {state !== 'active' && (
        <p className="text-muted-foreground">{REMINDERS_CLOSED[state]}</p>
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
      {query.data && <ReminderList items={query.data.items} labelledBy="plan-reminders-heading" />}
      {state === 'active' && (
        <Link
          to={`/plans/${planId}/reminders`}
          className="font-semibold text-primary underline underline-offset-4"
        >
          Configurar recordatorios
        </Link>
      )}
    </section>
  );
}
