import { useCallback } from 'react';
import { Link, useParams } from 'react-router';
import { describeError } from '@/api/client';
import { PageTitle } from '@/components/PageTitle';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { RemindersForm } from '@/features/reminders/RemindersForm';
import { usePlanReminders, useSetPlanReminders } from '@/features/reminders/useReminders';
import { PlanNotFound } from './PlanNotFound';
import { REMINDERS_CLOSED } from './PlanRemindersSection';
import { isPlanNotFound, parsePlanId, usePlan } from './usePlans';

export function PlanRemindersPage() {
  const id = parsePlanId(useParams().planId);
  const query = usePlan(id);
  const reminders = usePlanReminders(id);
  const save = useSetPlanReminders(id ?? 0);
  // Ref estable: el foco pasa al aviso una sola vez, no en cada render.
  const focusOnMount = useCallback((el: HTMLElement | null) => el?.focus(), []);

  if (isPlanNotFound(id, query.error)) return <PlanNotFound />;
  const error = query.error ?? reminders.error;
  if (error) {
    return (
      <Alert variant="destructive" role="alert">
        {describeError(error)}
      </Alert>
    );
  }
  if (!query.data || !reminders.data) {
    return (
      <p role="status" className="text-muted-foreground">
        Cargando recordatorios…
      </p>
    );
  }
  const plan = query.data;
  const back = `/plans/${plan.id}`;

  return (
    <div className="space-y-6">
      <PageTitle className="break-words">{`Recordatorios de ${plan.title}`}</PageTitle>
      {plan.state === 'active' ? (
        <Card className="space-y-5">
          <RemindersForm initial={reminders.data.items} save={save} backTo={back} />
        </Card>
      ) : (
        // También cubre el 409 al guardar: el plan se vuelve a pedir y deja de estar activo. En una carga normal
        // el aviso es informativo; tras el 409 el formulario (y el foco) desaparecen, así que el aviso recoge el
        // foco y se anuncia (QA m7).
        <div className="space-y-4">
          <Alert
            role={save.isError ? 'alert' : undefined}
            tabIndex={save.isError ? -1 : undefined}
            ref={save.isError ? focusOnMount : undefined}
          >
            {REMINDERS_CLOSED[plan.state]}
          </Alert>
          <Link to={back} className="font-semibold text-primary underline underline-offset-4">
            Volver al plan
          </Link>
        </div>
      )}
    </div>
  );
}
