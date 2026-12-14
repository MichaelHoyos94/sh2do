import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  json,
  makeTask,
  mockApi,
  problem,
  renderApp,
  taskPage,
  verifiedSession,
} from '@/test/utils';
import { formatRecurrence } from './format';

const bodyOf = (fetchMock: ReturnType<typeof mockApi>) =>
  JSON.parse(
    fetchMock.mock.calls.find(
      ([url, init]) => url.endsWith('/tasks') && init?.method === 'POST',
    )![1]!.body as string,
  );

const series = (overrides = {}) =>
  makeTask({
    scheduledDate: '2027-01-31',
    recurrence: {
      frequency: 'monthly',
      startsOn: '2027-01-31',
      endsBefore: null,
      nextDates: ['2027-01-31', '2027-02-28'],
    },
    ...overrides,
  });

async function openNewForm() {
  const rendered = renderApp('/tasks/new');
  await screen.findByRole('heading', { name: 'Nuevo pendiente' });
  return rendered;
}

describe('repetición en el formulario de alta', () => {
  it('CA-01: "No se repite" viene marcado, no pide fecha de fin y no envía recurrence', async () => {
    const fetchMock = mockApi({
      'POST /auth/refresh': verifiedSession,
      'POST /tasks': () => json(201, makeTask()),
      'GET /tasks/7': () => json(200, makeTask()),
    });
    const { user } = await openNewForm();

    const group = screen.getByRole('group', { name: 'Repetir' });
    expect(
      within(group)
        .getAllByRole('radio')
        .map((r) => r.parentElement?.textContent),
    ).toEqual(['No se repite', 'Cada día', 'Cada semana', 'Cada mes']);
    expect(within(group).getByRole('radio', { name: 'No se repite' })).toBeChecked();
    expect(screen.queryByLabelText('Fecha de fin (opcional)')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Título'), 'Comprar pan');
    await user.click(screen.getByRole('button', { name: 'Crear pendiente' }));
    await screen.findByRole('heading', { name: 'Comprar pan' });
    expect(bodyOf(fetchMock)).not.toHaveProperty('recurrence');
  });

  it('CA-01: elegir "Cada semana" nombra el día en la ayuda y envía recurrence', async () => {
    const fetchMock = mockApi({
      'POST /auth/refresh': verifiedSession,
      'POST /tasks': () => json(201, series()),
      'GET /tasks/7': () => json(200, series()),
    });
    const { user } = await openNewForm();

    await user.type(screen.getByLabelText('Título'), 'Regar plantas');
    await user.click(screen.getByRole('radio', { name: 'Cada semana' }));
    const start = screen.getByLabelText('Fecha de inicio');
    expect(start).toBeRequired();
    expect(start).toHaveAttribute('min', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    await user.type(start, '2027-01-14');
    expect(start).toHaveAccessibleDescription('Cada jueves.');
    await user.type(screen.getByLabelText('Fecha de fin (opcional)'), '2027-03-01');
    expect(screen.getByLabelText('Fecha de fin (opcional)')).toHaveAccessibleDescription(
      'No se repite en esta fecha ni después. Si la dejas vacía, se repite sin fin.',
    );
    await user.click(screen.getByRole('button', { name: 'Crear pendiente' }));

    await screen.findByRole('heading', { name: 'Comprar pan' });
    expect(bodyOf(fetchMock)).toMatchObject({
      scheduledDate: '2027-01-14',
      recurrence: { frequency: 'weekly', endsBefore: '2027-03-01' },
    });
  });

  it('CA-02: una serie sin fecha de inicio no se envía y marca el campo', async () => {
    const fetchMock = mockApi({ 'POST /auth/refresh': verifiedSession });
    const { user } = await openNewForm();
    const calls = fetchMock.mock.calls.length;

    await user.type(screen.getByLabelText('Título'), 'Regar plantas');
    await user.click(screen.getByRole('radio', { name: 'Cada día' }));
    await user.click(screen.getByRole('button', { name: 'Crear pendiente' }));

    expect(screen.getByLabelText('Fecha de inicio')).toHaveAccessibleDescription(
      'Una serie necesita fecha de inicio.',
    );
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it('CA-03: la ayuda mensual explica el ajuste de los días 29 a 31', async () => {
    mockApi({ 'POST /auth/refresh': verifiedSession });
    const { user } = await openNewForm();

    await user.click(screen.getByRole('radio', { name: 'Cada mes' }));
    await user.type(screen.getByLabelText('Fecha de inicio'), '2027-01-31');
    expect(screen.getByLabelText('Fecha de inicio')).toHaveAccessibleDescription(
      'El día 31 de cada mes; en los meses más cortos, el último día.',
    );
  });

  it('CA-02: el 422 de recurrence.endsBefore se muestra en su campo', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'POST /tasks': () =>
        problem(422, 'VALIDATION_ERROR', 'Revisa los campos marcados.', {
          errors: [
            {
              field: 'recurrence.endsBefore',
              message: 'La fecha de fin debe ser posterior a la de inicio.',
            },
          ],
        }),
    });
    const { user } = await openNewForm();

    await user.type(screen.getByLabelText('Título'), 'Regar plantas');
    await user.click(screen.getByRole('radio', { name: 'Cada día' }));
    await user.type(screen.getByLabelText('Fecha de inicio'), '2027-01-14');
    await user.type(screen.getByLabelText('Fecha de fin (opcional)'), '2027-01-10');
    await user.click(screen.getByRole('button', { name: 'Crear pendiente' }));

    const end = await screen.findByLabelText('Fecha de fin (opcional)');
    expect(end).toHaveAccessibleDescription(/La fecha de fin debe ser posterior/);
    expect(screen.getByRole('alert')).toHaveTextContent('Fecha de fin');
    expect(end).toHaveFocus();
  });

  it('una fecha de fin incompleta no se envía y marca el campo; su mínimo es el día después del inicio', async () => {
    const fetchMock = mockApi({ 'POST /auth/refresh': verifiedSession });
    const { user } = await openNewForm();
    const calls = fetchMock.mock.calls.length;

    await user.type(screen.getByLabelText('Título'), 'Regar plantas');
    await user.click(screen.getByRole('radio', { name: 'Cada día' }));
    await user.type(screen.getByLabelText('Fecha de inicio'), '2027-01-31');
    const end = screen.getByLabelText('Fecha de fin (opcional)');
    expect(end).toHaveAttribute('min', '2027-02-01');
    // jsdom no simula fechas a medio escribir: el navegador deja value '' y marca badInput.
    Object.defineProperty(end, 'validity', { value: { badInput: true } });
    await user.click(screen.getByRole('button', { name: 'Crear pendiente' }));

    expect(end).toHaveAccessibleDescription(/Escribe una fecha válida o déjala vacía\./);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it('la edición no ofrece "Repetir"', async () => {
    mockApi({ 'POST /auth/refresh': verifiedSession, 'GET /tasks/7': () => json(200, makeTask()) });
    renderApp('/tasks/7/edit');

    await screen.findByLabelText('Título');
    expect(screen.queryByRole('group', { name: 'Repetir' })).not.toBeInTheDocument();
  });
});

describe('pendientes recurrentes en la lista y el detalle', () => {
  it('CA-01: la lista muestra la insignia de frecuencia solo en los recurrentes', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /tasks': () =>
        taskPage([series({ title: 'Pagar renta' }), makeTask({ id: 8, title: 'Simple' })]),
    });
    renderApp('/tasks');

    await screen.findByRole('link', { name: 'Pagar renta' });
    expect(screen.getAllByText('Cada mes')).toHaveLength(1);
  });

  it('CA-02 y CA-03: el detalle muestra próxima vez, repetición y próximas fechas, sin acciones', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /tasks/7': () => json(200, series()),
    });
    renderApp('/tasks/7');

    await screen.findByRole('heading', { name: 'Comprar pan' });
    expect(screen.getByText('Próxima vez')).toBeInTheDocument();
    expect(screen.queryByText('Fecha y hora')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Cada mes, el día 31 (o el último día del mes) · desde el 31 ene 2027 · sin fecha de fin',
      ),
    ).toBeInTheDocument();
    const dates = screen.getByText('Próximas fechas').nextElementSibling!;
    expect(
      within(dates as HTMLElement)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['dom, 31 ene 2027', 'dom, 28 feb 2027']);
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByText('En progreso')).not.toBeInTheDocument();
    expect(screen.queryByText('Recordatorios')).not.toBeInTheDocument();
  });

  it('una serie terminada lo dice en lugar de listar fechas', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /tasks/7': () =>
        json(
          200,
          series({
            recurrence: {
              frequency: 'daily',
              startsOn: '2026-12-14',
              endsBefore: '2026-12-16',
              nextDates: [],
            },
          }),
        ),
    });
    renderApp('/tasks/7');

    await screen.findByText('La serie ya terminó');
    expect(screen.getByText('Última vez')).toBeInTheDocument();
  });
});

describe('acciones no disponibles en un recurrente', () => {
  it.each(['/tasks/7/edit', '/tasks/7/reminders'])(
    'm-01: %s avisa y enlaza al detalle en vez de mostrar el formulario',
    async (path) => {
      mockApi({ 'POST /auth/refresh': verifiedSession, 'GET /tasks/7': () => json(200, series()) });
      renderApp(path);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Esta acción no está disponible para pendientes recurrentes.',
      );
      expect(screen.getByRole('link', { name: 'Volver al pendiente' })).toHaveAttribute(
        'href',
        '/tasks/7',
      );
      expect(screen.queryByLabelText('Título')).not.toBeInTheDocument();
    },
  );
});

describe('formatRecurrence', () => {
  it('con fecha de fin la describe como exclusiva', () => {
    expect(
      formatRecurrence({
        frequency: 'weekly',
        startsOn: '2027-01-14',
        endsBefore: '2027-03-01',
        nextDates: [],
      }),
    ).toBe('Cada semana · desde el 14 ene 2027 · hasta antes del 1 mar 2027');
  });
});
