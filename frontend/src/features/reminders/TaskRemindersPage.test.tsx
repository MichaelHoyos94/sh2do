import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  json,
  makeTask,
  mockApi,
  problem,
  renderApp,
  verifiedSession,
  type FakeRequest,
} from '@/test/utils';

const scheduled = makeTask({ scheduledDate: '2099-12-05', scheduledTime: '09:45' });
const saved = (...minutes: number[]) => ({
  items: minutes.map((minutesBefore) => ({ minutesBefore, remindAt: '2099-12-05T09:00:00.000Z' })),
});
const defaultPut = (req: FakeRequest) =>
  json(200, {
    items: (req.body!.reminders as { minutesBefore: number }[]).map(({ minutesBefore }) => ({
      minutesBefore,
      remindAt: '2099-12-05T09:00:00.000Z',
    })),
  });

function setup({
  task = scheduled,
  items = saved(),
  put = defaultPut,
}: {
  task?: typeof scheduled;
  items?: ReturnType<typeof saved>;
  put?: (req: FakeRequest) => Response;
} = {}) {
  const fetchMock = mockApi({
    'POST /auth/refresh': verifiedSession,
    'GET /tasks/7': () => json(200, task),
    'GET /tasks/7/reminders': () => json(200, items),
    'PUT /tasks/7/reminders': put,
  });
  return { fetchMock, ...renderApp('/tasks/7/reminders') };
}

const putBody = (fetchMock: ReturnType<typeof mockApi>) => {
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!;
  return JSON.parse(put[1]!.body as string);
};
const putCount = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').length;
const row = (n: number) => within(screen.getByRole('group', { name: `Recordatorio ${n}` }));

