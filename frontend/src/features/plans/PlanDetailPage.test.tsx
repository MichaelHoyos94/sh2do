import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  json,
  makePlan,
  makeSession,
  mockApi,
  problem,
  renderApp,
  verifiedSession,
} from '@/test/utils';

const sessionIn = (timezone: string) => () =>
  json(200, makeSession({ emailVerified: true, timezone }));

describe('PlanDetailPage', () => {
  it('CA-01: muestra todos los datos del plan, su estado en texto y las acciones', async () => {
    mockApi({
      'POST /auth/refresh': sessionIn('America/Bogota'),
      'GET /plans/5': () =>
        json(
          200,
          makePlan({
            locationText: 'Casa de Ana',
            description: 'Línea uno\nLínea dos',
            notes: 'Llevar bebidas',
          }),
        ),
    });
    renderApp('/plans/5');

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Cena con amigos' })).toHaveFocus(),
    );
    expect(screen.getByText('Activo')).toBeInTheDocument();
    expect(screen.getByText('Casa de Ana')).toBeInTheDocument();
    expect(screen.getByText(/Línea uno/)).toHaveTextContent('Línea dos');
    expect(screen.getByText('Llevar bebidas')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/plans/5/edit');
    expect(screen.getByRole('button', { name: 'Cancelar plan' })).toBeInTheDocument();
  });

  it('indica cuando no hay ubicación, descripción ni notas', async () => {
    mockApi({ 'POST /auth/refresh': verifiedSession, 'GET /plans/5': () => json(200, makePlan()) });
    renderApp('/plans/5');

    expect(await screen.findByText('Sin ubicación')).toBeInTheDocument();
    expect(screen.getByText('Sin descripción')).toBeInTheDocument();
    expect(screen.getByText('Sin notas')).toBeInTheDocument();
  });

  it('CA-02: con otra zona de perfil muestra la hora en esa zona y la hora original del plan', async () => {
    mockApi({
      'POST /auth/refresh': sessionIn('Asia/Tokyo'),
      'GET /plans/5': () => json(200, makePlan()),
    });
    renderApp('/plans/5');

    // 23:30 UTC del 20 de diciembre son las 08:30 del 21 en Tokio.
    expect(await screen.findByText(/lunes, 21 de diciembre de 2026.*8:30/)).toBeInTheDocument();
    expect(screen.getByText('Hora original: 18:30 (America/Bogota)')).toBeInTheDocument();
  });

  it('CA-02: con la misma zona del plan no repite la hora original', async () => {
    mockApi({
      'POST /auth/refresh': sessionIn('America/Bogota'),
      'GET /plans/5': () => json(200, makePlan()),
    });
    renderApp('/plans/5');

    expect(await screen.findByText(/domingo, 20 de diciembre de 2026.*18:30/)).toBeInTheDocument();
    expect(screen.queryByText(/Hora original/)).not.toBeInTheDocument();
  });

  it('CA-05: confirmar en el diálogo cancela el plan y deja de ofrecer las acciones', async () => {
    let plan = makePlan();
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, plan),
      'POST /plans/5/cancel': () => {
        plan = makePlan({ state: 'cancelled', cancelledAt: '2026-12-08T12:00:00.000Z' });
        return json(200, plan);
      },
    });
    const { user } = renderApp('/plans/5');

    await user.click(await screen.findByRole('button', { name: 'Cancelar plan' }));
    const dialog = await screen.findByRole('alertdialog', { name: '¿Cancelar este plan?' });
    expect(dialog).toHaveAccessibleDescription('No se puede deshacer.');
    await user.click(screen.getByRole('button', { name: 'Sí, cancelar plan' }));

    expect(await screen.findByRole('status')).toHaveTextContent('El plan se canceló.');
    expect(screen.getByText('Cancelado', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar plan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
  });

  it('CA-05: "Volver" cierra el diálogo sin cancelar y Esc también', async () => {
    const fetchMock = mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
    });
    const { user } = renderApp('/plans/5');

    await user.click(await screen.findByRole('button', { name: 'Cancelar plan' }));
    await user.click(await screen.findByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancelar plan' }));
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/cancel'))).toBe(false);
  });

  it('CA-05: un plan cancelado no muestra Editar ni Cancelar plan', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () =>
        json(200, makePlan({ state: 'cancelled', cancelledAt: '2026-12-08T12:00:00.000Z' })),
    });
    renderApp('/plans/5');

    expect(await screen.findByText('Cancelado', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Cancelado', { selector: 'dt' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar plan' })).not.toBeInTheDocument();
  });

  it('CA-06: un plan finalizado es de solo lectura', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan({ state: 'finished' })),
    });
    renderApp('/plans/5');

    expect(await screen.findByText('Finalizado')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar plan' })).not.toBeInTheDocument();
  });

  it('CA-06: un 409 al cancelar muestra el mensaje y refresca el plan', async () => {
    let plan = makePlan();
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, plan),
      'POST /plans/5/cancel': () => {
        plan = makePlan({ state: 'finished' });
        return problem(409, 'PLAN_FINISHED', 'Este plan ya pasó y es de solo lectura.');
      },
    });
    const { user } = renderApp('/plans/5');

    await user.click(await screen.findByRole('button', { name: 'Cancelar plan' }));
    await user.click(await screen.findByRole('button', { name: 'Sí, cancelar plan' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este plan ya pasó y es de solo lectura.',
    );
    expect(await screen.findByText('Finalizado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar plan' })).not.toBeInTheDocument();
  });

  it('CA-04: un plan inexistente o ajeno (404) muestra "Este plan no existe"', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/99': () => problem(404, 'NOT_FOUND', 'Este plan no existe.'),
    });
    renderApp('/plans/99');

    expect(await screen.findByRole('heading', { name: 'Este plan no existe' })).toBeInTheDocument();
  });

  it('CA-04: un id que no es un entero positivo se trata como inexistente sin llamar a la API', async () => {
    const fetchMock = mockApi({ 'POST /auth/refresh': verifiedSession });
    renderApp('/plans/abc');

    expect(await screen.findByRole('heading', { name: 'Este plan no existe' })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/plans/abc'))).toBe(false);
  });

  it('ante otro error muestra el mensaje', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    renderApp('/plans/5');

    expect(await screen.findByRole('alert')).toHaveTextContent('Error interno.');
  });
});

describe('PlanDetailPage de un asistente', () => {
  it('CA-02: es de solo lectura, sin editar, cancelar, enlace ni respuestas', async () => {
    const fetchMock = mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan({ isCreator: false })),
    });
    renderApp('/plans/5');

    expect(await screen.findByText('Vas a este plan.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar plan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Respuestas' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/share-link'))).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/participants'))).toBe(false);
  });

  it('con el plan cerrado, el texto no habla en presente', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan({ isCreator: false, state: 'finished' })),
    });
    renderApp('/plans/5');

    expect(await screen.findByText('Confirmaste tu asistencia.')).toBeInTheDocument();
    expect(screen.queryByText('Vas a este plan.')).not.toBeInTheDocument();
  });
});
