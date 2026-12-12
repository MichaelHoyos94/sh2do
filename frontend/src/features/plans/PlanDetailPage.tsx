import { Link, useParams } from 'react-router';
import { describeError } from '@/api/client';
import { PageTitle } from '@/components/PageTitle';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatInstant } from '@/features/tasks/format';
import { CancelPlanDialog } from './CancelPlanDialog';
import { Detail, Empty } from './PlanDetail';
import { formatPlanStart, STATE_LABELS, STATE_VARIANT } from './format';
import { PlanNotFound } from './PlanNotFound';
import { AttendeesSection } from './AttendeesSection';
import { ShareLinkSection } from './ShareLinkSection';
import { PlanRemindersSection } from './PlanRemindersSection';
import { isPlanNotFound, parsePlanId, useCancelPlan, usePlan } from './usePlans';

export function PlanDetailPage() {
  const id = parsePlanId(useParams().planId);
  const query = usePlan(id);
  const cancel = useCancelPlan(id ?? 0);
  const timezone = useAuth().user?.timezone;

  if (isPlanNotFound(id, query.error)) return <PlanNotFound />;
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
        Cargando plan…
      </p>
    );
  }
  const plan = query.data;
  const start = formatPlanStart(plan, timezone);

  return (
    <div className="space-y-6">
      <Card className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PageTitle className="break-words">{plan.title}</PageTitle>
          {plan.isCreator && plan.state === 'active' && (
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="outline">
                <Link to={`/plans/${plan.id}/edit`}>Editar</Link>
              </Button>
              <CancelPlanDialog onConfirm={() => cancel.mutate()} pending={cancel.isPending} />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* El estado va siempre en texto: el color es solo un refuerzo. */}
          <Badge variant={STATE_VARIANT[plan.state]}>{STATE_LABELS[plan.state]}</Badge>
          {!plan.isCreator && (
            <p className="text-sm font-semibold">
              {plan.state === 'active' ? 'Vas a este plan.' : 'Confirmaste tu asistencia.'}
            </p>
          )}
        </div>
        {cancel.isSuccess && (
          // Al cancelar desaparece el botón que tenía el foco: el aviso lo recoge y lo anuncia.
          <p role="status" tabIndex={-1} ref={(el) => el?.focus()} className="font-semibold">
            El plan se canceló.
          </p>
        )}
        {cancel.isError && (
          <Alert variant="destructive" role="alert">
            {describeError(cancel.error)}
          </Alert>
        )}
        <dl className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <Detail term="Fecha y hora">
            {start.local}
            {start.original && (
              <span className="block text-sm text-muted-foreground">
                Hora original: {start.original}
              </span>
            )}
          </Detail>
          <Detail term="Zona horaria">{plan.timezone}</Detail>
          <Detail term="Ubicación">{plan.locationText ?? <Empty>Sin ubicación</Empty>}</Detail>
          <Detail term="Descripción">{plan.description ?? <Empty>Sin descripción</Empty>}</Detail>
          <Detail term="Notas">{plan.notes ?? <Empty>Sin notas</Empty>}</Detail>
          <Detail term="Creado">{formatInstant(plan.createdAt, timezone)}</Detail>
          <Detail term="Última edición">{formatInstant(plan.updatedAt, timezone)}</Detail>
          {plan.cancelledAt && (
            <Detail term="Cancelado">{formatInstant(plan.cancelledAt, timezone)}</Detail>
          )}
        </dl>
      </Card>
      <PlanRemindersSection planId={plan.id} state={plan.state} />
      {plan.isCreator && (
        <>
          <ShareLinkSection plan={plan} />
          <AttendeesSection planId={plan.id} />
        </>
      )}
    </div>
  );
}
