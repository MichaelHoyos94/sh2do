import { useNavigate } from 'react-router';
import { PageTitle } from '@/components/PageTitle';
import { Card } from '@/components/ui/card';
import { CancelLink } from '@/features/tasks/CancelLink';
import { PlanForm } from './PlanForm';
import { useCreatePlan } from './usePlans';

export function NewPlanPage() {
  const navigate = useNavigate();
  const create = useCreatePlan();

  return (
    <div className="space-y-6">
      <PageTitle>Nuevo plan</PageTitle>
      <Card>
        <PlanForm
          submitLabel="Crear plan"
          pending={create.isPending}
          error={create.error}
          onSubmit={(values) =>
            create.mutate(values, { onSuccess: (plan) => navigate(`/plans/${plan.id}`) })
          }
          footer={<CancelLink to="/" />}
        />
      </Card>
    </div>
  );
}