describe('TaskRemindersPage', () => {
  it('CA-01: añade filas con predefinidas distintas, guarda y vuelve al detalle', async () => {
    const { user, fetchMock, router } = setup({ items: saved(60) });

    await screen.findByRole('button', { name: 'Guardar' });
    expect(row(1).getByLabelText('Anticipación')).toHaveValue('60');

    await user.click(screen.getByRole('button', { name: 'Añadir recordatorio' }));
    // Foco en la "Anticipación" de la fila nueva, que propone una predefinida libre.
    expect(row(2).getByLabelText('Anticipación')).toHaveFocus();
    expect(row(2).getByLabelText('Anticipación')).toHaveValue('15');
    await user.selectOptions(row(2).getByLabelText('Anticipación'), '1440');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await screen.findByRole('list', { name: 'Recordatorios' });
    expect(router.state.location.pathname).toBe('/tasks/7');
    expect(putBody(fetchMock)).toEqual({
      reminders: [{ minutesBefore: 60 }, { minutesBefore: 1440 }],
    });
  });

  it('CA-02: "Personalizada" con 2 horas envía 120', async () => {
    const { user, fetchMock } = setup();

    await user.click(await screen.findByRole('button', { name: 'Añadir recordatorio' }));
    await user.selectOptions(row(1).getByLabelText('Anticipación'), 'Personalizada');
    await user.type(row(1).getByLabelText('Cantidad'), '2');
    await user.selectOptions(row(1).getByLabelText('Unidad'), 'horas');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await screen.findByRole('list', { name: 'Recordatorios' });
    expect(putBody(fetchMock)).toEqual({ reminders: [{ minutesBefore: 120 }] });
  });

  it('R-16: una anticipación guardada que no es predefinida se abre como Personalizada en su unidad exacta', async () => {
    setup({ items: saved(2880, 90) });

    await screen.findByRole('button', { name: 'Guardar' });
    expect(row(1).getByLabelText('Anticipación')).toHaveValue('custom');
    expect(row(1).getByLabelText('Cantidad')).toHaveValue(2);
    expect(row(1).getByLabelText('Unidad')).toHaveValue('days');
    expect(row(2).getByLabelText('Cantidad')).toHaveValue(90);
    expect(row(2).getByLabelText('Unidad')).toHaveValue('minutes');
  });

  it('CA-02: una cantidad vacía o fuera de rango se rechaza sin llamar a la API y deja el foco en el campo', async () => {
    const { user, fetchMock } = setup({ items: saved(2880) });
    const amount = await screen.findByLabelText('Cantidad');

    await user.clear(amount);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Indica una anticipación válida.');
    expect(amount).toHaveFocus();
    expect(amount).toHaveAccessibleDescription('Indica una anticipación válida.');

    await user.type(amount, '31');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La anticipación debe estar entre 0 minutos y 30 días.',
    );
    expect(putCount(fetchMock)).toBe(0);
  });

  it('CA-02: el 422 del servidor se muestra en la fila que corresponde', async () => {
    const { user } = setup({
      items: saved(15, 60),
      put: () =>
        problem(422, 'VALIDATION_ERROR', 'Revisa los campos marcados.', {
          errors: [
            {
              field: 'reminders.1.minutesBefore',
              message: 'La anticipación debe estar entre 0 minutos y 30 días.',
            },
          ],
        }),
    });

    await user.click(await screen.findByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La anticipación debe estar entre 0 minutos y 30 días.',
    );
    expect(row(2).getByLabelText('Anticipación')).toHaveAccessibleDescription(
      'La anticipación debe estar entre 0 minutos y 30 días.',
    );
    expect(row(2).getByLabelText('Anticipación')).toHaveFocus();
    expect(row(1).getByLabelText('Anticipación')).toBeValid();
  });

  it('CA-03: el 422 de "reminders" (repetidos) se muestra arriba del formulario', async () => {
    const { user } = setup({
      items: saved(15),
      put: () =>
        problem(422, 'VALIDATION_ERROR', 'Revisa los campos marcados.', {
          errors: [{ field: 'reminders', message: 'No repitas la misma anticipación.' }],
        }),
    });

    await user.click(await screen.findByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No repitas la misma anticipación.');
  });

  it('CA-03: con 3 filas no se puede añadir otra y se ve "Máximo 3 recordatorios"', async () => {
    setup({ items: saved(15, 60, 1440) });

    expect(await screen.findByRole('button', { name: 'Añadir recordatorio' })).toBeDisabled();
    expect(screen.getByText('Máximo 3 recordatorios')).toBeInTheDocument();
  });

  it('CA-05: quitar una fila lleva el foco a "Añadir recordatorio" y guarda el conjunto restante', async () => {
    const { user, fetchMock } = setup({ items: saved(15, 60, 1440) });

    await user.click(await screen.findByRole('button', { name: 'Quitar recordatorio 2' }));

    expect(screen.getByRole('button', { name: 'Añadir recordatorio' })).toHaveFocus();
    expect(screen.queryByText('Máximo 3 recordatorios')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findByRole('list', { name: 'Recordatorios' });
    expect(putBody(fetchMock)).toEqual({
      reminders: [{ minutesBefore: 15 }, { minutesBefore: 1440 }],
    });
  });

  it('CA-05: quitar todas las filas guarda un conjunto vacío', async () => {
    const { user, fetchMock } = setup({ items: saved(15) });

    await user.click(await screen.findByRole('button', { name: 'Quitar recordatorio 1' }));
    expect(screen.getByText('Sin recordatorios')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await screen.findByText('Sin recordatorios');
    expect(putBody(fetchMock)).toEqual({ reminders: [] });
  });

  it('CA-04: sin fecha u hora muestra el aviso en lugar del formulario', async () => {
    const { fetchMock } = setup({ task: makeTask({ scheduledDate: '2099-12-05' }) });

    expect(
      await screen.findByText(/Para añadir recordatorios, ponle fecha y hora al pendiente\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar pendiente' })).toHaveAttribute(
      'href',
      '/tasks/7/edit',
    );
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/reminders'))).toBe(false);
  });

  it('el 409 del servidor se muestra como alerta', async () => {
    const { user } = setup({
      items: saved(15),
      put: () =>
        problem(
          409,
          'TASK_NOT_SCHEDULED',
          'Para añadir recordatorios, el pendiente necesita fecha y hora.',
        ),
    });

    await user.click(await screen.findByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Para añadir recordatorios, el pendiente necesita fecha y hora.',
    );
  });

  it('CA-09: con el pendiente completado avisa que no se enviarán', async () => {
    setup({ task: { ...scheduled, status: 'completed' } });

    expect(
      await screen.findByText('El pendiente está completado: no se enviarán sus recordatorios.'),
    ).toBeInTheDocument();
  });

  it('un pendiente inexistente muestra "Este pendiente no existe"', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /tasks/99': () => problem(404, 'NOT_FOUND', 'Este pendiente no existe.'),
    });
    renderApp('/tasks/99/reminders');

    expect(
      await screen.findByRole('heading', { name: 'Este pendiente no existe' }),
    ).toBeInTheDocument();
  });

  it('ante un error al cargar los recordatorios muestra el mensaje', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /tasks/7': () => json(200, scheduled),
      'GET /tasks/7/reminders': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    renderApp('/tasks/7/reminders');

    expect(await screen.findByRole('alert')).toHaveTextContent('Error interno.');
  });

  it('ante un error al cargar el pendiente muestra el mensaje', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /tasks/7': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    renderApp('/tasks/7/reminders');

    expect(await screen.findByRole('alert')).toHaveTextContent('Error interno.');
  });
});
