import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Notification } from '@/api/types';
import { empty, json, makeSession, mockApi, problem, renderApp } from '@/test/utils';

const makeNotification = (overrides: Partial<Notification> = {}): Notification => ({
  id: 1,
  kind: 'reminder',
  title: 'Comprar pan',
  body: 'Programado para el 06/12/2026 a las 10:00.',
  readAt: null,
  createdAt: '2026-12-06T15:00:00.000Z',
  ...overrides,
});

const readAt = '2026-12-06T16:00:00.000Z';
const session = () => json(200, makeSession({ emailVerified: true, timezone: 'America/Bogota' }));
const page = (items: Notification[], nextCursor: string | null = null) =>
  json(200, { items, nextCursor });

/** Un servidor en memoria: el conteo sale de los avisos, y marcar los cambia. */
function fakeInbox(items: Notification[]) {
  const unread = () => items.filter((n) => n.readAt === null).length;
  return mockApi({
    'POST /auth/refresh': session,
    'GET /notifications/unread-count': () => json(200, { count: unread() }),
    'GET /notifications': () => page(items),
    'PUT /notifications/1/read': () => {
      items[0] = { ...items[0], readAt };
      return json(200, items[0]);
    },
    'POST /notifications/read-all': () => {
      items.forEach((n, i) => (items[i] = { ...n, readAt: n.readAt ?? readAt }));
      return empty(204);
    },
  });
}

const openBell = async (user: ReturnType<typeof renderApp>['user'], name: string) => {
  await user.click(await screen.findByRole('button', { name }));
  return screen.findByRole('dialog');
};

