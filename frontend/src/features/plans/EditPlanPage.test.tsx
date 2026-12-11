import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, makePlan, mockApi, problem, renderApp, verifiedSession } from '@/test/utils';

const withDetails = makePlan({ locationText: 'Casa de Ana', description: 'Pizza' });

const patchBody = (fetchMock: ReturnType<typeof mockApi>) => {
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
  return JSON.parse(patch[1]!.body as string);
};

describe('EditPlanPage', () => {
  it('CA-01: llega precargado, indica la zona del plan y al guardar solo envía lo que cambió', async () => {
    let saved = withDetails;
    const fetchMock = mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, saved),
      'PATCH /plans/5': (req) => {
        saved = { ...saved, ...req.body };
        return json(200, saved);
      },
    });
    const { user, router } = renderApp('/plans/5/edit');

    const date = await screen.findByLabelText('Fecha');
    expect(screen.getByLabelText('Título')).toHaveValue('Cena con amigos');
    expect(date).toHaveValue('2026-12-20');
    expect(screen.getByLabelText('Hora')).toHaveValue('18:30');
    expect(screen.getByLabelText('Ubicación (opcional)')).toHaveValue('Casa de Ana');
    // La zona del plan se anuncia al enfocar Fecha u Hora (QA M2).
    expect(date).toHaveAccessibleDescription(/zona horaria del plan: America\/Bogota/);
    expect(screen.getByLabelText('Hora')).toHaveAccessibleDescription(
      /zona horaria del plan: America\/Bogota/,
    );

    await user.clear(date);
    await user.type(date, '2026-12-22');
    await user.clear(screen.getByLabelText('Descripción (opcional)'));
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByRole('heading', { name: 'Cena con amigos' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/plans/5');
    expect(patchBody(fetchMock)).toEqual({ startDate: '2026-12-22', description: null });
  });

  it('CA-01: muestra por campo el 422 del servidor al editar', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      'PATCH /plans/5': () =>
        problem(422, 'VALIDATION_ERROR', 'Revisa los campos marcados.', {
          errors: [{ field: 'startTime', message: 'Elige una fecha y hora futuras.' }],
        }),
    });
    const { user } = renderApp('/plans/5/edit');

    await user.type(await screen.findByLabelText('Título'), '!');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Hora')).toHaveAccessibleDescription(
      'Elige una fecha y hora futuras. La fecha y la hora están en la zona horaria del plan: America/Bogota.',
    );
  });

  it('CA-06: un 409 al guardar muestra el mensaje y vuelve a pedir el plan', async () => {
    let plan = makePlan();
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, plan),
      'PATCH /plans/5': () => {
        plan = makePlan({ state: 'finished' });
        return problem(409, 'PLAN_FINISHED', 'Este plan ya pasó y es de solo lectura.');
      },
    });
    const { user } = renderApp('/plans/5/edit');

    await user.type(await screen.findByLabelText('Título'), '!');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este plan ya pasó y es de solo lectura.',
    );
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver al plan' })).toHaveAttribute(
      'href',
      '/plans/5',
    );
  });

  it('CA-05: un plan cancelado no se puede editar', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan({ state: 'cancelled' })),
    });
    renderApp('/plans/5/edit');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este plan está cancelado y ya no se puede modificar.',
    );
  });

  it('CA-04: editar un plan inexistente o ajeno muestra "Este plan no existe"', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/99': () => problem(404, 'NOT_FOUND', 'Este plan no existe.'),
    });
    renderApp('/plans/99/edit');

    expect(await screen.findByRole('heading', { name: 'Este plan no existe' })).toBeInTheDocument();
  });

  it('ante otro error al cargar muestra el mensaje', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    renderApp('/plans/5/edit');

    expect(await screen.findByRole('alert')).toHaveTextContent('Error interno.');
  });
});

describe('EditPlanPage de un asistente', () => {
  it('CA-03: con isCreator false muestra "Este plan no existe"', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan({ isCreator: false })),
    });
    renderApp('/plans/5/edit');

    expect(await screen.findByRole('heading', { name: 'Este plan no existe' })).toBeInTheDocument();
  });
});
