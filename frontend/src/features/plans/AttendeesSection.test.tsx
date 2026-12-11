import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { json, makePlan, mockApi, renderApp, verifiedSession } from '@/test/utils';

const base = '/plans/5/participants?response=';
const page = (items: unknown[], nextCursor: string | null, going: number, notGoing: number) =>
  json(200, { items, nextCursor, counts: { going, notGoing } });
const who = (displayName: string | null, isCreator = false) => ({
  displayName,
  response: 'going',
  respondedAt: '2026-12-10T15:00:00.000Z',
  isCreator,
});

afterEach(() => vi.restoreAllMocks());

describe('AttendeesSection', () => {
  it('CA-05: muestra el resumen, las listas con nombre, "Sin nombre", "organizas" y "Ver más"', async () => {
    const cursors: (string | null)[] = [];
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      [`GET ${base}going`]: () => page([who('Ana', true), who(null)], 'c2', 3, 1),
      [`GET ${base}going&cursor=c2`]: () => {
        cursors.push('c2');
        return page([who('Luis')], null, 3, 1);
      },
      [`GET ${base}not_going`]: () => page([{ ...who('Eva'), response: 'not_going' }], null, 3, 1),
    });
    const { user } = renderApp('/plans/5');

    expect(await screen.findByText('3 van · 1 no va')).toBeInTheDocument();
    const going = screen.getByRole('region', { name: 'Van' });
    expect(await within(going).findByText('Sin nombre')).toBeInTheDocument();
    expect(within(going).getByText(/Ana/)).toHaveTextContent('organizas');
    expect(within(going).getAllByText(/10 dic 2026/)).toHaveLength(2);
    expect(within(screen.getByRole('region', { name: 'No van' })).getByText('Eva')).toBeInTheDocument();

    await user.click(within(going).getByRole('button', { name: 'Ver más' }));
    expect(await within(going).findByText('Luis')).toBeInTheDocument();
    expect(cursors).toEqual(['c2']);
    expect(within(going).queryByRole('button', { name: 'Ver más' })).not.toBeInTheDocument();
  });

  it('CA-05: sin respuestas muestra los mensajes de lista vacía y el singular "1 va"', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      [`GET ${base}going`]: () => page([], null, 1, 0),
    });
    renderApp('/plans/5');

    expect(await screen.findByText('Nadie ha respondido que va.')).toBeInTheDocument();
    expect(screen.getByText('1 va · 0 no van')).toBeInTheDocument();
    expect(screen.getByText('Nadie ha respondido que no va.')).toBeInTheDocument();
  });
});
