import { describeError } from '@/api/client';
import type { PlanState, RsvpResponse } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useMyRsvp, useRespond } from './usePlans';

const LABELS: Record<RsvpResponse, string> = { going: 'Voy', not_going: 'No voy' };
const NOT_GOING_HINT_ID = 'rsvp-not-going-hint';

/** Respuesta del usuario con sesión y correo verificado a un plan, desde su enlace. */
export function RsvpSection({ token, state }: { token: string; state: PlanState }) {
  const query = useMyRsvp(token);
  const respond = useRespond(token);
  const rsvp = query.data;

  if (query.isError) {
    return (
      <Alert variant="destructive" role="alert">
        {describeError(query.error)}
      </Alert>
    );
  }
  if (!rsvp) {
    return (
      <p role="status" className="text-muted-foreground">
        Cargando tu respuesta…
      </p>
    );
  }
  if (rsvp.isCreator) return <p className="font-semibold">Organizas este plan.</p>;

  const error = respond.isError && (
    <Alert variant="destructive" role="alert">
      {describeError(respond.error)}
    </Alert>
  );

  if (state !== 'active') {
    return (
      <>
        <p>{rsvp.response ? `Tu respuesta: ${LABELS[rsvp.response]}` : 'No respondiste.'}</p>
        {error}
      </>
    );
  }

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Tu respuesta" className="flex flex-wrap gap-3">
        {(['going', 'not_going'] as const).map((value) => (
          <Button
            key={value}
            type="button"
            variant={rsvp.response === value ? 'default' : 'outline'}
            aria-pressed={rsvp.response === value}
            // aria-disabled y no disabled: un botón deshabilitado pierde el foco y quien usa teclado se desorienta.
            aria-disabled={respond.isPending}
            aria-describedby={
              value === 'not_going' && rsvp.response === 'not_going' ? NOT_GOING_HINT_ID : undefined
            }
            onClick={() => {
              if (!respond.isPending) respond.mutate(value);
            }}
          >
            {LABELS[value]}
          </Button>
        ))}
      </div>
      {/* La región viva existe antes del mensaje para que los lectores de pantalla lo anuncien. */}
      <p role="status" className="font-semibold">
        {respond.isSuccess && `Respuesta guardada: ${LABELS[respond.data.response!]}.`}
      </p>
      {/* Con «No voy» vigente, también al volver a la página (D-09); enlazado al botón para que se anuncie. */}
      {rsvp.response === 'not_going' && (
        <p id={NOT_GOING_HINT_ID} className="text-sm text-muted-foreground">
          No irás. Puedes cambiar a «Voy» mientras el enlace siga vigente y antes de la hora del
          plan.
        </p>
      )}
      {error}
    </div>
  );
}
