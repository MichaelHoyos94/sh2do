import { Link } from 'react-router';
import { PageTitle } from '@/components/PageTitle';

export function PlanNotFound() {
  return (
    <div className="space-y-4">
      <PageTitle>Este plan no existe</PageTitle>
      <p className="text-muted-foreground">
        Puede que el enlace sea incorrecto o que ya no esté disponible.
      </p>
      <Link to="/plans/new" className="font-semibold text-primary underline underline-offset-4">
        Crear un plan
      </Link>
    </div>
  );
}
