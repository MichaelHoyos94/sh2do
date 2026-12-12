import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  json,
  makePlan,
  mockApi,
  problem,
  renderApp,
  verifiedSession,
  type FakeRequest,
} from '@/test/utils';

const saved = (...minutes: number[]) => ({
  items: minutes.map((minutesBefore) => ({ minutesBefore, remindAt: '2099-12-05T09:00:00.000Z' })),
});
const defaultPut = (req: FakeRequest) =>
  json(200, saved(...(req.body!.reminders as { minutesBefore: number }[]).map((r) => r.minutesBefore)));

function setup({
  state = 'active',
  items = saved(),
  put = defaultPut,
}: {
  state?: 'active' | 'cancelled' | 'finished';
  items?: ReturnType<typeof saved>;
  put?: (req: FakeRequest) => Response;
} = {}) {
  const fetchMock = mockApi({
    'POST /auth/refresh': verifiedSession,
    'GET /plans/5': () => json(200, makePlan({ state })),
    'GET /plans/5/reminders': () => json(200, items),
    'PUT /plans/5/reminders': put,
  });
  return { fetchMock, ...renderApp('/plans/5/reminders') };
}

const row = (n: number) => within(screen.getByRole('group', { name: `Recordatorio ${n}` }));

describe('PlanRemindersPage', () => {
  it('CA-01: añade un recordatorio, guarda y vuelve al detalle del plan', async () => {
    const { user, fetchMock, router } = setup({ items: saved(60) });

    expect(
      await screen.findByRole('heading', { name: 'Recordatorios de Cena con amigos' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Añadir recordatorio' }));
    await user.selectOptions(row(2).getByLabelText('Anticipación'), '1440');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await screen.findByRole('region', { name: 'Mis recordatorios' });
    expect(router.state.location.pathname).toBe('/plans/5');
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(JSON.parse(put[1]!.body as string)).toEqual({
      reminders: [{ minutesBefore: 60 }, { minutesBefore: 1440 }],
    });
  });

  it('con 3 recordatorios no deja añadir más', async () => {
    const { user } = setup({ items: saved(15, 60, 1440) });

    expect(await screen.findByRole('button', { name: 'Añadir recordatorio' })).toBeDisabled();
    expect(screen.getByText('Máximo 3 recordatorios')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Quitar recordatorio 1' }));
    expect(screen.getByRole('button', { name: 'Añadir recordatorio' })).toBeEnabled();
  });

  it('muestra el 422 en la fila que lo causó', async () => {
    const { user } = setup({
      items: saved(60),
      put: () =>
        problem(422, 'VALIDATION_ERROR', 'Datos no válidos.', {
          errors: [{ field: 'reminders.0.minutesBefore', message: 'Anticipación repetida.' }],
        }),
    });

    await user.click(await screen.findByRole('button', { name: 'Guardar' }));

    expect(await row(1).findByRole('alert')).toHaveTextContent('Anticipación repetida.');
    expect(row(1).getByLabelText('Anticipación')).toHaveAttribute('aria-invalid', 'true');
  });

  it('un 409 al guardar se muestra como alerta y el plan cerrado reemplaza al formulario', async () => {
    let cancelled = false;
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan({ state: cancelled ? 'cancelled' : 'active' })),
      'GET /plans/5/reminders': () => json(200, saved()),
      'PUT /plans/5/reminders': () => {
        cancelled = true;
        return problem(409, 'PLAN_CANCELLED', 'El plan está cancelado.');
      },
    });
    const { user } = renderApp('/plans/5/reminders');

    await user.click(await screen.findByRole('button', { name: 'Guardar' }));

    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('El plan está cancelado: no se enviarán sus recordatorios.');
    // QA m7: el botón que tenía el foco desaparece; el foco pasa al aviso.
    expect(notice).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument();
  });

  it('CA-04: con el plan empezado muestra el aviso en lugar del formulario', async () => {
    setup({ state: 'finished' });

    expect(
      await screen.findByText('El plan ya empezó: no se enviarán más recordatorios.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver al plan' })).toHaveAttribute('href', '/plans/5');
    // En una carga normal es información, no un error.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('un plan inexistente o ajeno (404) muestra "Este plan no existe"', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => problem(404, 'NOT_FOUND', 'Este plan no existe.'),
      'GET /plans/5/reminders': () => problem(404, 'NOT_FOUND', 'Este plan no existe.'),
    });
    renderApp('/plans/5/reminders');

    expect(await screen.findByRole('heading', { name: 'Este plan no existe' })).toBeInTheDocument();
  });

  it('un fallo al cargar se muestra como alerta', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      'GET /plans/5/reminders': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    renderApp('/plans/5/reminders');

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
