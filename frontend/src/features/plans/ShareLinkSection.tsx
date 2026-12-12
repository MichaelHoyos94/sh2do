import { useCallback, useState } from 'react';
import { describeError } from '@/api/client';
import type { Plan } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatInstant } from '@/features/tasks/format';
import { ShareLinkDialog } from './ShareLinkDialog';
import {
  useCreateShareLink,
  useRegenerateShareLink,
  useRevokeShareLink,
  useShareLink,
} from './usePlans';

export function ShareLinkSection({ plan }: { plan: Plan }) {
  const query = useShareLink(plan.id);
  const create = useCreateShareLink(plan.id);
  const regenerate = useRegenerateShareLink(plan.id);
  const revoke = useRevokeShareLink(plan.id);
  const timezone = useAuth().user?.timezone;
  // El resultado del copiado va atado a su URL: al regenerar o revocar no se arrastra a otra (QA M1).
  const [copied, setCopied] = useState<{ url: string; ok: boolean } | null>(null);

  const copy = async (url: string) => {
    // Se limpia antes para que un segundo copiado vuelva a anunciarse.
    setCopied(null);
    try {
      await navigator.clipboard.writeText(url);
      setCopied({ url, ok: true });
    } catch {
      setCopied({ url, ok: false });
    }
  };

  // La URL de la última generación; al regenerar se descarta la de "crear".
  const issued = regenerate.data ?? create.data;

  const actions = (
    <div className="flex flex-wrap gap-3">
      {plan.state === 'active' && (
        <ShareLinkDialog
          trigger="Generar enlace nuevo"
          title="¿Generar un enlace nuevo?"
          description="El enlace actual dejará de funcionar de inmediato y se creará otro. Quienes ya respondieron conservan su respuesta y el acceso desde Mis planes."
          confirm="Sí, generar nuevo"
          pending={regenerate.isPending}
          failed={regenerate.isError}
          onConfirm={() => regenerate.mutate(undefined, { onSuccess: () => create.reset() })}
        />
      )}
      <ShareLinkDialog
        trigger="Revocar enlace"
        title="¿Revocar el enlace?"
        description="El enlace actual dejará de funcionar de inmediato. Quienes ya respondieron conservan su respuesta y el acceso desde Mis planes."
        confirm="Sí, revocar"
        pending={revoke.isPending}
        failed={revoke.isError}
        onConfirm={() =>
          revoke.mutate(undefined, {
            onSuccess: () => {
              create.reset();
              regenerate.reset();
            },
          })
        }
      />
    </div>
  );

  let body;
  if (issued) {
    // La URL solo existe aquí, en la respuesta de esta visita: el servidor no la guarda.
    const { url } = issued;
    const copiedOk = copied?.url === url ? copied.ok : null;
    body = (
      <>
        <p className="font-semibold">
          Copia el enlace ahora: por seguridad no se volverá a mostrar.
        </p>
        <div className="space-y-2">
          <Label htmlFor="share-link-url">Enlace para compartir</Label>
          {/* El botón "Obtener enlace" desaparece: el foco pasa al campo, que queda seleccionado.
              `key` lo vuelve a montar con cada URL nueva, para enfocarla y seleccionarla también al regenerar (QA m2). */}
          <Input
            key={url}
            id="share-link-url"
            readOnly
            autoFocus
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={() => void copy(url)}>
            Copiar enlace
          </Button>
          {/* La región viva existe antes del mensaje para que los lectores de pantalla lo anuncien. */}
          <p role="status" className="font-semibold">
            {copiedOk === true ? 'Enlace copiado.' : ''}
          </p>
        </div>
        {copiedOk === false && (
          <Alert variant="destructive" role="alert">
            No se pudo copiar. Selecciona el enlace y cópialo a mano.
          </Alert>
        )}
        {actions}
      </>
    );
  } else if (query.isError) {
    body = (
      <Alert variant="destructive" role="alert">
        {describeError(query.error)}
      </Alert>
    );
  } else if (!query.data) {
    body = (
      <p role="status" className="text-muted-foreground">
        Cargando enlace…
      </p>
    );
  } else if (query.data.shareLink) {
    body = (
      <>
        <p>
          Este plan ya tiene un enlace para compartir, creado el{' '}
          {formatInstant(query.data.shareLink.createdAt, timezone)}. Por seguridad, la URL solo se
          muestra al generarla.
        </p>
        {actions}
      </>
    );
  } else if (plan.state === 'active') {
    body = (
      <>
        <p>Genera un enlace para que tus amigos vean el plan.</p>
        <Button type="button" disabled={create.isPending} onClick={() => create.mutate()}>
          Obtener enlace
        </Button>
      </>
    );
  } else {
    body = <p>Un plan cancelado o finalizado no se puede compartir.</p>;
  }

  // Ref estable: el foco pasa al aviso una sola vez, no en cada render.
  const focusOnMount = useCallback((el: HTMLElement | null) => el?.focus(), []);
  const revoked = revoke.isSuccess && !issued;

  return (
    <section aria-labelledby="share-heading">
      <Card className="space-y-4">
        <h2 id="share-heading" className="text-lg font-semibold">
          Compartir
        </h2>
        {revoked && (
          <p role="status" tabIndex={-1} ref={focusOnMount} className="font-semibold">
            Enlace revocado: ya no funciona.
          </p>
        )}
        {body}
        {[create, regenerate, revoke].map(
          (m, i) =>
            m.isError && (
              <Alert key={i} variant="destructive" role="alert">
                {describeError(m.error)}
              </Alert>
            ),
        )}
      </Card>
    </section>
  );
}
