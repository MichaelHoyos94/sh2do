import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, makePlan, mockApi, problem, renderApp, verifiedSession } from '@/test/utils';

const postBody = (fetchMock: ReturnType<typeof mockApi>) => {
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST' && init.body)!;
  return JSON.parse(post[1]!.body as string);
};

async function fillRequired(user: ReturnType<typeof renderApp>['user']) {
  await user.type(await screen.findByLabelText('Título'), '  Cena con amigos ');
  await user.type(screen.getByLabelText('Fecha'), '2026-12-20');
  await user.type(screen.getByLabelText('Hora'), '18:30');
}

describe('NewPlanPage', () => {
  it('CA-01: sin título, fecha ni hora no envía nada y señala cada campo', async () => {
    const fetchMock = mockApi({ 'POST /auth/refresh': verifiedSession });
    const { user } = renderApp('/plans/new');

    await user.click(await screen.findByRole('button', { name: 'Crear plan' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Revisa los campos marcados: Título, Fecha, Hora.',
    );
    expect(screen.getByLabelText('Título')).toHaveAccessibleDescription(
      'El título es obligatorio.',
    );
    expect(screen.getByLabelText('Título')).toHaveFocus();
    expect(screen.getByLabelText('Fecha')).toHaveAccessibleDescription('La fecha es obligatoria.');
    expect(screen.getByLabelText('Hora')).toHaveAccessibleDescription('La hora es obligatoria.');
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST' && init.body)).toBe(
      false,
    );
  });

  it('CA-01: con solo lo obligatorio crea el plan (opcionales en null) y navega al detalle', async () => {
    const fetchMock = mockApi({
      'POST /auth/refresh': verifiedSession,
      'POST /plans': () => json(201, makePlan()),
      'GET /plans/5': () => json(200, makePlan()),
    });
    const { user, router } = renderApp('/plans/new');

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Crear plan' }));

    expect(await screen.findByRole('heading', { name: 'Cena con amigos' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/plans/5');
    expect(postBody(fetchMock)).toEqual({
      title: 'Cena con amigos',
      startDate: '2026-12-20',
      startTime: '18:30',
      locationText: null,
      description: null,
      notes: null,
    });
  });

  it('CA-01: envía los opcionales recortados cuando se rellenan', async () => {
    const fetchMock = mockApi({
      'POST /auth/refresh': verifiedSession,
      'POST /plans': () => json(201, makePlan()),
      'GET /plans/5': () => json(200, makePlan()),
    });
    const { user } = renderApp('/plans/new');

    await fillRequired(user);
    await user.type(screen.getByLabelText('Ubicación (opcional)'), ' Casa de Ana ');
    await user.type(screen.getByLabelText('Descripción (opcional)'), 'Pizza');
    await user.type(screen.getByLabelText('Notas (opcional)'), 'Llevar bebidas');
    await user.click(screen.getByRole('button', { name: 'Crear plan' }));

    await screen.findByRole('heading', { name: 'Cena con amigos' });
    expect(postBody(fetchMock)).toMatchObject({
      locationText: 'Casa de Ana',
      description: 'Pizza',
      notes: 'Llevar bebidas',
    });
  });

  it('CA-01: avisa de los textos que pasan del límite sin llamar a la API', async () => {
    const fetchMock = mockApi({ 'POST /auth/refresh': verifiedSession });
    const { user } = renderApp('/plans/new');

    await fillRequired(user);
    // paste evita teclear miles de caracteres uno a uno.
    await user.click(screen.getByLabelText('Ubicación (opcional)'));
    await user.paste('x'.repeat(256));
    await user.click(screen.getByLabelText('Notas (opcional)'));
    await user.paste('x'.repeat(5001));
    await user.click(screen.getByRole('button', { name: 'Crear plan' }));

    expect(screen.getByLabelText('Ubicación (opcional)')).toHaveAccessibleDescription(
      'La ubicación no puede pasar de 255 caracteres.',
    );
    expect(screen.getByLabelText('Notas (opcional)')).toHaveAccessibleDescription(
      'Las notas no pueden pasar de 5000 caracteres.',
    );
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST' && init.body)).toBe(
      false,
    );
  });

  it('CA-01: muestra por campo el 422 del servidor (inicio en el pasado)', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'POST /plans': () =>
        problem(422, 'VALIDATION_ERROR', 'Revisa los campos marcados.', {
          errors: [{ field: 'startTime', message: 'Elige una fecha y hora futuras.' }],
        }),
    });
    const { user } = renderApp('/plans/new');

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Crear plan' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Revisa los campos marcados: Hora.');
    expect(screen.getByLabelText('Hora')).toHaveAccessibleDescription(
      'Elige una fecha y hora futuras.',
    );
    expect(screen.getByLabelText('Hora')).toHaveFocus();
  });

  it('CA-01: con el correo sin verificar (403) pide verificarlo', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'POST /plans': () => problem(403, 'EMAIL_NOT_VERIFIED', 'Verifica tu correo para continuar.'),
    });
    const { user } = renderApp('/plans/new');

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Crear plan' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Verifica tu correo para crear planes.',
    );
  });
});
