import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, makePlan, mockApi, renderApp, verifiedSession } from '@/test/utils';

const setup = (state: 'active' | 'cancelled' | 'finished', items: unknown[], isCreator = false) => {
  mockApi({
    'POST /auth/refresh': verifiedSession,
    'GET /plans/5': () => json(200, makePlan({ state, isCreator })),
    'GET /plans/5/reminders': () => json(200, { items }),
  });
  return renderApp('/plans/5');
};
const section = async () =>
  within(await screen.findByRole('region', { name: 'Mis recordatorios' }));

describe('PlanRemindersSection', () => {
  it('CA-01: lista mis recordatorios con su fecha y "Ya pasó" y enlaza a configurarlos', async () => {
    setup('active', [
      { minutesBefore: 15, remindAt: '2099-12-05T09:45:00.000Z' },
      { minutesBefore: 1440, remindAt: '2020-01-01T09:45:00.000Z' },
    ]);

    const mine = await section();
    expect(await mine.findByText(/15 minutos antes · .*2099/)).toBeInTheDocument();
    expect(mine.getByText(/1 día antes · Ya pasó/)).toBeInTheDocument();
    expect(mine.getByRole('link', { name: 'Configurar recordatorios' })).toHaveAttribute(
      'href',
      '/plans/5/reminders',
    );
  });

  it('indica cuando no hay recordatorios, también para el creador', async () => {
    setup('active', [], true);

    expect(await (await section()).findByText('Sin recordatorios')).toBeInTheDocument();
  });

  it('CA-04: con el plan cancelado avisa y no ofrece configurarlos', async () => {
    setup('cancelled', [{ minutesBefore: 15, remindAt: '2099-12-05T09:45:00.000Z' }]);

    const mine = await section();
    expect(
      mine.getByText('El plan está cancelado: no se enviarán sus recordatorios.'),
    ).toBeInTheDocument();
    expect(mine.queryByRole('link', { name: 'Configurar recordatorios' })).not.toBeInTheDocument();
  });

  it('CA-04: con el plan empezado avisa y no ofrece configurarlos', async () => {
    setup('finished', []);

    const mine = await section();
    expect(
      mine.getByText('El plan ya empezó: no se enviarán más recordatorios.'),
    ).toBeInTheDocument();
    expect(mine.queryByRole('link', { name: 'Configurar recordatorios' })).not.toBeInTheDocument();
  });
});
