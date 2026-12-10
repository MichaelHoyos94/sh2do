import { AuthShell } from '@/features/auth/AuthShell';

/** Enlace revocado, inexistente o mal copiado: el servidor responde lo mismo en los tres casos. */
export function SharedPlanUnavailable() {
  return (
    <AuthShell title="Este enlace no está disponible">
      <p className="text-muted-foreground">
        Puede que lo hayan revocado o que esté mal copiado.
      </p>
    </AuthShell>
  );
}
