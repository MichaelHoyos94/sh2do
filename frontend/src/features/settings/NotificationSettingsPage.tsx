import { PageTitle } from '@/components/PageTitle';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { usePreferences, useUpdatePreferences } from './usePreferences';

export function NotificationSettingsPage() {
  const query = usePreferences();
  const update = useUpdatePreferences();

  return (
    <div className="space-y-6">
      <PageTitle>Notificaciones</PageTitle>

      {query.isPending && (
        <p role="status" className="text-muted-foreground">
          Cargando…
        </p>
      )}

      {query.isError && (
        <div className="space-y-3">
          <Alert variant="destructive" role="alert">
            No se pudieron cargar tus preferencias.
          </Alert>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Reintentar
          </Button>
        </div>
      )}

      {query.data && (
        <Card className="space-y-4">
          <h2 className="text-lg font-semibold">Correo</h2>
          <div className="flex items-start gap-4">
            <Switch
              id="email-reminders"
              aria-describedby="email-reminders-help"
              checked={query.data.emailRemindersEnabled}
              // `aria-disabled` y no `disabled`: un botón deshabilitado pierde el foco del teclado.
              aria-disabled={update.isPending}
              onCheckedChange={(checked) => {
                if (!update.isPending) update.mutate({ emailRemindersEnabled: checked });
              }}
            />
            <div className="min-w-0 flex-1 space-y-1 pt-2.5">
              <Label htmlFor="email-reminders">Recibir recordatorios por correo</Label>
              <p id="email-reminders-help" className="text-sm text-muted-foreground">
                Aunque lo desactives, verás tus recordatorios en Sh2do y te seguirán llegando por
                correo los avisos importantes de tus planes (cambios y cancelaciones).
              </p>
            </div>
          </div>
          <p aria-live="polite" className="text-sm font-medium text-success">
            {update.isSuccess ? 'Preferencia guardada.' : ''}
          </p>
          {update.isError && (
            <Alert variant="destructive" role="alert">
              No se pudo guardar tu preferencia. Inténtalo de nuevo.
            </Alert>
          )}
        </Card>
      )}
    </div>
  );
}
