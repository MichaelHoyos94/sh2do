import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { describeError } from '@/api/client';
import type { Reminder } from '@/api/types';
import { PageTitle } from '@/components/PageTitle';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { FormField } from '@/features/auth/FormField';
import { splitError, useFocusFirstError, type FieldErrors } from '@/features/auth/formErrors';
import { CancelLink } from '@/features/tasks/CancelLink';
import { TaskNotFound } from '@/features/tasks/TaskNotFound';
import { isTaskNotFound, parseTaskId, useTask } from '@/features/tasks/useTasks';
import {
  fromMinutes,
  MAX_MINUTES,
  MAX_REMINDERS,
  PRESETS,
  toMinutes,
  UNIT_LABELS,
  type Unit,
} from './anticipation';
import { isScheduled, NotScheduledNotice, type ReminderTask } from './TaskRemindersSection';
import { useSetTaskReminders, useTaskReminders } from './useReminders';

type Row = { key: number; choice: string; amount: string; unit: Unit };

const CUSTOM = 'custom';
const UNITS = Object.keys(UNIT_LABELS) as Unit[];
const RANGE_ERROR = 'La anticipación debe estar entre 0 minutos y 30 días.';

/** Una anticipación guardada que coincide con una predefinida se muestra como tal (R-16). */
function toRow(key: number, minutes: number): Row {
  if (PRESETS.some((preset) => preset.minutes === minutes)) {
    return { key, choice: String(minutes), amount: '', unit: 'hours' };
  }
  const { amount, unit } = fromMinutes(minutes);
  return { key, choice: CUSTOM, amount: String(amount), unit };
}

/** Los minutos de la fila, o el mensaje de error si la cantidad no sirve (el servidor decide en último término). */
function rowMinutes(row: Row): number | string {
  if (row.choice !== CUSTOM) return Number(row.choice);
  if (!/^\d+$/.test(row.amount.trim())) return 'Indica una anticipación válida.';
  const minutes = toMinutes(Number(row.amount), row.unit);
  return minutes > MAX_MINUTES ? RANGE_ERROR : minutes;
}

/** El campo que se marca y recibe el foco ante un error de la fila. */
const targetId = (row: Row) => `reminder-${row.key}-${row.choice === CUSTOM ? 'amount' : 'choice'}`;

export function TaskRemindersPage() {
  const id = parseTaskId(useParams().taskId);
  const query = useTask(id);

  if (isTaskNotFound(id, query.error)) return <TaskNotFound />;
  if (query.isError) {
    return (
      <Alert variant="destructive" role="alert">
        {describeError(query.error)}
      </Alert>
    );
  }
  if (!query.data) {
    return (
      <p role="status" className="text-muted-foreground">
        Cargando pendiente…
      </p>
    );
  }
  const task = query.data;

  return (
    <div className="space-y-6">
      <PageTitle>Recordatorios</PageTitle>
      <Card className="space-y-5">
        <p className="break-words font-semibold">{task.title}</p>
        {isScheduled(task) ? (
          <RemindersEditor task={task} />
        ) : (
          <NotScheduledNotice taskId={task.id} />
        )}
      </Card>
    </div>
  );
}

function RemindersEditor({ task }: { task: ReminderTask }) {
  const query = useTaskReminders(task.id);

  if (query.isError) {
    return (
      <Alert variant="destructive" role="alert">
        {describeError(query.error)}
      </Alert>
    );
  }
  if (!query.data) {
    return (
      <p role="status" className="text-muted-foreground">
        Cargando recordatorios…
      </p>
    );
  }
  return (
    <>
      {task.status === 'completed' && (
        <p className="text-muted-foreground">
          El pendiente está completado: no se enviarán sus recordatorios.
        </p>
      )}
      <RemindersForm taskId={task.id} initial={query.data.items} />
    </>
  );
}