describe('NotificationsBell', () => {
  it('CA-03: sin no leídas la campanita se llama "Notificaciones" y no lleva círculo con número', async () => {
    mockApi({ 'POST /auth/refresh': session });
    renderApp('/tasks');
    const bell = await screen.findByRole('button', { name: 'Notificaciones' });
    expect(bell.querySelector('[aria-hidden="true"]:not(svg)')).toBeNull();
  });

  it('CA-03: con no leídas el nombre incluye el conteo y el círculo muestra el número', async () => {
    mockApi({
      'POST /auth/refresh': session,
      'GET /notifications/unread-count': () => json(200, { count: 3 }),
    });
    renderApp('/tasks');
    const bell = await screen.findByRole('button', { name: 'Notificaciones, 3 sin leer' });
    expect(within(bell).getByText('3')).toBeInTheDocument();
  });

  it('CA-03: con más de 99 no leídas el círculo muestra "99+"', async () => {
    mockApi({
      'POST /auth/refresh': session,
      'GET /notifications/unread-count': () => json(200, { count: 150 }),
    });
    renderApp('/tasks');
    const bell = await screen.findByRole('button', { name: 'Notificaciones, 150 sin leer' });
    expect(within(bell).getByText('99+')).toBeInTheDocument();
  });

  it('CA-01 y CA-02: abrir lista los avisos en orden, distingue las no leídas, usa la zona del perfil y no marca nada', async () => {
    const fetchMock = fakeInbox([
      makeNotification({ id: 1, title: 'Comprar pan' }),
      makeNotification({
        id: 2,
        title: 'Pagar luz',
        body: null,
        readAt,
        createdAt: '2026-12-05T08:00:00.000Z',
      }),
    ]);
    const { user } = renderApp('/tasks');

    const dialog = await openBell(user, 'Notificaciones, 1 sin leer');
    expect(dialog).toHaveAccessibleName('Notificaciones');

    const [unread, read] = await within(dialog).findAllByRole('listitem');
    expect(unread).toHaveTextContent('Comprar pan');
    expect(unread).toHaveTextContent('Programado para el 06/12/2026 a las 10:00.');
    expect(unread).toHaveTextContent('No leída');
    // 15:00 UTC son las 10:00 en Bogotá.
    expect(within(unread).getByText('6 dic 2026, 10:00')).toHaveAttribute(
      'datetime',
      '2026-12-06T15:00:00.000Z',
    );
    expect(
      within(unread).getByRole('button', { name: 'Marcar como leída: Comprar pan' }),
    ).toBeVisible();
    expect(read).toHaveTextContent('Pagar luz');
    expect(read).not.toHaveTextContent('No leída');
    expect(within(read).queryByRole('button')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
    // Abrir refresca el conteo: el inicial y el de la apertura.
    const countCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/unread-count')).length;
    await waitFor(() => expect(countCalls()).toBe(2));
  });

  it('CA-01: "Cargar más" pide la página siguiente con el cursor y añade los avisos', async () => {
    mockApi({
      'POST /auth/refresh': session,
      'GET /notifications': () =>
        page([makeNotification({ id: 3, title: 'Primero', readAt })], 'c3'),
      'GET /notifications?cursor=c3': () =>
        page([makeNotification({ id: 2, title: 'Segundo', readAt })]),
    });
    const { user } = renderApp('/tasks');
    const dialog = await openBell(user, 'Notificaciones');

    await user.click(await within(dialog).findByRole('button', { name: 'Cargar más' }));

    const titles = (await within(dialog).findAllByRole('listitem')).map((li) => li.textContent);
    expect(titles[0]).toContain('Primero');
    expect(titles[1]).toContain('Segundo');
    expect(within(dialog).queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument();
    // Al desaparecer el botón el foco no cae al body.
    expect(within(dialog).getByRole('heading', { name: 'Notificaciones' })).toHaveFocus();
  });

  it('CA-04: "Marcar como leída" llama a la API, refresca conteo y lista y deja el foco en el título', async () => {
    fakeInbox([makeNotification()]);
    const { user } = renderApp('/tasks');
    const dialog = await openBell(user, 'Notificaciones, 1 sin leer');

    await user.click(
      await within(dialog).findByRole('button', { name: 'Marcar como leída: Comprar pan' }),
    );

    expect(await screen.findByRole('button', { name: 'Notificaciones' })).toBeInTheDocument();
    expect(within(dialog).queryByText('No leída')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Marcar/ })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Notificaciones' })).toHaveFocus();
  });

  it('CA-04 y R-11: "Marcar todas como leídas" deja todo leído y muestra "Estás al día."', async () => {
    fakeInbox([
      makeNotification({ id: 1 }),
      makeNotification({ id: 2, title: 'Pagar luz', readAt: null }),
    ]);
    const { user } = renderApp('/tasks');
    const dialog = await openBell(user, 'Notificaciones, 2 sin leer');
    expect(within(dialog).queryByText('Estás al día.')).not.toBeInTheDocument();

    await user.click(
      await within(dialog).findByRole('button', { name: 'Marcar todas como leídas' }),
    );

    expect(await within(dialog).findByText('Estás al día.')).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Marcar todas como leídas' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Notificaciones' })).toBeInTheDocument();
  });

  it('CA-04: si marcar falla se muestra la alerta y el aviso sigue sin leer', async () => {
    mockApi({
      'POST /auth/refresh': session,
      'GET /notifications/unread-count': () => json(200, { count: 1 }),
      'GET /notifications': () => page([makeNotification()]),
      'PUT /notifications/1/read': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    const { user } = renderApp('/tasks');
    const dialog = await openBell(user, 'Notificaciones, 1 sin leer');

    await user.click(
      await within(dialog).findByRole('button', { name: 'Marcar como leída: Comprar pan' }),
    );

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'No se pudo marcar como leída. Inténtalo de nuevo.',
    );
    expect(
      within(dialog).getByRole('button', { name: 'Marcar como leída: Comprar pan' }),
    ).toBeInTheDocument();
  });

  it('CA-04: la alerta de un fallo al marcar una desaparece al marcar todas con éxito', async () => {
    const items = [makeNotification()];
    mockApi({
      'POST /auth/refresh': session,
      'GET /notifications/unread-count': () =>
        json(200, { count: items.filter((n) => n.readAt === null).length }),
      'GET /notifications': () => page(items),
      'PUT /notifications/1/read': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
      'POST /notifications/read-all': () => {
        items[0] = { ...items[0], readAt };
        return empty(204);
      },
    });
    const { user } = renderApp('/tasks');
    const dialog = await openBell(user, 'Notificaciones, 1 sin leer');
    await user.click(
      await within(dialog).findByRole('button', { name: 'Marcar como leída: Comprar pan' }),
    );
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Marcar todas como leídas' }));

    expect(await within(dialog).findByText('Estás al día.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('R-08: el conteo se vuelve a pedir cada 60 s', async () => {
    // Solo se simula el intervalo: el resto de temporizadores (waitFor, Radix) siguen reales.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const fetchMock = fakeInbox([]);
      renderApp('/tasks');
      await screen.findByRole('button', { name: 'Notificaciones' });
      const countCalls = () =>
        fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/unread-count')).length;
      expect(countCalls()).toBe(1);

      await vi.advanceTimersByTimeAsync(60_000);

      await waitFor(() => expect(countCalls()).toBe(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('R-11: sin avisos muestra "No tienes notificaciones." y ni botón de marcar todas', async () => {
    mockApi({ 'POST /auth/refresh': session, 'GET /notifications': () => page([]) });
    const { user } = renderApp('/tasks');
    const dialog = await openBell(user, 'Notificaciones');

    expect(await within(dialog).findByText('No tienes notificaciones.')).toBeInTheDocument();
    expect(within(dialog).queryByText('Estás al día.')).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Marcar todas como leídas' }),
    ).not.toBeInTheDocument();
  });

  it('R-11: muestra "Cargando…" y, si la carga falla, una alerta con "Reintentar"', async () => {
    let finish!: (response: Response) => void;
    let first = true;
    mockApi({
      'POST /auth/refresh': session,
      'GET /notifications': () => {
        if (!first) return page([makeNotification({ readAt })]);
        first = false;
        return new Promise<Response>((resolve) => (finish = resolve));
      },
    });
    const { user } = renderApp('/tasks');
    const dialog = await openBell(user, 'Notificaciones');

    expect(within(dialog).getByText('Cargando…')).toBeInTheDocument();
    finish(problem(500, 'INTERNAL_ERROR', 'Error interno.'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'No se pudieron cargar tus notificaciones.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Reintentar' }));

    expect(await within(dialog).findByText('Comprar pan')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });
});
