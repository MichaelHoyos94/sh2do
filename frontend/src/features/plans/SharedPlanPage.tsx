import { Link, useParams } from 'react-router';
import { ApiError, describeError } from '@/api/client';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthProvider';
import { AuthShell } from '@/features/auth/AuthShell';
import { withRedirect } from '@/lib/redirect';
import { Detail, Empty } from './PlanDetail';
import { formatPlanStart, STATE_LABELS, STATE_VARIANT } from './format';
import { RsvpSection } from './RsvpSection';
import { SharedPlanUnavailable } from './SharedPlanUnavailable';
import { useSharedPlan } from './usePlans';

/** Página pública: funciona con o sin sesión. Sin sesión solo hay datos básicos; con sesión, también el detalle. */
export function SharedPlanPage() {
  const token = useParams().token ?? '';
  const { status, user } = useAuth();
  const query = useSharedPlan(token);
  const plan = query.data;

  if (query.error instanceof ApiError && query.error.status === 404) return <SharedPlanUnavailable />;
  if (!plan) {
    return (
      <AuthShell title="Plan compartido">
        {query.isError ? (
          <Alert variant="destructive" role="alert">
            {describeError(query.error)}
          </Alert>
        ) : (
          <p role="status" className="text-muted-foreground">
            Cargando plan…
          </p>
        )}
      </AuthShell>
    );
  }

  // Sin sesión se usa la zona del navegador; con sesión, la del perfil (constitución §8, D-06).
  const start = formatPlanStart(
    plan,
    user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  );

  return (
    <AuthShell title={plan.title}>
      <div>
        {/* El estado va siempre en texto: el color es solo un refuerzo. */}
        <Badge variant={STATE_VARIANT[plan.state]}>{STATE_LABELS[plan.state]}</Badge>
      </div>
      <dl className="grid gap-y-1 [&>dd:not(:last-child)]:mb-3">
        <Detail term="Fecha y hora">
          {start.local}
          {start.original && (
            <span className="block text-sm text-muted-foreground">
              Hora original: {start.original}
            </span>
          )}
        </Detail>
        <Detail term="Ubicación">{plan.locationText ?? <Empty>Sin ubicación</Empty>}</Detail>
        {plan.details && (
          <>
            <Detail term="Descripción">
              {plan.details.description ?? <Empty>Sin descripción</Empty>}
            </Detail>
            <Detail term="Notas">{plan.details.notes ?? <Empty>Sin notas</Empty>}</Detail>
          </>
        )}
      </dl>
      {!plan.details && (
        <p className="text-sm text-muted-foreground">
          Inicia sesión para ver la descripción y las notas.
        </p>
      )}
      {plan.state === 'active' && status === 'anonymous' && (
        <div className="space-y-3">
          <p>Para confirmar tu asistencia, inicia sesión o crea una cuenta.</p>
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link to={withRedirect('/login', `/p/${token}`)}>Iniciar sesión</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to={withRedirect('/register', `/p/${token}`)}>Crear cuenta</Link>
            </Button>
          </div>
        </div>
      )}
      {plan.state === 'active' && user && !user.emailVerified && (
        <Alert variant="warning">Verifica tu correo para poder confirmar tu asistencia.</Alert>
      )}
      {user?.emailVerified && <RsvpSection token={token} state={plan.state} />}
      {user && (
        <Link to="/" className="font-semibold text-primary underline underline-offset-4">
          Ir a Sh2do
        </Link>
      )}
    </AuthShell>
  );
}
