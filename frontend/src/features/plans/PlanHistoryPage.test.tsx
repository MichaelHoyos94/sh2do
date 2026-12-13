import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PlanHistoryItem } from '@/api/types';
import { json, makeSession, mockApi, problem, renderApp, verifiedSession } from '@/test/utils';

const item = (overrides: Partial<PlanHistoryItem> = {}): PlanHistoryItem => ({
  id: 5,
  title: 'Cena con amigos',
  startDate: '2026-12-01',
  startTime: '18:30',
  timezone: 'America/Bogota',
  startsAt: '2026-12-01T23:30:00.000Z',
  locationText: null,
  isCreator: true,
  state: 'finished',
  ...overrides,
});
const page = (items: PlanHistoryItem[], nextCursor: string | null = null) =>
  json(200, { items, nextCursor });

describe('PlanHistoryPage', () => {
  it('CA-01: lista planes con estado, rol, fecha en la zona del perfil, ubicación y enlace al detalle', async () => {
    mockApi({
      'POST /auth/refresh': () =>
        json(200, makeSession({ emailVerified: true, timezone: 'Asia/Tokyo' })),
      'GET /plans/history': () =>
        page([
          item({ locationText: 'Casa de Ana' }),
          item({ id: 6, title: 'Cine', isCreator: false, state: 'cancelled' }),
        ]),
    });
    renderApp('/plans/history');

    expect(await screen.findByRole('heading', { name: 'Historial de planes' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a Mis planes' })).toHaveAttribute(
      'href',
      '/plans',
    );
    const [first, second] = await screen.findAllByRole('listitem');
    expect(within(first).getByRole('link', { name: 'Cena con amigos' })).toHaveAttribute(
      'href',
      '/plans/5',
    );
    expect(within(first).getByText(/miércoles, 2 de diciembre de 2026.*8:30/)).toBeInTheDocument();
    expect(within(first).getByText(/Casa de Ana/)).toBeInTheDocument();
    expect(within(first).getByText('Finalizado')).toBeInTheDocument();
    expect(within(first).getByText('Organizaste')).toBeInTheDocument();
    expect(within(second).getByText('Cancelado')).toBeInTheDocument();
    expect(within(second).getByText('Confirmaste')).toBeInTheDocument();
  });

  it('"Ver más" pide la siguiente página con el cursor y se ignora mientras carga', async () => {
    let release = () => {};
    let calls = 0;
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/history': () => page([item()], '5'),
      'GET /plans/history?cursor=5': () => {
        calls++;
        return new Promise<Response>((resolve) => {
          release = () => resolve(page([item({ id: 6, title: 'Cine' })]));
        });
      },
    });
    const { user } = renderApp('/plans/history');

    const more = await screen.findByRole('button', { name: 'Ver más' });
    await user.click(more);
    await user.click(more);
    expect(more).toHaveAttribute('aria-disabled', 'true');
    release();

    expect(await screen.findByRole('link', { name: 'Cine' })).toBeInTheDocument();
    expect(calls).toBe(1);
    expect(screen.queryByRole('button', { name: 'Ver más' })).not.toBeInTheDocument();
  });

  it('muestra el vacío', async () => {
    mockApi({ 'POST /auth/refresh': verifiedSession, 'GET /plans/history': () => page([]) });
    renderApp('/plans/history');
    expect(await screen.findByText('Aún no tienes planes en el historial.')).toBeInTheDocument();
  });

  it('muestra el error de carga', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/history': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    renderApp('/plans/history');
    expect(await screen.findByRole('alert')).toHaveTextContent('Error interno.');
  });
});
