import { describeError } from '@/api/client';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatInstant } from '@/features/tasks/format';
import { useParticipants } from './usePlans';

const GROUPS = [
  { response: 'going', title: 'Van', empty: 'Nadie ha respondido que va.' },
  { response: 'not_going', title: 'No van', empty: 'Nadie ha respondido que no va.' },
] as const;

function Group({ planId, response, title, empty }: { planId: number } & (typeof GROUPS)[number]) {
  const query = useParticipants(planId, response);
  const timezone = useAuth().user?.timezone;
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section aria-labelledby={`attendees-${response}`} className="space-y-2">
      <h3 id={`attendees-${response}`} className="font-semibold">
        {title}
      </h3>
      {query.isError ? (
        <Alert variant="destructive" role="alert">
          {describeError(query.error)}
        </Alert>
      ) : !query.data ? (
        <p role="status" className="text-muted-foreground">
          Cargando respuestas…
        </p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y">
          {items.map((p, i) => (
            <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
              <span className="break-words">
                {p.displayName ?? 'Sin nombre'}
                {p.isCreator && <span className="text-sm text-muted-foreground"> · organizas</span>}
              </span>
              <span className="text-sm text-muted-foreground">
                {formatInstant(p.respondedAt, timezone)}
              </span>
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
    </section>
  );
}

/** Solo el creador la ve: las respuestas de su plan, sin correos. */
export function AttendeesSection({ planId }: { planId: number }) {
  // Los totales son los del plan completo; basta la primera página de cualquier lista.
  const counts = useParticipants(planId, 'going').data?.pages[0].counts;

  return (
    <section aria-labelledby="attendees-heading">
      <Card className="space-y-4">
        <h2 id="attendees-heading" className="text-lg font-semibold">
          Respuestas
        </h2>
        {counts && (
          <p>
            {counts.going} {counts.going === 1 ? 'va' : 'van'} · {counts.notGoing}{' '}
            {counts.notGoing === 1 ? 'no va' : 'no van'}
          </p>
        )}
        {GROUPS.map((group) => (
          <Group key={group.response} planId={planId} {...group} />
        ))}
      </Card>
    </section>
  );
}
