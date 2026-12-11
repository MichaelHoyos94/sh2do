import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MyRsvp } from '@/api/types';
import { json, mockApi, problem, renderApp, verifiedSession } from '@/test/utils';

const TOKEN = 'abc123_-XYZ';
const SHARED = `GET /share-links/${TOKEN}`;
const RSVP = `/share-links/${TOKEN}/rsvp`;

const shared = (state = 'active') => () =>
  json(200, {
    title: 'Cena con amigos',
    startDate: '2026-12-20',
    startTime: '18:30',
    timezone: 'America/Bogota',
    startsAt: '2026-12-20T23:30:00.000Z',
    locationText: null,
    state,
    details: null,
  });
const mine = (overrides: Partial<MyRsvp> = {}) =>
  json(200, { response: null, respondedAt: null, isCreator: false, ...overrides });

afterEach(() => vi.restoreAllMocks());

describe('RsvpSection', () => {
  it('CA-02: "Voy" marca la respuesta y la anuncia; cambiar a "No voy" explica D-09', async () => {
    const sent: unknown[] = [];
    mockApi({
      'POST /auth/refresh': verifiedSession,
      [SHARED]: shared(),
      [`GET ${RSVP}`]: () => mine(),
      [`PUT ${RSVP}`]: (req) => {
        sent.push(req.body);
        return mine({ response: (req.body as { response: 'going' }).response, respondedAt: '2026-12-10T10:00:00.000Z' });
      },
    });
    const { user } = renderApp(`/p/${TOKEN}`);

    const going = await screen.findByRole('button', { name: 'Voy' });
    expect(screen.getByRole('group', { name: 'Tu respuesta' })).toBeInTheDocument();
    expect(going).toHaveAttribute('aria-pressed', 'false');
    await user.click(going);
    expect(await screen.findByText('Respuesta guardada: Voy.')).toHaveAttribute('role', 'status');
    expect(screen.getByRole('button', { name: 'Voy' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'No voy' }));
    expect(await screen.findByText('Respuesta guardada: No voy.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No voy' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'No voy' })).toHaveAccessibleDescription(
      /No irás\. Puedes cambiar a «Voy»/,
    );
    // QA m4: el botón pulsado conserva el foco (no se deshabilita mientras se guarda).
    expect(screen.getByRole('button', { name: 'No voy' })).toHaveFocus();
    expect(sent).toEqual([{ response: 'going' }, { response: 'not_going' }]);
  });

  it('D-09: con «No voy» vigente, al volver a la página se explica que puede cambiar a «Voy» (QA m1)', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      [SHARED]: shared(),
      [`GET ${RSVP}`]: () => mine({ response: 'not_going', respondedAt: '2026-12-10T10:00:00.000Z' }),
    });
    renderApp(`/p/${TOKEN}`);

    const notGoing = await screen.findByRole('button', { name: 'No voy' });
    expect(notGoing).toHaveAttribute('aria-pressed', 'true');
    expect(notGoing).toHaveAccessibleDescription(/No irás\. Puedes cambiar a «Voy»/);
  });

  it('CA-04: el creador ve "Organizas este plan." y no tiene botones', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      [SHARED]: shared(),
      [`GET ${RSVP}`]: () => mine({ response: 'going', isCreator: true }),
    });
    renderApp(`/p/${TOKEN}`);

    expect(await screen.findByText('Organizas este plan.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('CA-03: un plan cerrado muestra la respuesta en texto y sin botones', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      [SHARED]: shared('finished'),
      [`GET ${RSVP}`]: () => mine({ response: 'not_going' }),
    });
    renderApp(`/p/${TOKEN}`);

    expect(await screen.findByText('Tu respuesta: No voy')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('CA-03: un plan cerrado sin respuesta indica que no respondiste', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      [SHARED]: shared('cancelled'),
      [`GET ${RSVP}`]: () => mine(),
    });
    renderApp(`/p/${TOKEN}`);

    expect(await screen.findByText('No respondiste.')).toBeInTheDocument();
  });

  it('CA-03: un 409 muestra el mensaje y vuelve a pedir el plan', async () => {
    let plans = 0;
    mockApi({
      'POST /auth/refresh': verifiedSession,
      [SHARED]: () => (plans++ === 0 ? shared()() : shared('cancelled')()),
      [`GET ${RSVP}`]: () => mine(),
      [`PUT ${RSVP}`]: () =>
        problem(409, 'PLAN_CANCELLED', 'Este plan está cancelado y ya no se puede modificar.'),
    });
    const { user } = renderApp(`/p/${TOKEN}`);

    await user.click(await screen.findByRole('button', { name: 'Voy' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este plan está cancelado');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Voy' })).not.toBeInTheDocument());
    expect(screen.getByText('No respondiste.')).toBeInTheDocument();
  });

  it('un error al consultar la respuesta se muestra en una alerta', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      [SHARED]: shared(),
      [`GET ${RSVP}`]: () => problem(429, 'TOO_MANY_REQUESTS', 'Demasiados intentos.'),
    });
    renderApp(`/p/${TOKEN}`);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
