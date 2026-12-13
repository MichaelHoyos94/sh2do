import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MyPlanItem } from '@/api/types';
import { json, makeSession, mockApi, problem, renderApp, verifiedSession } from '@/test/utils';

const item = (overrides: Partial<MyPlanItem> = {}): MyPlanItem => ({
  id: 5,
  title: 'Cena con amigos',
  startDate: '2026-12-20',
  startTime: '18:30',
  timezone: 'America/Bogota',
  startsAt: '2026-12-20T23:30:00.000Z',
  locationText: null,
  isCreator: true,
  ...overrides,
});
const page = (items: MyPlanItem[], nextCursor: string | null = null) =>
  json(200, { items, nextCursor });

describe('PlansPage', () => {
  it('CA-01: lista mis planes con insignia, fecha en la zona del perfil y ubicación', async () => {
    mockApi({
      'POST /auth/refresh': () => json(200, makeSession({ emailVerified: true, timezone: 'Asia/Tokyo' })),
      'GET /plans?role=all': () =>
        page([item({ locationText: 'Casa de Ana' }), item({ id: 6, title: 'Cine', isCreator: false })]),
    });
    renderApp('/plans');

    expect(await screen.findByRole('heading', { name: 'Mis planes' })).toBeInTheDocument();
    const [first, second] = await screen.findAllByRole('listitem');
    expect(within(first).getByRole('link', { name: 'Cena con amigos' })).toHaveAttribute(
      'href',
      '/plans/5',
    );
    expect(within(first).getByText(/lunes, 21 de diciembre de 2026.*8:30/)).toBeInTheDocument();
    expect(within(first).getByText(/Casa de Ana/)).toBeInTheDocument();
    expect(within(first).getByText('Organizas')).toBeInTheDocument();
    expect(within(second).getByText('Vas')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nuevo plan' })).toHaveAttribute('href', '/plans/new');
    expect(screen.getByRole('link', { name: 'Historial' })).toHaveAttribute('href', '/plans/history');
  });

  it('CA-01: los chips filtran, marcan aria-pressed y guardan el valor en ?role=', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans?role=all': () => page([item()]),
      'GET /plans?role=attending': () => page([]),
    });
    const { user, router } = renderApp('/plans');
    expect(await screen.findByRole('button', { name: /Todos/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Voy' }));

    expect(await screen.findByText('No vas a planes de otras personas.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Voy/ })).toHaveAttribute('aria-pressed', 'true');
    expect(router.state.location.search).toBe('?role=attending');

    await user.click(screen.getByRole('button', { name: 'Todos' }));
    expect(await screen.findByRole('link', { name: 'Cena con amigos' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });

  it('CA-01: sin planes muestra el vacío de cada chip; "Todos" invita a crear uno', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans?role=created': () => page([]),
    });
    const { user } = renderApp('/plans?role=created');
    expect(await screen.findByText('No organizas planes próximos.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Todos' }));
    expect(await screen.findByText('No tienes planes próximos.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Crea un plan' })).toHaveAttribute('href', '/plans/new');
  });

  it('un ?role= inválido se trata como "Todos"', async () => {
    mockApi({ 'POST /auth/refresh': verifiedSession });
    renderApp('/plans?role=x');
    expect(await screen.findByText('No tienes planes próximos.')).toBeInTheDocument();
  });

  it('"Ver más" pide la siguiente página con el cursor y se ignora mientras carga', async () => {
    let release = () => {};
    const urls: string[] = [];
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans?role=all': () => page([item()], '5'),
      'GET /plans?role=all&cursor=5': () => {
        urls.push('page2');
        return new Promise<Response>((resolve) => {
          release = () => resolve(page([item({ id: 6, title: 'Cine' })]));
        });
      },
    });
    const { user } = renderApp('/plans');

    const more = await screen.findByRole('button', { name: 'Ver más' });
    await user.click(more);
    await user.click(more);
    expect(more).toHaveAttribute('aria-disabled', 'true');
    release();

    expect(await screen.findByRole('link', { name: 'Cine' })).toBeInTheDocument();
    expect(urls).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Ver más' })).not.toBeInTheDocument();
  });

  it('muestra el estado de carga y los errores', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans?role=all': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    renderApp('/plans');

    expect(await screen.findByRole('alert')).toHaveTextContent('Error interno.');
  });
});
