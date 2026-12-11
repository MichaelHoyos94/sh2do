import { Link, useNavigate, useParams } from 'react-router';
import { describeError } from '@/api/client';
import { PageTitle } from '@/components/PageTitle';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { CancelLink } from '@/features/tasks/CancelLink';
import { CLOSED_MESSAGES } from './format';
import { PlanForm } from './PlanForm';
import { PlanNotFound } from './PlanNotFound';
import { diffPlan } from './planValues';
import { isPlanNotFound, parsePlanId, usePlan, useUpdatePlan } from './usePlans';

export function EditPlanPage() {
  const id = parsePlanId(useParams().planId);
  const navigate = useNavigate();
  const query = usePlan(id);
  const update = useUpdatePlan(id ?? 0);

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
  if (!plan.isCreator) return <PlanNotFound />;

  // También cubre el 409 al guardar: el plan se vuelve a pedir y deja de estar activo.
  if (plan.state !== 'active') {
    return (
      <div className="space-y-4">
        <PageTitle>Editar plan</PageTitle>
        <Alert variant="destructive" role="alert">
          {CLOSED_MESSAGES[plan.state]}
        </Alert>
        <Link
          to={`/plans/${plan.id}`}
          className="font-semibold text-primary underline underline-offset-4"
        >
          Volver al plan
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageTitle>Editar plan</PageTitle>
      <Card>
        <PlanForm
          initial={plan}
          submitLabel="Guardar cambios"
          pending={update.isPending}
          error={update.error}
          onSubmit={(values) =>
            update.mutate(diffPlan(plan, values), {
              onSuccess: () => navigate(`/plans/${plan.id}`),
            })
          }
          footer={<CancelLink to={`/plans/${plan.id}`} />}
        />
      </Card>
    </div>
  );
}
