import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SharedPlan } from '@/api/types';
import { json, makeSession, mockApi, noSession, problem, renderApp } from '@/test/utils';

const TOKEN = 'abc123_-XYZ';
const ROUTE = `GET /share-links/${TOKEN}`;

const makeShared = (overrides: Partial<SharedPlan> = {}): SharedPlan => ({
  title: 'Cena con amigos',
  startDate: '2026-12-20',
  startTime: '18:30',
  timezone: 'America/Bogota',
  startsAt: '2026-12-20T23:30:00.000Z',
  locationText: 'Casa de Ana',
  state: 'active',
  details: null,
  ...overrides,
});

const sessionIn = (timezone: string, emailVerified = true) => () =>
  json(200, makeSession({ emailVerified, timezone }));

const browserZone = (timeZone: string) =>
  vi
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions);

afterEach(() => vi.restoreAllMocks());

describe('SharedPlanPage', () => {
  it('CA-01: sin sesión muestra solo los datos básicos, en la zona del navegador, con el aviso de inicio de sesión', async () => {
    browserZone('Asia/Tokyo');
    const fetchMock = mockApi({
      'POST /auth/refresh': noSession,
      [ROUTE]: () => json(200, makeShared()),
    });
    renderApp(`/p/${TOKEN}`);

    expect(await screen.findByRole('heading', { name: 'Cena con amigos' })).toBeInTheDocument();
    expect(screen.getByText('Activo')).toBeInTheDocument();
    // 23:30 UTC del 20 de diciembre son las 08:30 del 21 en Tokio.
    expect(screen.getByText(/lunes, 21 de diciembre de 2026.*8:30/)).toBeInTheDocument();
    expect(screen.getByText('Hora original: 18:30 (America/Bogota)')).toBeInTheDocument();
    expect(screen.getByText('Casa de Ana')).toBeInTheDocument();
    expect(screen.queryByText('Descripción')).not.toBeInTheDocument();
    expect(screen.queryByText('Notas')).not.toBeInTheDocument();
    expect(
      screen.getByText('Inicia sesión para ver la descripción y las notas.'),
    ).toBeInTheDocument();
    // Un anónimo no envía Authorization, así nunca recibe un 401.
    const call = fetchMock.mock.calls.find(([url]) => url.endsWith(`/share-links/${TOKEN}`));
    expect(new Headers(call?.[1]?.headers).has('Authorization')).toBe(false);
  });

  it('CA-02: sin sesión invita a iniciar sesión o crear una cuenta y vuelve al plan, sin controles de respuesta', async () => {
    mockApi({ 'POST /auth/refresh': noSession, [ROUTE]: () => json(200, makeShared()) });
    renderApp(`/p/${TOKEN}`);

    expect(
      await screen.findByText('Para confirmar tu asistencia, inicia sesión o crea una cuenta.'),
    ).toBeInTheDocument();
    const redirect = encodeURIComponent(`/p/${TOKEN}`);
    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute(
      'href',
      `/login?redirect=${redirect}`,
    );
    expect(screen.getByRole('link', { name: 'Crear cuenta' })).toHaveAttribute(
      'href',
      `/register?redirect=${redirect}`,
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ir a Sh2do' })).not.toBeInTheDocument();
  });

  it('CA-01: con sesión muestra descripción y notas, la hora en la zona del perfil y no pide verificar nada', async () => {
    browserZone('Asia/Tokyo');
    const fetchMock = mockApi({
      'POST /auth/refresh': sessionIn('America/Bogota'),
      [`GET /share-links/${TOKEN}/rsvp`]: () => json(200, { response: null, respondedAt: null, isCreator: false }),
      [ROUTE]: () =>
        json(200, makeShared({ details: { description: 'Traer postre', notes: null } })),
    });
    renderApp(`/p/${TOKEN}`);

    expect(await screen.findByText('Traer postre')).toBeInTheDocument();
    expect(screen.getByText('Sin notas')).toBeInTheDocument();
    expect(screen.getByText(/domingo, 20 de diciembre de 2026.*18:30/)).toBeInTheDocument();
    expect(screen.queryByText(/Hora original/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Inicia sesión para ver/)).not.toBeInTheDocument();
    expect(screen.queryByText(/confirmar tu asistencia/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a Sh2do' })).toHaveAttribute('href', '/');
    const call = fetchMock.mock.calls.find(([url]) => url.endsWith(`/share-links/${TOKEN}`));
    expect(new Headers(call?.[1]?.headers).get('Authorization')).toBe('Bearer token-1');
  });

  it('CA-02: con sesión sin verificar pide verificar el correo antes de confirmar asistencia', async () => {
    mockApi({
      'POST /auth/refresh': sessionIn('UTC', false),
      [ROUTE]: () => json(200, makeShared({ details: { description: null, notes: null } })),
    });
    renderApp(`/p/${TOKEN}`);

    expect(
      await screen.findByText('Verifica tu correo para poder confirmar tu asistencia.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Sin descripción')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).not.toBeInTheDocument();
  });

  it('CA-02: un plan cancelado muestra su estado y no invita a confirmar asistencia', async () => {
    mockApi({
      'POST /auth/refresh': noSession,
      [ROUTE]: () => json(200, makeShared({ state: 'cancelled', locationText: null })),
    });
    renderApp(`/p/${TOKEN}`);

    expect(await screen.findByText('Cancelado')).toBeInTheDocument();
    expect(screen.getByText('Sin ubicación')).toBeInTheDocument();
    expect(screen.queryByText(/confirmar tu asistencia/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).not.toBeInTheDocument();
  });

  it('CA-04: un enlace revocado o inexistente muestra que no está disponible', async () => {
    mockApi({
      'POST /auth/refresh': noSession,
      [ROUTE]: () => problem(404, 'NOT_FOUND', 'Este enlace no está disponible.'),
    });
    renderApp(`/p/${TOKEN}`);

    expect(
      await screen.findByRole('heading', { name: 'Este enlace no está disponible' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Puede que lo hayan revocado o que esté mal copiado.')).toBeInTheDocument();
  });

  it('muestra el estado de carga y, ante un 429, un aviso con el tiempo de espera', async () => {
    mockApi({
      'POST /auth/refresh': noSession,
      [ROUTE]: () =>
        problem(429, 'TOO_MANY_REQUESTS', 'Demasiados intentos.', {}, { 'Retry-After': '30' }),
    });
    renderApp(`/p/${TOKEN}`);

    expect(await screen.findByRole('status')).toHaveTextContent('Cargando plan…');
    expect(await screen.findByRole('alert')).toHaveTextContent('Inténtalo de nuevo en 30 segundos');
  });

  it('si la sesión no se puede renovar, vuelve a pedir el plan como anónimo', async () => {
    let refreshes = 0;
    const fetchMock = mockApi({
      // La sesión se restaura al cargar, pero el access token ya no vale y la renovación falla.
      'POST /auth/refresh': () => (refreshes++ === 0 ? sessionIn('UTC')() : noSession()),
      [ROUTE]: (req) =>
        req.headers.has('Authorization')
          ? problem(401, 'UNAUTHENTICATED', 'Sesión vencida.')
          : json(200, makeShared()),
    });
    renderApp(`/p/${TOKEN}`);

    expect(
      await screen.findByText('Inicia sesión para ver la descripción y las notas.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([url]) => url.endsWith(`/share-links/${TOKEN}`)),
      ).toHaveLength(2),
    );
  });
});
