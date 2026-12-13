import { Link } from 'react-router';
import { describeError } from '@/api/client';
import { LoadMoreButton } from '@/components/LoadMoreButton';
import { PageTitle } from '@/components/PageTitle';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatPlanStart, STATE_LABELS, STATE_VARIANT } from './format';
import { usePlanHistory } from './usePlans';

export function PlanHistoryPage() {
  const query = usePlanHistory();
  const timezone = useAuth().user?.timezone;
  const plans = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <PageTitle>Historial de planes</PageTitle>
        <Link to="/plans" className="font-semibold text-primary underline underline-offset-4">
          Volver a Mis planes
        </Link>
      </div>

      {query.isPending && (
        <p role="status" className="text-muted-foreground">
          Cargando historial…
        </p>
      )}
      {query.isError && (
        <Alert variant="destructive" role="alert">
          {describeError(query.error)}
        </Alert>
      )}

      {query.isSuccess && plans.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-lg font-semibold">Aún no tienes planes en el historial.</p>
        </div>
      )}

      {plans.length > 0 && (
        <ul className="space-y-3">
          {plans.map((plan) => (
            <li key={plan.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <Link
                to={`/plans/${plan.id}`}
                className="break-words text-lg font-semibold text-primary underline-offset-4 hover:underline"
              >
                {plan.title}
              </Link>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">
                  {formatPlanStart(plan, timezone).local}
                </span>
                {plan.locationText && (
                  <span className="break-words text-muted-foreground">· {plan.locationText}</span>
                )}
                <Badge variant={STATE_VARIANT[plan.state]}>{STATE_LABELS[plan.state]}</Badge>
                <Badge variant={plan.isCreator ? 'info' : 'neutral'}>
                  {plan.isCreator ? 'Organizaste' : 'Confirmaste'}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}

      <LoadMoreButton query={query} />
    </div>
  );
}
