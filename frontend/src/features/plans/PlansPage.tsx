import { useId } from 'react';
import { Link, useSearchParams } from 'react-router';
import { describeError } from '@/api/client';
import type { MyPlansRole } from '@/api/types';
import { PageTitle } from '@/components/PageTitle';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthProvider';
import { cn } from '@/lib/utils';
import { formatPlanStart } from './format';
import { useMyPlans } from './usePlans';

const ROLES: [MyPlansRole, string][] = [
  ['all', 'Todos'],
  ['created', 'Organizo'],
  ['attending', 'Voy'],
];

const EMPTY: Record<MyPlansRole, string> = {
  all: 'No tienes planes próximos.',
  created: 'No organizas planes próximos.',
  attending: 'No vas a planes de otras personas.',
};

export function PlansPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('role');
  const role = ROLES.find(([value]) => value === requested)?.[0] ?? 'all';
  const query = useMyPlans(role);
  const timezone = useAuth().user?.timezone;
  const titleId = useId();
  const plans = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Mis planes</PageTitle>
        <Button asChild>
          <Link to="/plans/new">Nuevo plan</Link>
        </Button>
      </div>

      <div role="group" aria-labelledby={titleId} className="flex flex-wrap items-center gap-2">
        <span id={titleId} className="w-full text-sm font-medium text-muted-foreground sm:w-auto">
          Mostrar
        </span>
        {ROLES.map(([value, label]) => {
          const active = value === role;
          return (
            <Button
              key={value}
              type="button"
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              className={cn(active && 'ring-2 ring-primary ring-offset-2')}
              onClick={() => setParams(value === 'all' ? {} : { role: value })}
            >
              {active && <span aria-hidden="true">✓</span>}
              {label}
            </Button>
          );
        })}
      </div>

      {query.isPending && (
        <p role="status" className="text-muted-foreground">
          Cargando planes…
        </p>
      )}
      {query.isError && (
        <Alert variant="destructive" role="alert">
          {describeError(query.error)}
        </Alert>
      )}

      {query.isSuccess && plans.length === 0 && (
        <div className="space-y-3 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-lg font-semibold">{EMPTY[role]}</p>
          {role === 'all' && (
            <Link
              to="/plans/new"
              className="font-semibold text-primary underline underline-offset-4"
            >
              Crea un plan
            </Link>
          )}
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
                <Badge variant={plan.isCreator ? 'info' : 'neutral'}>
                  {plan.isCreator ? 'Organizas' : 'Vas'}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}

      {query.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          // aria-disabled y no disabled: así el botón conserva el foco mientras carga (WCAG 2.4.3).
          aria-disabled={query.isFetchingNextPage}
          onClick={() => {
            if (!query.isFetchingNextPage) void query.fetchNextPage();
          }}
        >
          Ver más
        </Button>
      )}
    </div>
  );
}
