import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '@/api/client';
import type { Plan } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ErrorSummary } from '@/features/auth/ErrorSummary';
import { FormField } from '@/features/auth/FormField';
import { splitError, useFocusFirstError, type FieldErrors } from '@/features/auth/formErrors';
import { LOCATION_MAX, TEXT_MAX, TITLE_MAX, type PlanValues } from './planValues';

const LABELS = {
  title: 'Título',
  startDate: 'Fecha',
  startTime: 'Hora',
  locationText: 'Ubicación',
  description: 'Descripción',
  notes: 'Notas',
};
const FIELDS = Object.keys(LABELS);
const ZONE_HINT_ID = 'plan-timezone-hint';

type Props = {
  /** Plan que se edita: sus fecha y hora están en la zona del plan, que se le indica a quien edita. */
  initial?: Plan;
  submitLabel: string;
  pending: boolean;
  /** Error de la última petición de guardado (los 422 se reparten por campo). */
  error: unknown;
  onSubmit: (values: PlanValues) => void;
  footer?: ReactNode;
};

/** Formulario compartido por crear y editar. La validación es solo de experiencia: la que vale es la del servidor. */
export function PlanForm({ initial, submitLabel, pending, error, onSubmit, footer }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [date, setDate] = useState(initial?.startDate ?? '');
  const [time, setTime] = useState(initial?.startTime ?? '');
  const [location, setLocation] = useState(initial?.locationText ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [clientErrors, setClientErrors] = useState<FieldErrors>({});

  const server = useMemo(() => (error ? splitError(error, FIELDS) : null), [error]);
  const clientFailed = Object.keys(clientErrors).length > 0;
  // Si el cliente rechaza el envío, el error del servidor anterior ya no aplica.
  const errors = useMemo<FieldErrors>(
    () => (clientFailed ? clientErrors : (server?.fields ?? {})),
    [clientFailed, clientErrors, server],
  );
  const unverified = error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED';
  const formError = clientFailed
    ? null
    : unverified
      ? 'Verifica tu correo para crear planes.'
      : (server?.form ?? null);
  useFocusFirstError(errors, FIELDS);
  // En edición, Fecha y Hora anuncian también la zona del plan (un párrafo compartido por ambos campos).
  const describedBy = (id: string, fieldError?: string) =>
    [fieldError && `${id}-error`, initial && ZONE_HINT_ID].filter(Boolean).join(' ') || undefined;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: FieldErrors = {};
    const elements = event.currentTarget.elements;
    // Una fecha u hora incompleta deja el campo con value '' (badInput): se distingue de "vacío".
    const incomplete = (name: string) =>
      (elements.namedItem(name) as HTMLInputElement).validity.badInput;
    const cleanTitle = title.trim();
    if (!cleanTitle) next.title = 'El título es obligatorio.';
    else if (cleanTitle.length > TITLE_MAX)
      next.title = `El título no puede pasar de ${TITLE_MAX} caracteres.`;
    if (incomplete('startDate')) next.startDate = 'Escribe una fecha válida.';
    else if (!date) next.startDate = 'La fecha es obligatoria.';
    if (incomplete('startTime')) next.startTime = 'Escribe una hora válida.';
    else if (!time) next.startTime = 'La hora es obligatoria.';
    if (location.trim().length > LOCATION_MAX)
      next.locationText = `La ubicación no puede pasar de ${LOCATION_MAX} caracteres.`;
    if (description.trim().length > TEXT_MAX)
      next.description = `La descripción no puede pasar de ${TEXT_MAX} caracteres.`;
    if (notes.trim().length > TEXT_MAX)
      next.notes = `Las notas no pueden pasar de ${TEXT_MAX} caracteres.`;
    setClientErrors(next);
    if (Object.keys(next).length > 0) return;
    onSubmit({
      title: cleanTitle,
      startDate: date,
      startTime: time,
      locationText: location.trim() || null,
      description: description.trim() || null,
      notes: notes.trim() || null,
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {/* El resumen y el error general se anuncian con role="alert" al aparecer. */}
      <ErrorSummary errors={errors} labels={LABELS} />
      {formError && (
        <Alert variant="destructive" role="alert">
          {formError}
        </Alert>
      )}
      <FormField
        id="title"
        label="Título"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        required
        autoComplete="off"
        error={errors.title}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          id="startDate"
          label="Fecha"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
          error={errors.startDate}
          aria-describedby={describedBy('startDate', errors.startDate)}
        />
        <FormField
          id="startTime"
          label="Hora"
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          required
          error={errors.startTime}
          aria-describedby={describedBy('startTime', errors.startTime)}
        />
        {initial && (
          <p id={ZONE_HINT_ID} className="text-sm text-muted-foreground sm:col-span-2">
            La fecha y la hora están en la zona horaria del plan: {initial.timezone}.
          </p>
        )}
      </div>
      <FormField
        id="locationText"
        label="Ubicación (opcional)"
        value={location}
        onChange={(e) => setLocation(e.target.value)}
        autoComplete="off"
        error={errors.locationText}
      />
      <TextField
        id="description"
        label="Descripción (opcional)"
        value={description}
        onChange={setDescription}
        error={errors.description}
      />
      <TextField
        id="notes"
        label="Notas (opcional)"
        value={notes}
        onChange={setNotes}
        error={errors.notes}
      />
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={pending}>
          {pending ? 'Guardando…' : submitLabel}
        </Button>
        {footer}
      </div>
    </form>
  );
}

type TextFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
};

function TextField({ id, label, value, onChange, error }: TextFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        name={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