function RemindersForm({ taskId, initial }: { taskId: number; initial: Reminder[] }) {
  const navigate = useNavigate();
  const save = useSetTaskReminders(taskId);
  const [rows, setRows] = useState<Row[]>(() =>
    initial.map(({ minutesBefore }, index) => toRow(index, minutesBefore)),
  );
  const [clientErrors, setClientErrors] = useState<FieldErrors>({});
  const nextKey = useRef(rows.length);
  const addRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<number | 'add' | null>(null);

  // Los 422 llegan por posición (`reminders.{i}.minutesBefore`): al cambiar las filas dejan de aplicar.
  const server = useMemo(
    () =>
      save.error
        ? splitError(save.error, [
            'reminders',
            ...rows.map((_, index) => `reminders.${index}.minutesBefore`),
          ])
        : null,
    [save.error, rows],
  );
  const order = useMemo(() => rows.map(targetId), [rows]);
  const errors = useMemo<FieldErrors>(() => {
    if (Object.keys(clientErrors).length > 0) return clientErrors;
    const byRow: FieldErrors = {};
    rows.forEach((row, index) => {
      const message = server?.fields[`reminders.${index}.minutesBefore`];
      if (message) byRow[targetId(row)] = message;
    });
    return byRow;
  }, [clientErrors, server, rows]);
  useFocusFirstError(errors, order);

  useEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target === 'add') addRef.current?.focus();
    else if (target !== null) document.getElementById(`reminder-${target}-choice`)?.focus();
  }, [rows]);

  function change(next: Row[]) {
    setRows(next);
    setClientErrors({});
    save.reset();
  }
  const update = (key: number, patch: Partial<Row>) =>
    change(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  function add() {
    // Una predefinida libre: con menos de 3 filas siempre queda alguna.
    const free = PRESETS.find((p) => !rows.some((row) => row.choice === String(p.minutes)));
    const key = nextKey.current++;
    pendingFocus.current = key;
    change([...rows, toRow(key, free?.minutes ?? PRESETS[0].minutes)]);
  }

  function remove(key: number) {
    pendingFocus.current = 'add';
    change(rows.filter((row) => row.key !== key));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid: FieldErrors = {};
    const reminders: { minutesBefore: number }[] = [];
    for (const row of rows) {
      const minutes = rowMinutes(row);
      if (typeof minutes === 'string') invalid[targetId(row)] = minutes;
      else reminders.push({ minutesBefore: minutes });
    }
    setClientErrors(invalid);
    if (Object.keys(invalid).length > 0) return save.reset();
    save.mutate({ reminders }, { onSuccess: () => navigate(`/tasks/${taskId}`) });
  }

  const full = rows.length >= MAX_REMINDERS;

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {server?.form && (
        <Alert variant="destructive" role="alert">
          {server.form}
        </Alert>
      )}
      {server?.fields.reminders && (
        <Alert variant="destructive" role="alert">
          {server.fields.reminders}
        </Alert>
      )}
      {rows.length === 0 && <p className="text-muted-foreground">Sin recordatorios</p>}
      {rows.map((row, index) => (
        <ReminderRow
          key={row.key}
          row={row}
          number={index + 1}
          error={errors[targetId(row)]}
          onChange={(patch) => update(row.key, patch)}
          onRemove={() => remove(row.key)}
        />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button ref={addRef} type="button" variant="outline" disabled={full} onClick={add}>
          Añadir recordatorio
        </Button>
        {full && (
          <p className="text-sm text-muted-foreground">Máximo {MAX_REMINDERS} recordatorios</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
        <CancelLink to={`/tasks/${taskId}`} />
      </div>
    </form>
  );
}

type RowProps = {
  row: Row;
  number: number;
  error?: string;
  onChange: (patch: Partial<Row>) => void;
  onRemove: () => void;
};

function ReminderRow({ row, number, error, onChange, onRemove }: RowProps) {
  const prefix = `reminder-${row.key}`;
  const invalid = error ? { 'aria-invalid': true, 'aria-describedby': `${prefix}-error` } : {};
  const custom = row.choice === CUSTOM;

  return (
    <fieldset className="space-y-4 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-medium">Recordatorio {number}</legend>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${prefix}-choice`}>Anticipación</Label>
          <Select
            id={`${prefix}-choice`}
            value={row.choice}
            onChange={(e) => onChange({ choice: e.target.value })}
            {...(custom ? {} : invalid)}
          >
            {PRESETS.map(({ minutes, label }) => (
              <option key={minutes} value={minutes}>
                {label}
              </option>
            ))}
            <option value={CUSTOM}>Personalizada</option>
          </Select>
        </div>
        {custom && (
          <>
            <FormField
              id={`${prefix}-amount`}
              label="Cantidad"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={row.amount}
              onChange={(e) => onChange({ amount: e.target.value })}
              {...invalid}
            />
            <div className="space-y-1.5">
              <Label htmlFor={`${prefix}-unit`}>Unidad</Label>
              <Select
                id={`${prefix}-unit`}
                value={row.unit}
                onChange={(e) => onChange({ unit: e.target.value as Unit })}
              >
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {UNIT_LABELS[unit]}
                  </option>
                ))}
              </Select>
            </div>
          </>
        )}
      </div>
      {error && (
        <p id={`${prefix}-error`} role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        aria-label={`Quitar recordatorio ${number}`}
        onClick={onRemove}
      >
        Quitar
      </Button>
    </fieldset>
  );
}
