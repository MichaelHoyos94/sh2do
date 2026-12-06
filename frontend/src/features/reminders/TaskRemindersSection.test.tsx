import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  json,
  makeSession,
  makeTask,
  mockApi,
  problem,
  renderApp,
  type FakeRequest,
} from '@/test/utils';

const scheduled = makeTask({ scheduledDate: '2099-12-05', scheduledTime: '09:45' });
const bogota = () => json(200, makeSession({ emailVerified: true, timezone: 'America/Bogota' }));
const detail = (task = scheduled, reminders: (req: FakeRequest) => Response) =>
  mockApi({
    'POST /auth/refresh': bogota,
    'GET /tasks/7': () => json(200, task),
    'GET /tasks/7/reminders': reminders,
  });

describe('TaskRemindersSection', () => {
  it('CA-01 y CA-08: lista cada recordatorio en la zona del usuario y marca "Ya pasó" el que venció', async () => {
    detail(scheduled, () =>
      json(200, {
        items: [
          { minutesBefore: 15, remindAt: '2099-12-05T14:30:00.000Z' },
          { minutesBefore: 1440, remindAt: '2020-01-01T14:45:00.000Z' },
        ],
      }),
    );
    renderApp('/tasks/7');

    const list = await screen.findByRole('list', { name: 'Recordatorios' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['15 minutos antes · 5 dic 2099, 9:30', '1 día antes · Ya pasó']);
    expect(screen.getByRole('link', { name: 'Configurar recordatorios' })).toHaveAttribute(
      'href',
      '/tasks/7/reminders',
    );
  });

  it('indica cuando no hay recordatorios', async () => {
    detail(scheduled, () => json(200, { items: [] }));
    renderApp('/tasks/7');

    expect(await screen.findByText('Sin recordatorios')).toBeInTheDocument();
  });

  it('CA-04: sin fecha u hora muestra el aviso con el enlace a editar y no pide recordatorios', async () => {
    const withoutTime = makeTask({ scheduledDate: '2099-12-05' });
    const fetchMock = detail(withoutTime, () => json(200, { items: [] }));
    renderApp('/tasks/7');

    expect(
      await screen.findByText(/Para añadir recordatorios, ponle fecha y hora al pendiente\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar pendiente' })).toHaveAttribute(
      'href',
      '/tasks/7/edit',
    );
    expect(
      screen.queryByRole('link', { name: 'Configurar recordatorios' }),
    ).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/reminders'))).toBe(false);
  });

  it('CA-09: con el pendiente completado avisa que no se enviarán', async () => {
    detail({ ...scheduled, status: 'completed' }, () => json(200, { items: [] }));
    renderApp('/tasks/7');

    expect(
      await screen.findByText('El pendiente está completado: no se enviarán sus recordatorios.'),
    ).toBeInTheDocument();
  });

  it('ante un error al cargar muestra el mensaje y sigue ofreciendo configurar', async () => {
    detail(scheduled, () => problem(500, 'INTERNAL_ERROR', 'Error interno.'));
    renderApp('/tasks/7');

    expect(await screen.findByText('Error interno.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Configurar recordatorios' })).toBeInTheDocument();
  });
});
