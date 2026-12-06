import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, problem, renderApp, verifiedSession } from '@/test/utils';

const switchName = 'Recibir recordatorios por correo';

describe('NotificationSettingsPage', () => {
  it('CA-01 y CA-03: sin cambios guardados el switch aparece activado y explica qué sigue llegando', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /users/me/preferences': () => json(200, { emailRemindersEnabled: true }),
    });
    renderApp('/settings/notifications');

    const toggle = await screen.findByRole('switch', { name: switchName });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription(/avisos importantes de tus planes/);
    expect(screen.getByRole('heading', { name: 'Notificaciones' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Correo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /guardar/i })).not.toBeInTheDocument();
  });

  it('CA-02: pulsar el switch envía el PATCH, se deshabilita mientras guarda y anuncia el guardado', async () => {
    let finish!: () => void;
    let body: unknown;
    let patches = 0;
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /users/me/preferences': () => json(200, { emailRemindersEnabled: true }),
      'PATCH /users/me/preferences': (req) => {
        body = req.body;
        patches += 1;
        return new Promise<Response>((resolve) => {
          finish = () => resolve(json(200, { emailRemindersEnabled: false }));
        });
      },
    });
    const { user } = renderApp('/settings/notifications');

    await user.click(await screen.findByRole('switch', { name: switchName }));

    const toggle = screen.getByRole('switch', { name: switchName });
    expect(body).toEqual({ emailRemindersEnabled: false });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    // Mientras guarda ignora más cambios, pero conserva el foco del teclado (M-1).
    await user.keyboard(' ');
    expect(patches).toBe(1);
    expect(toggle).toHaveFocus();
    expect(screen.queryByText('Preferencia guardada.')).not.toBeInTheDocument();

    finish();
    const notice = await screen.findByText('Preferencia guardada.');
    expect(notice).toHaveAttribute('aria-live', 'polite');
    expect(toggle).toHaveAttribute('aria-disabled', 'false');
    expect(toggle).toHaveFocus();
    expect(toggle).not.toBeChecked();
  });

  it('CA-04: si el PATCH falla el switch vuelve a su valor y se muestra la alerta', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /users/me/preferences': () => json(200, { emailRemindersEnabled: true }),
      'PATCH /users/me/preferences': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    const { user } = renderApp('/settings/notifications');

    await user.click(await screen.findByRole('switch', { name: switchName }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo guardar tu preferencia. Inténtalo de nuevo.',
    );
    expect(screen.getByRole('switch', { name: switchName })).toBeChecked();
    expect(screen.queryByText('Preferencia guardada.')).not.toBeInTheDocument();
  });

  it('muestra "Cargando…" y, si la carga falla, un aviso con "Reintentar"', async () => {
    let finish!: (response: Response) => void;
    let first = true;
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /users/me/preferences': () => {
        if (!first) return json(200, { emailRemindersEnabled: false });
        first = false;
        return new Promise<Response>((resolve) => (finish = resolve));
      },
    });
    const { user } = renderApp('/settings/notifications');

    await screen.findByRole('heading', { name: 'Notificaciones' });
    expect(screen.getByText('Cargando…')).toBeInTheDocument();
    finish(problem(500, 'INTERNAL_ERROR', 'Error interno.'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron cargar tus preferencias.',
    );
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('switch', { name: switchName })).not.toBeChecked();
  });

  it('CA-05: la rueda dentada "Configurar notificaciones" lleva a la página', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /users/me/preferences': () => json(200, { emailRemindersEnabled: true }),
    });
    const { user } = renderApp('/tasks');

    await user.click(await screen.findByRole('link', { name: 'Configurar notificaciones' }));

    expect(await screen.findByRole('heading', { name: 'Notificaciones' })).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: switchName })).toBeInTheDocument();
  });
});
