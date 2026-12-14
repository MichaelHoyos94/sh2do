import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';

/** Editar y poner recordatorios a una serie no está disponible hasta STD-14 (R-08). */
export function RecurringNotice({ taskId }: { taskId: number }) {
  return (
    <div className="space-y-4">
      <Alert variant="destructive" role="alert">
        Esta acción no está disponible para pendientes recurrentes.
      </Alert>
      <Link
        to={`/tasks/${taskId}`}
        className="font-semibold text-primary underline underline-offset-4"
      >
        Volver al pendiente
      </Link>
    </div>
  );
}
